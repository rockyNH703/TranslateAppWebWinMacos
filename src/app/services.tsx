import { QueryClient } from "@tanstack/react-query";
import { createContext, useContext } from "react";
import { env } from "@/config/env";
import { createGateway, type Gateway } from "@/services/gateway/gateway";
import { createSpeechToTextService, type SpeechToTextService } from "@/services/speech/speechToText";
import { createTranslationService } from "@/services/translation";
import type { TranslationService } from "@/services/translation/types";

/** Every backend dependency the UI uses. Tests and future adapters swap these without touching components. */
export interface AppServices {
  translation: TranslationService;
  speechToText: SpeechToTextService;
  /** The TranslateApp gateway in live mode (realtime ASR, gateway voices); null in demo mode. */
  gateway: Gateway | null;
}

export function createDefaultServices(): AppServices {
  const gateway = env.apiMode === "live" && env.apiBaseUrl ? createGateway(env.apiBaseUrl) : null;
  return {
    translation: createTranslationService(env, gateway),
    speechToText: createSpeechToTextService(env.apiMode),
    gateway,
  };
}

export const ServicesContext = createContext<AppServices | null>(null);

export function useServices(): AppServices {
  const services = useContext(ServicesContext);
  if (!services) throw new Error("useServices must be used inside ServicesContext.Provider");
  return services;
}

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: { queries: { refetchOnWindowFocus: false, retry: 1 }, mutations: { retry: 0 } },
  });
}
