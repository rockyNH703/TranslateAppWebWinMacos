import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ServicesContext } from "@/app/services";
import { resetSpeechCache, useSpeak } from "@/hooks/useSpeak";
import { STALL_MS } from "@/services/speech/mp3Stream";
import type { Gateway } from "@/services/gateway/gateway";
import { testServices } from "@/test/render";

function renderSpeak(fetch: Gateway["fetch"]) {
  const gateway = { baseUrl: "http://gw.test", fetch, token: async () => "t", wsUrl: (p: string) => p } as unknown as Gateway;
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={new QueryClient()}>
      <ServicesContext.Provider value={testServices({ gateway })}>{children}</ServicesContext.Provider>
    </QueryClientProvider>
  );
  return renderHook(() => useSpeak(), { wrapper });
}

/** A gateway that answers each /v1/tts with the whole clip once `release` is called. */
function setup() {
  let release: (() => void) | undefined;
  const fetch = vi.fn(
    (_path: string, init?: RequestInit) =>
      new Promise<Response>((resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
        release = () => resolve(new Response(new Blob(["mp3"], { type: "audio/mpeg" }), { status: 200 }));
      }),
  );
  const { result, unmount } = renderSpeak(fetch);
  return { result, unmount, fetch, release: () => release?.() };
}

/** A gateway that answers each /v1/tts with a body the test writes chunk by chunk. */
function streamingSetup() {
  const bodies: { writer: ReadableStreamDefaultController<Uint8Array>; cancelled: ReturnType<typeof vi.fn> }[] = [];
  const fetch = vi.fn(async () => {
    const cancelled = vi.fn();
    let writer!: ReadableStreamDefaultController<Uint8Array>;
    const body = new ReadableStream<Uint8Array>({ start: (c) => void (writer = c), cancel: cancelled });
    bodies.push({ writer, cancelled });
    return new Response(body, { status: 200, headers: { "Content-Type": "audio/mpeg" } });
  });
  const { result } = renderSpeak(fetch);
  const body = (i = bodies.length - 1) => bodies[i];
  return { result, fetch, body };
}

class FakeSourceBuffer extends EventTarget {
  updating = false;
  readonly appended: Uint8Array[] = [];
  appendBuffer(data: Uint8Array) {
    if (this.appended.length >= FakeMediaSource.quota) throw new DOMException("full", "QuotaExceededError");
    this.updating = true;
    this.appended.push(data);
    setTimeout(() => {
      this.updating = false;
      this.dispatchEvent(new Event("updateend"));
    });
  }
}

/** jsdom has no Media Source Extensions: this opens at once and parses appends asynchronously, like a browser. */
class FakeMediaSource extends EventTarget {
  static supported = true;
  static quota = Infinity; // appends accepted before QuotaExceededError
  static instances: FakeMediaSource[] = [];
  static isTypeSupported = (type: string) => FakeMediaSource.supported && type === "audio/mpeg";
  readyState: ReadyState = "closed";
  readonly buffer = new FakeSourceBuffer();
  constructor() {
    super();
    FakeMediaSource.instances.push(this);
    queueMicrotask(() => {
      this.readyState = "open";
      this.dispatchEvent(new Event("sourceopen"));
    });
  }
  addSourceBuffer() {
    return this.buffer;
  }
  endOfStream() {
    this.readyState = "ended";
  }
}

const bytes = (length: number) => new Uint8Array(length).fill(1);
const createdUrls = () => vi.mocked(URL.createObjectURL).mock;

beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => undefined);
  URL.createObjectURL = vi.fn(() => `blob:${Math.random()}`);
  URL.revokeObjectURL = vi.fn();
  resetSpeechCache(); // after the spies: it stops the last test's clip
  vi.clearAllMocks();
});
afterEach(() => {
  resetSpeechCache(); // while pause/load are still mocked (jsdom lacks them)
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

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

describe("useSpeak with progressive MP3 playback", () => {
  beforeEach(() => {
    FakeMediaSource.supported = true;
    FakeMediaSource.quota = Infinity;
    FakeMediaSource.instances = [];
    vi.stubGlobal("MediaSource", FakeMediaSource);
  });

  it("starts playing after the first chunk, before the body has ended", async () => {
    const { result, body } = streamingSetup();
    let pending!: Promise<void>;
    act(() => {
      pending = result.current.speak("Hola", "es");
    });
    await vi.waitFor(() => expect(body()).toBeDefined());
    body().writer.enqueue(bytes(10));
    await vi.waitFor(() => expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(1));
    const [source] = FakeMediaSource.instances;
    expect(source.readyState).toBe("open"); // still downloading
    body().writer.enqueue(bytes(20));
    body().writer.close();
    await act(() => pending);
    await vi.waitFor(() => expect(source.readyState).toBe("ended"));
    expect(source.buffer.appended.map((chunk) => chunk.length)).toEqual([10, 20]);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith(createdUrls().results[0].value); // the MediaSource URL
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(1);
  });

  it("caches the whole clip, so a replay plays it without a request", async () => {
    const { result, fetch, body } = streamingSetup();
    let pending!: Promise<void>;
    act(() => {
      pending = result.current.speak("Hola", "es");
    });
    await vi.waitFor(() => expect(body()).toBeDefined());
    body().writer.enqueue(bytes(10));
    await vi.waitFor(() => expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(1));
    body().writer.enqueue(bytes(20));
    body().writer.close();
    await act(() => pending);
    const clip = createdUrls().calls[1][0] as Blob;
    expect(clip.size).toBe(30);
    expect(clip.type).toBe("audio/mpeg");

    act(() => result.current.stop());
    await act(() => result.current.speak("Hola", "es"));
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(FakeMediaSource.instances).toHaveLength(1);
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(2);
  });

  it("stops reading the stream and detaches the MediaSource when another clip supersedes it", async () => {
    const { result, body } = streamingSetup();
    let first!: Promise<void>;
    act(() => {
      first = result.current.speak("Hola", "es");
    });
    await vi.waitFor(() => expect(body(0)).toBeDefined());
    body(0).writer.enqueue(bytes(10));
    await vi.waitFor(() => expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(1));
    act(() => {
      void result.current.speak("Adiós", "es");
    });
    await act(() => first);
    expect(body(0).cancelled).toHaveBeenCalled();
    expect(HTMLMediaElement.prototype.load).toHaveBeenCalled();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith(createdUrls().results[0].value);
  });

  it("downloads the whole clip first where MediaSource cannot play MP3", async () => {
    FakeMediaSource.supported = false;
    const { result, release } = setup();
    let pending!: Promise<void>;
    act(() => {
      pending = result.current.speak("Hola", "es");
    });
    release();
    await act(() => pending);
    expect(FakeMediaSource.instances).toHaveLength(0);
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(1);
  });

  it("plays what arrived when the network breaks mid-stream, and caches nothing", async () => {
    const { result, fetch, body } = streamingSetup();
    let pending!: Promise<void>;
    act(() => {
      pending = result.current.speak("Hola", "es");
    });
    await vi.waitFor(() => expect(body()).toBeDefined());
    body().writer.enqueue(bytes(10));
    await vi.waitFor(() => expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(1));
    body().writer.error(new TypeError("network error"));
    await act(() => pending);
    await vi.waitFor(() => expect(FakeMediaSource.instances[0].readyState).toBe("ended"));

    act(() => result.current.stop());
    act(() => {
      void result.current.speak("Hola", "es");
    });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("lets go of the MediaSource and caches nothing when the browser refuses to play", async () => {
    vi.mocked(HTMLMediaElement.prototype.play).mockRejectedValue(new DOMException("no gesture", "NotAllowedError"));
    const { result, fetch, body } = streamingSetup();
    let pending!: Promise<void>;
    act(() => {
      pending = result.current.speak("Hola", "es");
    });
    await vi.waitFor(() => expect(body()).toBeDefined());
    body().writer.enqueue(bytes(10));
    await act(() => pending);
    expect(body().cancelled).toHaveBeenCalled();
    expect(HTMLMediaElement.prototype.load).toHaveBeenCalled();
    act(() => {
      void result.current.speak("Hola", "es");
    });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("gives up on a stream that stops sending, so the next Listen works", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const { result, fetch, body } = streamingSetup();
      let pending!: Promise<void>;
      act(() => {
        pending = result.current.speak("Hola", "es");
      });
      await vi.waitFor(() => expect(body()).toBeDefined());
      await act(async () => {
        await vi.advanceTimersByTimeAsync(STALL_MS);
        await pending;
      });
      expect(body().cancelled).toHaveBeenCalled();
      act(() => {
        void result.current.speak("Hola", "es");
      });
      await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2)); // not swallowed as a "double click"
    } finally {
      vi.useRealTimers();
    }
  });

  it("never caches an empty clip", async () => {
    const { result, body } = streamingSetup();
    let pending!: Promise<void>;
    act(() => {
      pending = result.current.speak("Hola", "es");
    });
    await vi.waitFor(() => expect(body()).toBeDefined());
    body().writer.close();
    await act(() => pending);
    expect(createdUrls().calls.filter(([value]) => value instanceof Blob)).toHaveLength(0);
  });

  it("starts over when a later click finds the first one still without sound", async () => {
    const now = vi.spyOn(performance, "now").mockReturnValue(1000);
    const { result, fetch, body } = streamingSetup();
    act(() => {
      void result.current.speak("Hola", "es");
    });
    await vi.waitFor(() => expect(body()).toBeDefined());
    act(() => {
      void result.current.speak("Hola", "es"); // a double click: ignored
    });
    expect(fetch).toHaveBeenCalledTimes(1);
    now.mockReturnValue(5000);
    act(() => {
      void result.current.speak("Hola", "es"); // 4 s later, still silent: start over
    });
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    expect(body(0).cancelled).toHaveBeenCalled();
  });

  it("plays the collected clip when the SourceBuffer runs out of room", async () => {
    FakeMediaSource.quota = 1;
    const { result, body } = streamingSetup();
    let pending!: Promise<void>;
    act(() => {
      pending = result.current.speak("Hola", "es");
    });
    await vi.waitFor(() => expect(body()).toBeDefined());
    body().writer.enqueue(bytes(10));
    await vi.waitFor(() => expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(1));
    body().writer.enqueue(bytes(20));
    body().writer.close();
    await act(() => pending);
    expect((createdUrls().calls[1][0] as Blob).size).toBe(30);
    expect(HTMLMediaElement.prototype.load).toHaveBeenCalled(); // the MediaSource element let go
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(2); // the whole clip, on a plain element
  });
});
