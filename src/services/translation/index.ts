import { env, type AppEnv } from "@/config/env";
import type { Gateway } from "@/services/gateway/gateway";
import { createLiveTranslationService } from "@/services/translation/liveTranslationService";
import { createMockTranslationService } from "@/services/translation/mockTranslationService";
import type { TranslationService } from "@/services/translation/types";

/** Picks the adapter from configuration. Live mode is `VITE_API_MODE=live` plus `VITE_API_BASE_URL` (the gateway). */
export function createTranslationService(config: AppEnv = env, gateway: Gateway | null = null): TranslationService {
  return config.apiMode === "live" ? createLiveTranslationService(gateway) : createMockTranslationService();
}

export * from "@/services/translation/types";
