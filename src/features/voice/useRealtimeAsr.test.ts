import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  FakeAudioContext,
  type FakeMic,
  FakeSocket,
  FakeWorkletNode,
  fakeGateway,
  installLiveSpeechFakes,
  uninstallLiveSpeechFakes,
} from "@/features/voice/fakeLiveSpeech";
import { asrErrorFor, CONNECT_TIMEOUT_MS, type LiveAsrState, reduceAsrMessage, useRealtimeAsr } from "@/features/voice/useRealtimeAsr";
import { MAX_INPUT_CHARS } from "@/services/translation/types";

const listening: LiveAsrState = { status: "listening", finals: [], partial: "", error: null };

describe("reduceAsrMessage", () => {
  it("shows partials and appends finals", () => {
    const partial = reduceAsrMessage(listening, { type: "partial", text: "Hel" });
    expect(partial.partial).toBe("Hel");
    expect(reduceAsrMessage(partial, { type: "final", text: "Hello" })).toMatchObject({ finals: ["Hello"], partial: "" });
    expect(reduceAsrMessage(listening, { type: "unknown" })).toBe(listening);
  });

  it("stops growing the transcript at the translation input limit", () => {
    const full = { ...listening, finals: ["a".repeat(MAX_INPUT_CHARS - 10)] };
    expect(reduceAsrMessage(full, { type: "final", text: "b".repeat(20) }).finals).toEqual(full.finals);
    expect(reduceAsrMessage(full, { type: "final", text: "short" }).finals).toHaveLength(2);
  });
});

describe("asrErrorFor", () => {
  it("maps known codes, ends normally on idle or max duration, and treats anything else as a service error", () => {
    expect(asrErrorFor("busy")).toBe("busy");
    expect(asrErrorFor("rate_limited")).toBe("busy");
    expect(asrErrorFor("token_expired")).toBe("unauthorized");
    expect(asrErrorFor("idle_timeout")).toBeNull();
    expect(asrErrorFor("max_duration")).toBeNull();
    expect(asrErrorFor("something_new")).toBe("service");
    expect(asrErrorFor(undefined)).toBe("service");
  });
});

describe("useRealtimeAsr", () => {
  let mic: FakeMic;
  const flush = () => act(async () => {});
  const socket = () => FakeSocket.instances[0];
  const context = () => FakeAudioContext.instances[0];

  beforeEach(() => {
    mic = installLiveSpeechFakes();
  });
  afterEach(() => {
    vi.useRealTimers();
    uninstallLiveSpeechFakes();
  });

  function setup(language: string | null = "en") {
    const onDone = vi.fn();
    const gateway = fakeGateway();
    const hook = renderHook(() => useRealtimeAsr({ gateway, language, onDone }));
    return { ...hook, onDone, gateway };
  }

  /** Click -> mic granted -> gateway ready: a listening session. */
  async function listen(language?: string | null) {
    const result = setup(language);
    act(() => result.result.current.start());
    mic.grant();
    await flush();
    act(() => socket().ready());
    return result;
  }

  function expectReleased() {
    expect(mic.track.stop).toHaveBeenCalled();
    expect(context().close).toHaveBeenCalled();
    for (const s of FakeSocket.instances) expect(s.readyState).toBe(FakeSocket.CLOSED);
  }

  it("starts the microphone, the audio worklet and the gateway socket at the same time", async () => {
    const { result, gateway } = setup();
    act(() => result.current.start());
    // Synchronously, inside the click: nothing waits for anything else.
    expect(mic.getUserMedia).toHaveBeenCalledTimes(1);
    expect(context().audioWorklet.addModule).toHaveBeenCalledTimes(1);
    expect(gateway.token).toHaveBeenCalledTimes(1);
    await flush();
    // The socket is open while the permission prompt is still up.
    expect(FakeSocket.instances).toHaveLength(1);
    expect(result.current.status).toBe("connecting");
    mic.grant();
    await flush();
    expect(result.current.status).toBe("listening");
  });

  it("converts the app language code for the gateway", async () => {
    const { result } = setup("zh-Hans");
    act(() => result.current.start());
    await flush();
    expect(socket().url).toBe("wss://gw.test/v1/asr/realtime?language=zh");
  });

  it("sends speech captured before the gateway was ready, then live frames", async () => {
    const { result } = setup();
    act(() => result.current.start());
    mic.grant();
    await flush();
    FakeWorkletNode.last!.emit();
    FakeWorkletNode.last!.emit();
    expect(socket().sent).toHaveLength(0);
    act(() => socket().ready());
    FakeWorkletNode.last!.emit();
    expect(socket().sent).toHaveLength(3);
  });

  it("leaks nothing when the page closes while the permission prompt is up", async () => {
    const { result, unmount } = setup();
    act(() => result.current.start());
    await flush();
    unmount();
    mic.grant();
    await flush();
    expectReleased();
  });

  it("leaks nothing when the page closes moments after the tap", async () => {
    const { result, unmount } = setup();
    act(() => result.current.start());
    unmount();
    mic.grant();
    await flush();
    expect(FakeSocket.instances).toHaveLength(0);
    expectReleased();
  });

  it("cancels a pending start when stopped or reset", async () => {
    const { result } = setup();
    act(() => result.current.start());
    await flush();
    act(() => result.current.stop());
    expect(result.current.status).toBe("idle");
    mic.grant();
    await flush();
    expectReleased();
  });

  it("delivers what was recognised, and shows the error, when the connection drops", async () => {
    const { result, onDone } = await listen();
    act(() => {
      socket().receive({ type: "final", text: "Hi there" });
      socket().receive({ type: "partial", text: "how are" });
      socket().serverClose(1006);
    });
    expect(onDone).toHaveBeenCalledWith("Hi there how are");
    expect(result.current).toMatchObject({ status: "error", error: "network", finals: ["Hi there", "how are"] });
    expectReleased();
  });

  it("ends with a generic error on an unknown server error code", async () => {
    const { result, onDone } = await listen();
    act(() => {
      socket().receive({ type: "partial", text: "hello" });
      socket().receive({ type: "error", code: "not_a_known_code", message: "?" });
    });
    expect(result.current).toMatchObject({ status: "error", error: "service" });
    expect(onDone).toHaveBeenCalledWith("hello");
    expectReleased();
  });

  it("fails as a network error when the gateway is not ready within the timeout", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { result } = setup();
    act(() => result.current.start());
    mic.grant();
    await flush();
    expect(result.current.status).toBe("listening");
    act(() => vi.advanceTimersByTime(CONNECT_TIMEOUT_MS));
    expect(result.current).toMatchObject({ status: "error", error: "network" });
    expectReleased();
  });

  it("stops listening and delivers the transcript when the tab is hidden", async () => {
    const { result, onDone } = await listen();
    act(() => socket().receive({ type: "final", text: "Good night" }));
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    visibility.mockRestore();
    expect(mic.track.stop).toHaveBeenCalled();
    expect(result.current.status).toBe("finishing");
    expect(socket().sent).toContain(JSON.stringify({ type: "commit" }));
    act(() => socket().receive({ type: "committed" }));
    expect(onDone).toHaveBeenCalledWith("Good night");
    expect(result.current.status).toBe("idle");
    expectReleased();
  });

  it("reports a denied microphone and closes the socket it opened meanwhile", async () => {
    const { result } = setup();
    act(() => result.current.start());
    await flush();
    mic.deny();
    await flush();
    expect(result.current).toMatchObject({ status: "error", error: "denied" });
    expect(socket().readyState).toBe(FakeSocket.CLOSED);
    expect(context().close).toHaveBeenCalled();
  });
});
