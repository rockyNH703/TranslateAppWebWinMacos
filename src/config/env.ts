export type ApiMode = "mock" | "live";

export interface AppEnv {
  apiMode: ApiMode;
  /** Validated base URL without a trailing slash, or null when unset, invalid, or cleartext in a release build. */
  apiBaseUrl: string | null;
}

export const APP_NAME = "Verba";
export const APP_VERSION: string = typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "0.0.0";

export function parseApiMode(value: string | undefined): ApiMode {
  return value?.trim().toLowerCase() === "live" ? "live" : "mock";
}

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * The session token and microphone audio travel to this URL, so a release build accepts plain http only for a
 * gateway on this machine; anything else fails closed (live mode then reports the service as unavailable).
 */
export function parseBaseUrl(
  value: string | undefined,
  release: boolean = import.meta.env.PROD,
  pageOrigin: string | undefined = typeof window === "undefined" ? undefined : window.location.origin,
): string | null {
  let trimmed = value?.trim();
  // "same-origin": the web app is served by the gateway's own host (e.g. a tunnel whose name changes), so call it there.
  if (trimmed === "same-origin") trimmed = pageOrigin;
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (release && url.protocol === "http:" && !LOOPBACK.has(url.hostname)) return null;
    return url.toString().replace(/\/+$/, "");
  } catch {
    return null;
  }
}

export const env: AppEnv = {
  apiMode: parseApiMode(import.meta.env.VITE_API_MODE),
  apiBaseUrl: parseBaseUrl(import.meta.env.VITE_API_BASE_URL),
};
