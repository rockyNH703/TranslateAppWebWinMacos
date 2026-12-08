import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ServicesContext } from "@/app/services";
import { resetSpeechCache, useSpeak } from "@/hooks/useSpeak";
import type { Gateway } from "@/services/gateway/gateway";
import { testServices } from "@/test/render";

function setup() {
  let release: (() => void) | undefined;
  const fetch = vi.fn(
    (_path: string, init?: RequestInit) =>
      new Promise<Response>((resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
        release = () => resolve(new Response(new Blob(["mp3"], { type: "audio/mpeg" }), { status: 200 }));
      }),
  );
  const gateway = { baseUrl: "http://gw.test", fetch, token: async () => "t", wsUrl: (p: string) => p } as unknown as Gateway;
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={new QueryClient()}>
      <ServicesContext.Provider value={testServices({ gateway })}>{children}</ServicesContext.Provider>
    </QueryClientProvider>
  );
  const { result, unmount } = renderHook(() => useSpeak(), { wrapper });
  return { result, unmount, fetch, release: () => release?.() };
}

beforeEach(() => {
  resetSpeechCache();
  URL.createObjectURL = vi.fn(() => `blob:${Math.random()}`);
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe("useSpeak", () => {
  it("ignores a double click: one request, one clip", async () => {
    const { result, fetch, release } = setup();
    let first!: Promise<void>;
    act(() => {
      first = result.current.speak("Hola", "es");
      void result.current.speak("Hola", "es");
    });
    expect(fetch).toHaveBeenCalledTimes(1);
    release();
    await act(() => first);
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(1);
  });

  it("plays a repeated phrase from the clip cache without a new request", async () => {
    const { result, fetch, release } = setup();
    let pending!: Promise<void>;
    act(() => {
      pending = result.current.speak("Hola", "es");
    });
    release();
    await act(() => pending);
    act(() => result.current.stop());
    await act(() => result.current.speak("Hola", "es"));
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(2);
  });

  it("cancels the loading clip when another one starts", async () => {
    const { result, fetch, release } = setup();
    act(() => {
      void result.current.speak("Hola", "es");
    });
    const firstSignal = (fetch.mock.calls[0][1] as RequestInit).signal!;
    let second!: Promise<void>;
    act(() => {
      second = result.current.speak("Adiós", "es");
    });
    expect(firstSignal.aborted).toBe(true);
    release();
    await act(() => second);
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(1);
  });
});
