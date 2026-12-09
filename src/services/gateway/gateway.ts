import { AppError, type AppErrorKind } from "@/services/errors";
import { linkSignals } from "@/services/http/httpClient";

/**
 * Client for the TranslateApp gateway (F:\TranslateAppGateway, contract/api.ts). The gateway holds the AI provider's
 * key; this app only ever holds a short-lived account token (from the signed-in session), in memory.
 */
export interface Gateway {
  readonly baseUrl: string;
  /** Authorised fetch against the gateway; gets a new token once on 401; gives up after `timeoutMs`. */
  fetch(path: string, init?: RequestInit, timeoutMs?: number): Promise<Response>;
  /** The current account token; rejects with kind "signed-out" when the session has ended. */
  token(): Promise<string>;
  /** Forgets the token (sign-out, or the live-speech socket refused it), so the next call gets a fresh one. */
  invalidate(): void;
  /** ws:// or wss:// URL for a gateway path. */
  wsUrl(path: string): string;
}

export interface GatewayOptions {
  fetchImpl?: typeof fetch;
  now?: () => number;
  /** Called when the auth service says there is no session any more (GET /v1/auth/token answered 401). */
  onSignedOut?: () => void;
}

const TOKEN_PATH = "/v1/auth/token";
const REFRESH_MARGIN_MS = 60_000;
/** The auth service's tokens live 5 minutes; used only when a token's own `exp` can't be read. */
const DEFAULT_TOKEN_TTL_MS = 5 * 60_000;

/** The token's expiry from its JWT payload (read, not verified: the gateway verifies it). */
function tokenExpiry(token: string): number | null {
  try {
    const payload = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const exp = (JSON.parse(atob(payload)) as { exp?: unknown }).exp;
    return typeof exp === "number" ? exp * 1000 : null;
  } catch {
    return null;
  }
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

const TOKEN_TIMEOUT_MS = 10_000; // a hung token request must not keep the microphone open

/** Bounds every gateway call: just above the gateway's 30 s provider ceiling, so only a stalled network path trips it. */
export const REQUEST_TIMEOUT_MS = 35_000;

interface CachedToken {
  token: string;
  expiresAt: number;
}

export function createGateway(baseUrl: string, options: GatewayOptions = {}): Gateway {
  const { fetchImpl = globalThis.fetch.bind(globalThis), now = () => Date.now(), onSignedOut } = options;
  const base = baseUrl.replace(/\/+$/, "");
  // Memory only: never localStorage or sessionStorage. A page load costs one token request (the cookie stays HttpOnly).
  let cached: CachedToken | null = null;
  let inflight: Promise<string> | null = null;
  // Bumped on sign-out: a token request that started before it can never be cached or handed to the next user.
  let generation = 0;

  async function issue(): Promise<string> {
    const started = generation;
    const signedOut = () => new AppError("signed-out", "The session has ended.", { status: 401 });
    let response: Response;
    try {
      response = await fetchImpl(`${base}${TOKEN_PATH}`, {
        method: "GET",
        headers: { Accept: "application/json" },
        credentials: "include", // the session cookie, also from the desktop app's own origin
        signal: AbortSignal.timeout(TOKEN_TIMEOUT_MS),
      });
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === "TimeoutError") {
        throw new AppError("timeout", "The translation service took too long to answer.", { cause });
      }
      throw new AppError("network", "Can't reach the translation service.", { cause });
    }
    if (response.status === 401) {
      cached = null;
      onSignedOut?.();
      throw new AppError("signed-out", "The session has ended.", { status: 401 });
    }
    if (!response.ok) throw await gatewayError(response);
    let body: { token?: unknown };
    try {
      body = (await response.json()) as typeof body;
    } catch (cause) {
      throw new AppError("invalid-response", "The auth service sent an unexpected token.", { cause });
    }
    if (typeof body.token !== "string" || body.token.length === 0) {
      throw new AppError("invalid-response", "The auth service sent an unexpected token.");
    }
    if (started !== generation) throw signedOut();
    cached = { token: body.token, expiresAt: tokenExpiry(body.token) ?? now() + DEFAULT_TOKEN_TTL_MS };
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
      generation += 1;
      cached = null;
      inflight = null;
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
        // Expired or revoked (token_expired / unauthorized): get a new token once; a 401 from the auth service then
        // means the session has ended. Only drop the cache if no other request refreshed it already.
        if (cached?.token === used) cached = null;
      }
    },
  };
}
