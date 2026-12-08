import { AppError } from "@/services/errors";
import { fromApiCode, type Gateway, gatewayError, toApiCode } from "@/services/gateway/gateway";
import { AUTO_DETECT, type TranslateRequest, type TranslateResult, type TranslationService } from "@/services/translation/types";

/** Provider: 95 % of translations within 1.5 s; past this the user gets an error with Try again, not a spinner. */
export const TRANSLATE_TIMEOUT_MS = 15_000;
const MAX_BUSY_WAIT_MS = 2000;

function pause(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException("Aborted", "AbortError"));
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(new DOMException("Aborted", "AbortError"));
      },
      { once: true },
    );
  });
}

/**
 * Real translation through the TranslateApp gateway (Tencent Hy-MT3 on OllaLink). The provider does not report a
 * detected language, so auto-detected results keep "auto" as their source.
 */
export function createLiveTranslationService(gateway: Gateway | null): TranslationService {
  return {
    kind: "live",
    async translate(request: TranslateRequest): Promise<TranslateResult> {
      if (!gateway) throw new AppError("unavailable", "VITE_API_BASE_URL is not set, so there is no gateway to call.");
      const body = {
        text: request.text,
        target: toApiCode(request.target),
        ...(request.source !== AUTO_DETECT ? { source: toApiCode(request.source) } : {}),
      };
      const send = () =>
        gateway.fetch(
          "/v1/translate",
          { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: request.signal },
          TRANSLATE_TIMEOUT_MS,
        );
      let response = await send();
      if (response.status === 502 || response.status === 503) {
        // The provider is briefly busy or fails a call (2-5 % of production calls, 2026-12-08): one more try after a
        // short pause, for every screen. Timeouts (504) are not retried: they already waited.
        const retryAfter = Number(response.headers.get("retry-after")) || (response.status === 503 ? 1 : 0.3);
        await pause(Math.min(retryAfter * 1000, MAX_BUSY_WAIT_MS), request.signal);
        response = await send();
      }
      if (!response.ok) throw await gatewayError(response);
      let data: { translation?: unknown; source?: unknown };
      try {
        data = (await response.json()) as typeof data;
      } catch (cause) {
        if (request.signal?.aborted) throw cause;
        throw new AppError("invalid-response", "The gateway sent an unexpected answer.", { cause });
      }
      if (typeof data.translation !== "string") throw new AppError("invalid-response", "The gateway sent an unexpected answer.");
      return {
        text: data.translation,
        source: typeof data.source === "string" ? fromApiCode(data.source) : request.source,
        target: request.target,
        detected: false,
      };
    },
  };
}
