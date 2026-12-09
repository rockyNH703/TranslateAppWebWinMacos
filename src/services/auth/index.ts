import { type AppEnv, env } from "@/config/env";
import { createLiveAuthService } from "@/services/auth/liveAuthService";
import { createMockAuthService } from "@/services/auth/mockAuthService";
import type { AuthService } from "@/services/auth/types";

/** Live mode talks to the auth service next to the gateway; demo mode keeps accounts in the tab (no network). */
export function createAuthService(config: AppEnv = env): AuthService {
  return config.apiMode === "live" ? createLiveAuthService(config.apiBaseUrl) : createMockAuthService();
}

export * from "@/services/auth/types";
