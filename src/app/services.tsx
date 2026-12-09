import { QueryClient } from "@tanstack/react-query";
import { createContext, useContext } from "react";
import { type AppEnv, env } from "@/config/env";
import { useSessionStore } from "@/features/auth/sessionStore";
import { type AuthService, createAuthService } from "@/services/auth";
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
  /** Accounts: every screen of the app needs a signed-in user. */
  auth: AuthService;
}

export function createDefaultServices(config: AppEnv = env): AppServices {
  const gateway =
    config.apiMode === "live" && config.apiBaseUrl
      ? createGateway(config.apiBaseUrl, { onSignedOut: () => useSessionStore.getState().signedOut("expired") })
      : null;
  return {
    translation: createTranslationService(config, gateway),
    speechToText: createSpeechToTextService(config.apiMode),
    gateway,
    auth: createAuthService(config),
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
