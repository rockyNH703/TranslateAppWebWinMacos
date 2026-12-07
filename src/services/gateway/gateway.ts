import { APP_VERSION } from "@/config/env";
import { os, runtime } from "@/platform/platform";
import { AppError, type AppErrorKind } from "@/services/errors";

/**
 * Client for the TranslateApp gateway (F:\TranslateAppGateway, contract/api.ts). The gateway holds the AI provider's
 * key; this app only ever holds a short-lived session token bound to a per-install id.
 */
export interface Gateway {
  readonly baseUrl: string;
  /** Authorised fetch against the gateway; refreshes the session once on 401. */
  fetch(path: string, init?: RequestInit): Promise<Response>;
  token(): Promise<string>;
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
  unsupported_language: "invalid-request",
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

export function createGateway(baseUrl: string, fetchImpl: typeof fetch = globalThis.fetch.bind(globalThis), now = () => Date.now()): Gateway {
  const base = baseUrl.replace(/\/+$/, "");
  let cached: { token: string; expiresAt: number } | null = null;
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
    wsUrl: (path) => `${base.replace(/^http/, "ws")}${path}`,
    async fetch(path, init = {}) {
      for (let attempt = 0; ; attempt += 1) {
        const response = await fetchImpl(`${base}${path}`, {
          ...init,
          headers: { ...(init.headers as Record<string, string> | undefined), Authorization: `Bearer ${await token()}` },
        });
        if (response.status !== 401 || attempt > 0) return response;
        cached = null; // expired or revoked: get a new session once
      }
    },
  };
}
