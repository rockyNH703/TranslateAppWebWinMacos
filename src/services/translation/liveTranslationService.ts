import { AppError } from "@/services/errors";
import { fromApiCode, type Gateway, gatewayError, toApiCode } from "@/services/gateway/gateway";
import { AUTO_DETECT, type TranslateRequest, type TranslateResult, type TranslationService } from "@/services/translation/types";

/** Provider: 95 % of translations within 1.5 s; past this the user gets an error with Try again, not a spinner. */
export const TRANSLATE_TIMEOUT_MS = 15_000;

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
      const response = await gateway.fetch("/v1/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: request.signal,
      }, TRANSLATE_TIMEOUT_MS);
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
