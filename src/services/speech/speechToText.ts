import type { ApiMode } from "@/config/env";
import { AppError } from "@/services/errors";

export interface TranscribeRequest {
  audio: Blob;
  /** Language spoken in the recording, or "auto". */
  language: string;
  signal?: AbortSignal;
}

export interface Transcript {
  text: string;
  language: string;
}

/**
 * Speech recognition contract. Recording happens locally in the browser/webview; turning audio into text needs the
 * backend speech service, which is not connected yet.
 */
export interface SpeechToTextService {
  readonly kind: "unavailable" | "demo" | "live";
  transcribe(request: TranscribeRequest): Promise<Transcript>;
}

export const unavailableSpeechService: SpeechToTextService = {
  kind: "unavailable",
  async transcribe(): Promise<Transcript> {
    throw new AppError("unavailable", "Speech recognition is waiting for the speech API.");
  },
};

/**
 * Demo-mode stand-in: returns a fixed sample sentence so the processing and result states can be reviewed.
 * The UI labels this as a demo transcript; it does not listen to the audio.
 */
export function createDemoSpeechService(delayMs = 900): SpeechToTextService {
  return {
    kind: "demo",
    transcribe({ language, signal }: TranscribeRequest): Promise<Transcript> {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(
          () => resolve({ text: "Where is the nearest pharmacy?", language: language === "auto" ? "en" : language }),
          delayMs,
        );
        signal?.addEventListener(
          "abort",
          () => {
            clearTimeout(timer);
            reject(new AppError("aborted", "The request was cancelled."));
          },
          { once: true },
        );
      });
    },
  };
}

export function createSpeechToTextService(mode: ApiMode): SpeechToTextService {
  return mode === "mock" ? createDemoSpeechService() : unavailableSpeechService;
}
