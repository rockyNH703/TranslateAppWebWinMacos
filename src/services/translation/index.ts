import { env, type AppEnv } from "@/config/env";
import { createHttpClient } from "@/services/http/httpClient";
import { createLiveTranslationService } from "@/services/translation/liveTranslationService";
import { createMockTranslationService } from "@/services/translation/mockTranslationService";
import type { TranslationService } from "@/services/translation/types";

/** Picks the adapter from configuration. Switching to the real API is `VITE_API_MODE=live` plus the base URL. */
export function createTranslationService(config: AppEnv = env): TranslationService {
  if (config.apiMode === "live") {
    return createLiveTranslationService(config.apiBaseUrl ? createHttpClient({ baseUrl: config.apiBaseUrl }) : null);
  }
  return createMockTranslationService();
}

export * from "@/services/translation/types";
