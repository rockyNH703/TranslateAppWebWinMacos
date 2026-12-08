import { APP_VERSION } from "@/config/env";
import { os, runtime } from "@/platform/platform";
import { AppError, type AppErrorKind } from "@/services/errors";
import { linkSignals } from "@/services/http/httpClient";

/**
 * Client for the TranslateApp gateway (F:\TranslateAppGateway, contract/api.ts). The gateway holds the AI provider's
 * key; this app only ever holds a short-lived session token bound to a per-install id.
 */
export interface Gateway {
  readonly baseUrl: string;
  /** Authorised fetch against the gateway; refreshes the session once on 401; gives up after `timeoutMs`. */
  fetch(path: string, init?: RequestInit, timeoutMs?: number): Promise<Response>;
  token(): Promise<string>;
  /** Forgets the session (e.g. the live-speech socket was refused with it), so the next call gets a fresh one. */
  invalidate(): void;
  /** ws:// or wss:// URL for a gateway path. */
  wsUrl(path: string): string;
}

const CLIENT_ID_KEY = "verba.clientId";
const REFRESH_MARGIN_MS = 60_000;
let memoryClientId: string | null = null;

export function clientId(): string {
  try {
    let id = localStorage.getItem(CLIENT_ID_KEY);
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem(CLIENT_ID_KEY, id);
    }
    return id;
  } catch {
    memoryClientId ??= crypto.randomUUID();
    return memoryClientId;
  }
}

export function gatewayPlatform(): "web" | "windows" | "macos" {
  if (runtime === "web") return "web";
  return os === "macos" ? "macos" : "windows";
}

/** App codes to the provider's base codes ("zh-Hans" -> "zh", "pt" stays "pt"). */
export function toApiCode(code: string): string {
  return code.split("-")[0].toLowerCase();
}

export function fromApiCode(code: string): string {
  return code === "zh" ? "zh-Hans" : code;
}

const KIND_BY_CODE: Record<string, AppErrorKind> = {
  bad_request: "invalid-request",
  unsupported_language: "unsupported-language",
  payload_too_large: "invalid-request",
  unauthorized: "permission-denied",
  token_expired: "permission-denied",
  rate_limited: "rate-limited",
  busy: "rate-limited",
  upstream_timeout: "timeout",
  upstream_unavailable: "server",
  internal_error: "server",
};

/** Turns a gateway error response into an AppError (the UI already explains each kind). */
export async function gatewayError(response: Response): Promise<AppError> {
  let code = "";
  let message = `Gateway responded ${response.status}.`;
  try {
    const body = (await response.json()) as { error?: { code?: unknown; message?: unknown } };
    if (typeof body.error?.code === "string") code = body.error.code;
    if (typeof body.error?.message === "string") message = body.error.message;
  } catch {
    // not JSON: keep the status message
  }
  // Own keys only: a server code such as "constructor" must not resolve to an Object.prototype member.
  const known = Object.hasOwn(KIND_BY_CODE, code) ? KIND_BY_CODE[code] : undefined;
  return new AppError(known ?? (response.status >= 500 ? "server" : "unknown"), message, { status: response.status });
}

const SESSION_TIMEOUT_MS = 10_000; // a hung session request must not keep the microphone open

/** Bounds every gateway call: just above the gateway's 30 s provider ceiling, so only a stalled network path trips it. */
export const REQUEST_TIMEOUT_MS = 35_000;
const SESSION_KEY = "verba.session";

interface CachedSession {
  token: string;
  expiresAt: number;
}

// The anonymous 15-minute token survives reloads within the tab, so a page load costs no extra session round trip.
// sessionStorage is per tab and is cleared when it closes; the strict CSP (script-src 'self') guards it.
function loadSession(base: string): CachedSession | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(SESSION_KEY) ?? "null") as Partial<CachedSession & { base: string }> | null;
    if (value?.base !== base || typeof value.token !== "string" || typeof value.expiresAt !== "number") return null;
    return { token: value.token, expiresAt: value.expiresAt };
  } catch {
    return null;
  }
}

function storeSession(base: string, session: CachedSession | null): void {
  try {
    if (session) sessionStorage.setItem(SESSION_KEY, JSON.stringify({ ...session, base }));
    else sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // storage unavailable: the in-memory copy still works
  }
}

export function createGateway(baseUrl: string, fetchImpl: typeof fetch = globalThis.fetch.bind(globalThis), now = () => Date.now()): Gateway {
  const base = baseUrl.replace(/\/+$/, "");
  let cached: CachedSession | null = loadSession(base);
  let inflight: Promise<string> | null = null;

  async function issue(): Promise<string> {
    let response: Response;
    try {
      response = await fetchImpl(`${base}/v1/session`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ client_id: clientId(), platform: gatewayPlatform(), app_version: APP_VERSION }),
        signal: AbortSignal.timeout(SESSION_TIMEOUT_MS),
      });
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === "TimeoutError") {
        throw new AppError("timeout", "The translation service took too long to answer.", { cause });
      }
      throw new AppError("network", "Can't reach the translation service.", { cause });
    }
    if (!response.ok) throw await gatewayError(response);
    let body: { token?: unknown; expires_in?: unknown };
    try {
      body = (await response.json()) as typeof body;
    } catch (cause) {
      throw new AppError("invalid-response", "The gateway sent an unexpected session.", { cause });
    }
    if (typeof body.token !== "string" || typeof body.expires_in !== "number") {
      throw new AppError("invalid-response", "The gateway sent an unexpected session.");
    }
    cached = { token: body.token, expiresAt: now() + body.expires_in * 1000 };
    storeSession(base, cached);
    return body.token;
  }

  async function token(): Promise<string> {
    if (cached && cached.expiresAt - now() > REFRESH_MARGIN_MS) return cached.token;
    inflight ??= issue().finally(() => {
      inflight = null;
    });
    return inflight;
  }

  return {
    baseUrl: base,
    token,
    invalidate() {
      cached = null;
      storeSession(base, null);
    },
    wsUrl: (path) => `${base.replace(/^http/, "ws")}${path}`,
    async fetch(path, init = {}, timeoutMs = REQUEST_TIMEOUT_MS) {
      for (let attempt = 0; ; attempt += 1) {
        const used = await token();
        // shortcut: the timeout covers the response headers only; bodies here are small (JSON, short audio).
        const link = linkSignals(init.signal ?? undefined, timeoutMs);
        let response: Response;
        try {
          response = await fetchImpl(`${base}${path}`, {
            ...init,
            headers: { ...(init.headers as Record<string, string> | undefined), Authorization: `Bearer ${used}` },
            signal: link.signal,
          });
        } catch (cause) {
          if (link.didTimeOut()) throw new AppError("timeout", "The translation service took too long to answer.", { cause });
          if (init.signal?.aborted) throw cause; // the caller cancelled: keep the AbortError
          throw new AppError("network", "Can't reach the translation service.", { cause });
        } finally {
          link.dispose();
        }
        if (response.status !== 401 || attempt > 0) return response;
        // Expired or revoked: get a new session once. Only drop the cache if no other request refreshed it already.
        if (cached?.token === used) {
          cached = null;
          storeSession(base, null);
        }
      }
    },
  };
}
