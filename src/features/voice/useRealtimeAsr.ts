import { useCallback, useEffect, useRef, useState } from "react";
import workletUrl from "@/features/voice/pcm16-worklet.ts?worker&url";
import { isRecordingSupported, mapMediaError, type RecorderError } from "@/features/voice/useRecorder";
import { type Gateway, toApiCode } from "@/services/gateway/gateway";
import { MAX_INPUT_CHARS } from "@/services/translation/types";

export type LiveAsrStatus = "idle" | "connecting" | "listening" | "finishing" | "error";
export type LiveAsrError = RecorderError | "busy" | "network" | "unauthorized" | "service";

export interface LiveAsrState {
  status: LiveAsrStatus;
  /** Finished utterances, in order. */
  finals: string[];
  /** The utterance being spoken right now (replaced as words arrive). */
  partial: string;
  error: LiveAsrError | null;
}

const IDLE: LiveAsrState = { status: "idle", finals: [], partial: "", error: null };
/** Socket open plus the gateway's `ready` must arrive within this, or the session fails as a network error. */
export const CONNECT_TIMEOUT_MS = 10_000;
const FRAME_MS = 100; // pcm16-worklet frame length
const MAX_QUEUED_FRAMES = CONNECT_TIMEOUT_MS / FRAME_MS; // everything said while connecting is kept
const MAX_SOCKET_BUFFER = 256 * 1024; // drop audio rather than fall behind live speech
const FINISH_TIMEOUT_MS = 4000;

/** Applies one gateway transcript message to the state (pure, so it is unit-tested without audio). */
export function reduceAsrMessage(state: LiveAsrState, message: { type?: unknown; text?: unknown }): LiveAsrState {
  switch (message.type) {
    case "partial":
      return typeof message.text === "string" ? { ...state, partial: message.text } : state;
    case "final": {
      if (typeof message.text !== "string" || !message.text) return state;
      // Bounded like typed input: longer text could not be translated and would only grow memory and history.
      if (state.finals.join(" ").length + message.text.length > MAX_INPUT_CHARS) return { ...state, partial: "" };
      return { ...state, finals: [...state.finals, message.text], partial: "" };
    }
    default:
      return state;
  }
}

/** A gateway `error` code as a user state; null for the normal ends (idle or maximum duration). */
export function asrErrorFor(code: unknown): LiveAsrError | null {
  if (code === "idle_timeout" || code === "max_duration") return null;
  if (code === "busy" || code === "rate_limited") return "busy";
  if (code === "unauthorized" || code === "token_expired") return "unauthorized";
  return "service";
}

function closeError(code: number): LiveAsrError {
  if (code === 1013) return "busy";
  if (code === 1008) return "unauthorized";
  if (code === 1011) return "service";
  return "network";
}

/** One start-to-end session. Every async step checks it is still the current session before using its result. */
interface Session {
  socket?: WebSocket;
  stream?: MediaStream;
  context?: AudioContext;
  moduleLoaded: boolean;
  ready: boolean;
  stopping: boolean;
  queue: ArrayBuffer[];
  connectTimer?: ReturnType<typeof setTimeout>;
  finishTimer?: ReturnType<typeof setTimeout>;
}

function releaseCapture(session: Session): void {
  session.stream?.getTracks().forEach((t) => t.stop());
  session.context?.close().catch((error: unknown) => console.warn("Closing the audio context failed", error));
  session.stream = undefined;
  session.context = undefined;
}

function teardown(session: Session): void {
  clearTimeout(session.connectTimer);
  clearTimeout(session.finishTimer);
  releaseCapture(session);
  if (session.socket && session.socket.readyState <= WebSocket.OPEN) session.socket.close(1000);
  session.socket = undefined;
  session.queue = [];
}

interface Options {
  /** The gateway in live mode; null (demo mode) reports "unsupported". */
  gateway: Gateway | null;
  /** App language code to pin, or null to auto-detect (works for en, hi, es, fr). */
  language: string | null;
  onLevel?: (level: number) => void;
  /** Called with the full transcript once the session has ended, also when it ended with an error. */
  onDone?: (transcript: string) => void;
}

/**
 * Live speech recognition while the user speaks: microphone -> AudioWorklet (16 kHz PCM16, 100 ms frames) ->
 * gateway WebSocket -> partial and final transcripts (NVIDIA Nemotron streaming on OllaLink).
 */
export function useRealtimeAsr({ gateway, language, onLevel, onDone }: Options) {
  const [state, setState] = useState<LiveAsrState>(IDLE);
  const stateRef = useRef(IDLE);
  const sessionRef = useRef<Session | null>(null);
  const callbacks = useRef({ onLevel, onDone });
  useEffect(() => {
    callbacks.current = { onLevel, onDone };
  });

  const set = useCallback((next: LiveAsrState) => {
    stateRef.current = next;
    setState(next);
  }, []);

  /** Ends the session once: releases everything, then hands over whatever was recognised. */
  const end = useCallback(
    (session: Session, error: LiveAsrError | null) => {
      if (sessionRef.current !== session) return;
      sessionRef.current = null;
      teardown(session);
      // A refused token must not be reused: the next start gets a fresh one (or finds the session has ended).
      if (error === "unauthorized") gateway?.invalidate();
      callbacks.current.onLevel?.(0);
      const { finals } = reduceAsrMessage(stateRef.current, { type: "final", text: stateRef.current.partial });
      set({ status: error ? "error" : "idle", finals, partial: "", error });
      const transcript = finals.join(" ").trim();
      if (transcript) callbacks.current.onDone?.(transcript);
    },
    [gateway, set],
  );

  const commit = useCallback(
    (session: Session) => {
      session.socket?.send(JSON.stringify({ type: "commit" }));
      session.finishTimer = setTimeout(() => end(session, null), FINISH_TIMEOUT_MS);
    },
    [end],
  );

  const connectSocket = useCallback(
    (session: Session, gw: Gateway) => {
      const query = language ? `?language=${encodeURIComponent(toApiCode(language))}` : "";
      gw.token().then(
        (token) => {
          if (sessionRef.current !== session) return;
          let socket: WebSocket;
          try {
            socket = new WebSocket(gw.wsUrl(`/v1/asr/realtime${query}`), ["verba.v1", `bearer.${token}`]);
          } catch (error) {
            // e.g. a CSP refusal or a bad URL
            console.error("Live speech connection could not start", error);
            return end(session, "network");
          }
          socket.binaryType = "arraybuffer";
          session.socket = socket;
          socket.onmessage = (event) => {
            if (sessionRef.current !== session) return;
            let message: { type?: unknown; text?: unknown; code?: unknown };
            try {
              message = JSON.parse(String(event.data)) as typeof message;
            } catch {
              return;
            }
            if (message.type === "ready") {
              session.ready = true;
              clearTimeout(session.connectTimer);
              for (const frame of session.queue.splice(0)) socket.send(frame);
              if (session.stopping) commit(session);
            } else if (message.type === "committed") end(session, null);
            else if (message.type === "error") end(session, asrErrorFor(message.code));
            else set(reduceAsrMessage(stateRef.current, message));
          };
          socket.onclose = (event) => end(session, session.stopping ? null : closeError(event.code));
        },
        () => end(session, "network"),
      );
    },
    [commit, end, language, set],
  );

  const captureAudio = useCallback(
    (session: Session) => {
      const wire = () => {
        const { stream, context } = session;
        if (sessionRef.current !== session || !stream || !context || !session.moduleLoaded) return;
        try {
          const capture = new AudioWorkletNode(context, "pcm16-capture");
          capture.port.onmessage = (event: MessageEvent<{ pcm: ArrayBuffer; level: number }>) => {
            if (sessionRef.current !== session || !session.stream) return;
            callbacks.current.onLevel?.(event.data.level);
            const socket = session.socket;
            if (!session.ready) {
              if (session.queue.length >= MAX_QUEUED_FRAMES) session.queue.shift();
              session.queue.push(event.data.pcm);
            } else if (socket?.readyState === WebSocket.OPEN && socket.bufferedAmount < MAX_SOCKET_BUFFER) {
              socket.send(event.data.pcm);
            }
          };
          // A silent sink keeps the graph running without playing the microphone back.
          const sink = context.createGain();
          sink.gain.value = 0;
          context.createMediaStreamSource(stream).connect(capture).connect(sink).connect(context.destination);
        } catch (error) {
          console.error("Audio capture could not start", error);
          return end(session, "failed");
        }
        // Audio is captured (and queued until the gateway is ready), so the user can already speak.
        if (stateRef.current.status === "connecting") set({ ...stateRef.current, status: "listening" });
      };

      navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } }).then(
        (stream) => {
          if (sessionRef.current !== session || session.stopping) {
            stream.getTracks().forEach((t) => t.stop());
            return;
          }
          session.stream = stream;
          wire();
        },
        (error: unknown) => end(session, mapMediaError(error)),
      );
      try {
        // Created inside the click, so it starts running without a separate resume.
        session.context = new AudioContext();
      } catch (error) {
        console.error("Audio capture could not start", error);
        return end(session, "failed");
      }
      session.context.audioWorklet.addModule(workletUrl).then(
        () => {
          session.moduleLoaded = true;
          wire();
        },
        (error: unknown) => {
          if (sessionRef.current !== session) return;
          console.error("Audio capture could not start", error);
          end(session, "failed");
        },
      );
    },
    [end, set],
  );

  /** Starts a session. Microphone, audio worklet and gateway socket start together: start-up costs the slowest, not the sum. */
  const start = useCallback(() => {
    // One session at a time: a second start would orphan the first microphone stream and socket.
    if (sessionRef.current) return;
    if (!gateway || !isRecordingSupported() || typeof AudioWorkletNode === "undefined") {
      set({ ...IDLE, status: "error", error: "unsupported" });
      return;
    }
    const session: Session = { moduleLoaded: false, ready: false, stopping: false, queue: [] };
    sessionRef.current = session;
    set({ ...IDLE, status: "connecting" });
    session.connectTimer = setTimeout(() => end(session, "network"), CONNECT_TIMEOUT_MS);
    captureAudio(session);
    connectSocket(session, gateway);
  }, [captureAudio, connectSocket, end, gateway, set]);

  /** Releases the microphone at once, then waits (briefly) for the last words before finishing. */
  const stop = useCallback(() => {
    const session = sessionRef.current;
    if (!session || session.stopping) return;
    session.stopping = true;
    releaseCapture(session);
    callbacks.current.onLevel?.(0);
    if (session.ready && session.socket?.readyState === WebSocket.OPEN) {
      set({ ...stateRef.current, status: "finishing" });
      commit(session);
    } else if (session.queue.length > 0) {
      // Speech was captured before the gateway was ready: the ready handler sends it, then commits.
      set({ ...stateRef.current, status: "finishing" });
    } else {
      end(session, null);
    }
  }, [commit, end, set]);

  /** Cancels any session (nothing is delivered) and clears the transcript. */
  const reset = useCallback(() => {
    const session = sessionRef.current;
    sessionRef.current = null;
    if (session) teardown(session);
    callbacks.current.onLevel?.(0);
    set(IDLE);
  }, [set]);

  // A hidden or closing page must never keep the microphone streaming: finish and deliver what was said.
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "hidden") stop();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", stop);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", stop);
    };
  }, [stop]);

  useEffect(
    () => () => {
      const session = sessionRef.current;
      sessionRef.current = null;
      if (session) teardown(session);
    },
    [],
  );

  return { ...state, start, stop, reset };
}
