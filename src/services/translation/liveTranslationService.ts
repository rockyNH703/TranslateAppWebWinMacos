import { AppError } from "@/services/errors";
import type { HttpClient } from "@/services/http/httpClient";
import type { TranslateRequest, TranslateResult, TranslationService } from "@/services/translation/types";

/**
 * Adapter for the real backend.
 *
 * The backend exists but its API documentation has not been provided yet, so the endpoint, request body and
 * response shape are deliberately NOT guessed here. Until docs/API-INTEGRATION.md is completed this adapter fails
 * with a clear "unavailable" error, which the UI shows as "The translation service isn't connected yet."
 *
 * To connect it: implement `translate` with `client.request({ path, body, signal }, parseResponse)`, where
 * `parseResponse` validates the documented JSON into a TranslateResult.
 */
export function createLiveTranslationService(client: HttpClient | null): TranslationService {
  return {
    kind: "live",
    async translate(_request: TranslateRequest): Promise<TranslateResult> {
      if (!client) {
        throw new AppError("unavailable", "VITE_API_BASE_URL is not set, so there is no backend to call.");
      }
      throw new AppError("unavailable", "The live translation mapping is waiting for the API documentation.");
    },
  };
}
