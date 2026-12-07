export type ApiMode = "mock" | "live";

export interface AppEnv {
  apiMode: ApiMode;
  /** Validated http(s) base URL without a trailing slash, or null when unset or invalid. */
  apiBaseUrl: string | null;
}

export const APP_NAME = "Verba";
export const APP_VERSION: string = typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "0.0.0";

export function parseApiMode(value: string | undefined): ApiMode {
  return value?.trim().toLowerCase() === "live" ? "live" : "mock";
}

export function parseBaseUrl(value: string | undefined): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return url.toString().replace(/\/+$/, "");
  } catch {
    return null;
  }
}

export const env: AppEnv = {
  apiMode: parseApiMode(import.meta.env.VITE_API_MODE),
  apiBaseUrl: parseBaseUrl(import.meta.env.VITE_API_BASE_URL),
};
