import { useCallback, useEffect, useRef, useState } from "react";

export type RecorderStatus = "idle" | "requesting" | "recording" | "stopped" | "error";
export type RecorderError = "unsupported" | "denied" | "no-device" | "failed";

export interface RecorderState {
  status: RecorderStatus;
  error: RecorderError | null;
  blob: Blob | null;
  elapsedMs: number;
}

interface RecorderOptions {
  maxDurationMs?: number;
  /** Called every animation frame with the input level (0 to 1). Used to draw the meter without re-rendering. */
  onLevel?: (level: number) => void;
  /** Called once with the finished recording. */
  onStop?: (blob: Blob) => void;
}

export function isRecordingSupported(): boolean {
  return typeof navigator !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia) && typeof MediaRecorder !== "undefined";
}

export function mapMediaError(error: unknown): RecorderError {
  const name = error instanceof DOMException || error instanceof Error ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError" || name === "PermissionDeniedError") return "denied";
  if (name === "NotFoundError" || name === "DevicesNotFoundError" || name === "OverconstrainedError") return "no-device";
  return "failed";
}

function pickMimeType(): string | undefined {
  const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
  return candidates.find((type) => MediaRecorder.isTypeSupported?.(type));
}

const IDLE: RecorderState = { status: "idle", error: null, blob: null, elapsedMs: 0 };

interface Resources {
  stream?: MediaStream;
  recorder?: MediaRecorder;
  audioContext?: AudioContext;
  frame?: number;
  timer?: ReturnType<typeof setInterval>;
  startedAt?: number;
}

/** Records microphone audio locally with MediaRecorder. Nothing leaves the device here. */
export function useRecorder({ maxDurationMs = 60_000, onLevel, onStop }: RecorderOptions = {}) {
  const [state, setState] = useState<RecorderState>(IDLE);
  const resources = useRef<Resources>({});
  const callbacks = useRef({ onLevel, onStop });
  useEffect(() => {
    callbacks.current = { onLevel, onStop };
  });

  const release = useCallback(() => {
    const r = resources.current;
    if (r.frame !== undefined) cancelAnimationFrame(r.frame);
    if (r.timer !== undefined) clearInterval(r.timer);
    r.stream?.getTracks().forEach((track) => track.stop());
    r.audioContext?.close().catch((error: unknown) => console.warn("Closing the audio context failed", error));
    resources.current = {};
    callbacks.current.onLevel?.(0);
  }, []);

  // Stop the microphone if the page unmounts mid-recording.
  useEffect(() => release, [release]);

  const start = useCallback(async () => {
    if (!isRecordingSupported()) {
      setState({ ...IDLE, status: "error", error: "unsupported" });
      return;
    }
    setState({ ...IDLE, status: "requesting" });
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (error) {
      setState({ ...IDLE, status: "error", error: mapMediaError(error) });
      return;
    }

    const mimeType = pickMimeType();
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    } catch {
      stream.getTracks().forEach((track) => track.stop());
      setState({ ...IDLE, status: "error", error: "failed" });
      return;
    }
    const chunks: Blob[] = [];
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.push(event.data);
    };
    recorder.onstop = () => {
      const blob = new Blob(chunks, { type: recorder.mimeType || mimeType || "audio/webm" });
      release();
      setState((s) => ({ ...s, status: "stopped", blob }));
      callbacks.current.onStop?.(blob);
    };

    const r: Resources = { stream, recorder, startedAt: performance.now() };
    try {
      const audioContext = new AudioContext();
      const analyser = audioContext.createAnalyser();
      analyser.fftSize = 512;
      audioContext.createMediaStreamSource(stream).connect(analyser);
      const samples = new Uint8Array(analyser.fftSize);
      const tick = () => {
        analyser.getByteTimeDomainData(samples);
        let sum = 0;
        for (const value of samples) {
          const x = (value - 128) / 128;
          sum += x * x;
        }
        callbacks.current.onLevel?.(Math.min(1, Math.sqrt(sum / samples.length) * 4));
        r.frame = requestAnimationFrame(tick);
      };
      r.audioContext = audioContext;
      r.frame = requestAnimationFrame(tick);
    } catch (error) {
      // The level meter is decorative; recording still works without it.
      console.warn("Audio level meter unavailable", error);
    }
    r.timer = setInterval(() => {
      const elapsedMs = performance.now() - (r.startedAt ?? 0);
      setState((s) => ({ ...s, elapsedMs }));
      if (elapsedMs >= maxDurationMs && recorder.state === "recording") recorder.stop();
    }, 250);
    resources.current = r;
    recorder.start();
    setState({ ...IDLE, status: "recording" });
  }, [maxDurationMs, release]);

  const stop = useCallback(() => {
    const recorder = resources.current.recorder;
    if (recorder?.state === "recording") recorder.stop();
  }, []);

  const reset = useCallback(() => {
    release();
    setState(IDLE);
  }, [release]);

  return { ...state, start, stop, reset };
}
