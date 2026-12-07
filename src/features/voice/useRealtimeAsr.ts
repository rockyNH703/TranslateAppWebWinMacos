import { useCallback, useEffect, useRef, useState } from "react";
import workletUrl from "@/features/voice/pcm16-worklet.ts?worker&url";
import { isRecordingSupported, mapMediaError, type RecorderError } from "@/features/voice/useRecorder";
import type { Gateway } from "@/services/gateway/gateway";
import { MAX_INPUT_CHARS } from "@/services/translation/types";

export type LiveAsrStatus = "idle" | "connecting" | "listening" | "finishing" | "error";
export type LiveAsrError = RecorderError | "busy" | "network" | "unauthorized";

export interface LiveAsrState {
  status: LiveAsrStatus;
  /** Finished utterances, in order. */
  finals: string[];
  /** The utterance being spoken right now (replaced as words arrive). */
  partial: string;
  error: LiveAsrError | null;
}

const IDLE: LiveAsrState = { status: "idle", finals: [], partial: "", error: null };
const MAX_QUEUED_FRAMES = 30; // ~3 s while the socket connects
const MAX_SOCKET_BUFFER = 256 * 1024; // drop audio rather than fall behind live speech

/** Applies one gateway ASR message to the state (pure, so it is unit-tested without audio). */
export function reduceAsrMessage(state: LiveAsrState, message: { type?: unknown; text?: unknown; code?: unknown }): LiveAsrState {
  switch (message.type) {
    case "ready":
      return { ...state, status: state.status === "connecting" ? "listening" : state.status };
    case "partial":
      return typeof message.text === "string" ? { ...state, partial: message.text } : state;
    case "final": {
      if (typeof message.text !== "string" || !message.text) return state;
      // Bounded like typed input: longer text could not be translated and would only grow memory and history.
      if (state.finals.join(" ").length + message.text.length > MAX_INPUT_CHARS) return { ...state, partial: "" };
      return { ...state, finals: [...state.finals, message.text], partial: "" };
    }
    case "error":
      if (message.code === "busy") return { ...state, status: "error", error: "busy" };
      if (message.code === "unauthorized") return { ...state, status: "error", error: "unauthorized" };
      return state;
    default:
      return state;
  }
}

interface Options {
  gateway: Gateway;
  /** App language code to pin, or null to auto-detect (works for en, hi, es, fr). */
  language: string | null;
  onLevel?: (level: number) => void;
  /** Called with the full transcript once the session has finished. */
  onDone?: (transcript: string) => void;
}

/**
 * Live speech recognition while the user speaks: microphone -> AudioWorklet (16 kHz PCM16, 100 ms frames) ->
 * gateway WebSocket -> partial and final transcripts (NVIDIA Nemotron streaming on OllaLink).
 */
export function useRealtimeAsr({ gateway, language, onLevel, onDone }: Options) {
  const [state, setState] = useState<LiveAsrState>(IDLE);
  const stateRef = useRef(state);
  const callbacks = useRef({ onLevel, onDone });
  const starting = useRef(false);
  const parts = useRef<{ socket?: WebSocket; stream?: MediaStream; context?: AudioContext; finishTimer?: ReturnType<typeof setTimeout> }>({});
  useEffect(() => {
    callbacks.current = { onLevel, onDone };
    stateRef.current = state;
  });

  const update = useCallback((next: (s: LiveAsrState) => LiveAsrState) => {
    setState((s) => {
      const value = next(s);
      stateRef.current = value;
      return value;
    });
  }, []);

  const stopCapture = useCallback(() => {
    const p = parts.current;
    p.stream?.getTracks().forEach((t) => t.stop());
    p.context?.close().catch((error: unknown) => console.warn("Closing the audio context failed", error));
    p.stream = undefined;
    p.context = undefined;
    callbacks.current.onLevel?.(0);
  }, []);

  const finish = useCallback(() => {
    const p = parts.current;
    clearTimeout(p.finishTimer);
    if (p.socket && p.socket.readyState <= WebSocket.OPEN) p.socket.close(1000);
    p.socket = undefined;
    stopCapture();
    const s = stateRef.current;
    const transcript = [...s.finals, s.partial].filter(Boolean).join(" ").trim();
    update((prev) => ({ ...prev, status: prev.status === "error" ? "error" : "idle", partial: "" }));
    if (transcript) callbacks.current.onDone?.(transcript);
  }, [stopCapture, update]);

  const fail = useCallback(
    (error: LiveAsrError) => {
      stopCapture();
      const socket = parts.current.socket;
      parts.current.socket = undefined;
      if (socket && socket.readyState <= WebSocket.OPEN) socket.close(1000);
      update((s) => ({ ...s, status: "error", error }));
    },
    [stopCapture, update],
  );

  const start = useCallback(async () => {
    // One session at a time: a second start would orphan the first microphone stream and socket.
    if (starting.current || parts.current.stream || parts.current.socket) return;
    if (!isRecordingSupported() || typeof AudioWorkletNode === "undefined") {
      update(() => ({ ...IDLE, status: "error", error: "unsupported" }));
      return;
    }
    update(() => ({ ...IDLE, status: "connecting" }));
    let stream: MediaStream;
    starting.current = true;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
    } catch (error) {
      update(() => ({ ...IDLE, status: "error", error: mapMediaError(error) }));
      return;
    } finally {
      starting.current = false;
    }
    parts.current.stream = stream;

    let token: string;
    try {
      token = await gateway.token();
    } catch {
      return fail("network");
    }
    const query = language ? `?language=${encodeURIComponent(language)}` : "";
    let socket: WebSocket;
    try {
      socket = new WebSocket(gateway.wsUrl(`/v1/asr/realtime${query}`), ["verba.v1", `bearer.${token}`]);
    } catch (error) {
      // e.g. a CSP refusal or a bad URL: release the microphone instead of leaving it open.
      console.error("Live speech connection could not start", error);
      return fail("network");
    }
    socket.binaryType = "arraybuffer";
    parts.current.socket = socket;
    const queue: ArrayBuffer[] = [];
    let ready = false;

    socket.onmessage = (event) => {
      let message: { type?: unknown; text?: unknown; code?: unknown };
      try {
        message = JSON.parse(String(event.data)) as typeof message;
      } catch {
        return;
      }
      if (message.type === "ready") {
        ready = true;
        for (const frame of queue.splice(0)) socket.send(frame);
      }
      if (message.type === "committed") {
        finish();
        return;
      }
      update((s) => reduceAsrMessage(s, message));
    };
    socket.onclose = (event) => {
      const status = stateRef.current.status;
      if (parts.current.socket !== socket || status === "idle" || status === "error") return;
      if (status === "finishing") return finish();
      fail(event.code === 1013 ? "busy" : event.code === 1008 ? "unauthorized" : "network");
    };

    try {
      const context = new AudioContext();
      parts.current.context = context;
      await context.audioWorklet.addModule(workletUrl);
      const capture = new AudioWorkletNode(context, "pcm16-capture");
      capture.port.onmessage = (event: MessageEvent<{ pcm: ArrayBuffer; level: number }>) => {
        callbacks.current.onLevel?.(event.data.level);
        if (!ready) {
          if (queue.length >= MAX_QUEUED_FRAMES) queue.shift();
          queue.push(event.data.pcm);
        } else if (socket.readyState === WebSocket.OPEN && socket.bufferedAmount < MAX_SOCKET_BUFFER) {
          socket.send(event.data.pcm);
        }
      };
      // A silent sink keeps the graph running without playing the microphone back.
      const sink = context.createGain();
      sink.gain.value = 0;
      context.createMediaStreamSource(stream).connect(capture).connect(sink).connect(context.destination);
    } catch (error) {
      console.error("Audio capture could not start", error);
      fail("failed");
    }
  }, [fail, finish, gateway, language, update]);

  /** Stops the microphone and waits (briefly) for the last words before finishing. */
  const stop = useCallback(() => {
    stopCapture();
    const socket = parts.current.socket;
    if (socket?.readyState === WebSocket.OPEN) {
      update((s) => ({ ...s, status: "finishing" }));
      socket.send(JSON.stringify({ type: "commit" }));
      parts.current.finishTimer = setTimeout(finish, 4000);
    } else {
      finish();
    }
  }, [finish, stopCapture, update]);

  const reset = useCallback(() => {
    finish();
    update(() => IDLE);
  }, [finish, update]);

  useEffect(
    () => () => {
      clearTimeout(parts.current.finishTimer);
      parts.current.socket?.close(1000);
      parts.current.stream?.getTracks().forEach((t) => t.stop());
      parts.current.context?.close().catch(() => undefined);
    },
    [],
  );

  return { ...state, start, stop, reset };
}
