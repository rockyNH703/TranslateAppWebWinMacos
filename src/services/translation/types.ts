/** "auto" asks the service to detect the source language. */
export const AUTO_DETECT = "auto";
export type SourceLanguage = string;

export const MAX_INPUT_CHARS = 5000;

export interface TranslateRequest {
  text: string;
  source: SourceLanguage;
  target: string;
  signal?: AbortSignal;
}

export interface TranslateResult {
  text: string;
  /** The resolved source language (the detected one when the request used "auto"). */
  source: string;
  target: string;
  detected: boolean;
}

/**
 * The only translation contract the UI depends on. The mock adapter implements it today; the live adapter will map
 * it onto the real backend once its API documentation is available (see docs/API-INTEGRATION.md).
 */
export interface TranslationService {
  readonly kind: "mock" | "live";
  translate(request: TranslateRequest): Promise<TranslateResult>;
}
