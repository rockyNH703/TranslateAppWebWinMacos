/**
 * Test doubles for live speech: WebSocket, getUserMedia, AudioContext and AudioWorkletNode, plus a gateway.
 * Test-only; nothing in the app imports this file.
 */
import { vi } from "vitest";
import type { Gateway } from "@/services/gateway/gateway";

export class FakeSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  static instances: FakeSocket[] = [];
  readonly url: string;
  readyState = FakeSocket.CONNECTING;
  binaryType = "blob";
  bufferedAmount = 0;
  sent: unknown[] = [];
  closedWith: number | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null;

  constructor(url: string) {
    this.url = url;
    FakeSocket.instances.push(this);
  }
  send(data: unknown) {
    this.sent.push(data);
  }
  close(code = 1000) {
    if (this.readyState >= FakeSocket.CLOSING) return;
    this.readyState = FakeSocket.CLOSED;
    this.closedWith = code;
  }
  /** The server accepts the connection and its provider is up. */
  ready() {
    this.readyState = FakeSocket.OPEN;
    this.receive({ type: "ready" });
  }
  receive(message: object) {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
  serverClose(code: number) {
    this.readyState = FakeSocket.CLOSED;
    this.onclose?.({ code });
  }
}

export class FakeAudioContext {
  static instances: FakeAudioContext[] = [];
  state = "running";
  destination = {};
  audioWorklet = { addModule: vi.fn(() => Promise.resolve()) };
  constructor() {
    FakeAudioContext.instances.push(this);
  }
  close = vi.fn(() => {
    this.state = "closed";
    return Promise.resolve();
  });
  createGain() {
    return { gain: { value: 1 }, connect: (node: unknown) => node };
  }
  createMediaStreamSource() {
    return { connect: (node: unknown) => node };
  }
}

export class FakeWorkletNode {
  static last: FakeWorkletNode | null = null;
  port: { onmessage: ((event: { data: { pcm: ArrayBuffer; level: number } }) => void) | null } = { onmessage: null };
  constructor() {
    FakeWorkletNode.last = this;
  }
  connect(node: unknown) {
    return node;
  }
  /** One 100 ms frame from the microphone. */
  emit(level = 0.5) {
    this.port.onmessage?.({ data: { pcm: new ArrayBuffer(3200), level } });
  }
}

export interface FakeMic {
  track: { stop: ReturnType<typeof vi.fn> };
  getUserMedia: ReturnType<typeof vi.fn>;
  /** Grants the pending permission request. */
  grant: () => void;
  deny: (name?: string) => void;
}

/** Installs every fake. getUserMedia stays pending until `grant()` or `deny()`, like a permission prompt. */
export function installLiveSpeechFakes(): FakeMic {
  FakeSocket.instances = [];
  FakeAudioContext.instances = [];
  FakeWorkletNode.last = null;
  const track = { stop: vi.fn() };
  let resolve: (stream: unknown) => void = () => {};
  let reject: (error: unknown) => void = () => {};
  const getUserMedia = vi.fn(
    () =>
      new Promise((res, rej) => {
        resolve = res;
        reject = rej;
      }),
  );
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia } });
  vi.stubGlobal("MediaRecorder", class {});
  vi.stubGlobal("WebSocket", FakeSocket);
  vi.stubGlobal("AudioContext", FakeAudioContext);
  vi.stubGlobal("AudioWorkletNode", FakeWorkletNode);
  return {
    track,
    getUserMedia,
    grant: () => resolve({ getTracks: () => [track] }),
    deny: (name = "NotAllowedError") => reject(new DOMException("no", name)),
  };
}

export function uninstallLiveSpeechFakes(): void {
  Reflect.deleteProperty(navigator, "mediaDevices");
  vi.unstubAllGlobals();
}

/** A gateway whose token resolves at once and whose language list says which codes have speech recognition. */
export function fakeGateway(asrCodes: string[] = ["en", "es", "hi", "fr", "zh"]): Gateway {
  const rows = ["en", "es", "hi", "fr", "zh", "de"].map((code) => ({ code, translate: true, tts: null, asr: asrCodes.includes(code) ? { locale: code, auto_detect: false } : null }));
  return {
    baseUrl: "https://gw.test",
    token: vi.fn(() => Promise.resolve("tok")),
    invalidate: vi.fn(),
    wsUrl: (path: string) => `wss://gw.test${path}`,
    fetch: vi.fn(() => Promise.resolve(new Response(JSON.stringify({ data: rows }), { status: 200 }))),
  };
}
