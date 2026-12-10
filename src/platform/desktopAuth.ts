import { env } from "@/config/env";
import { isRecord } from "@/lib/persist";
import { AppError } from "@/services/errors";

/**
 * Sign-in in the system browser for the desktop app (RFC 8252 loopback redirect with PKCE). The shell listens on
 * 127.0.0.1 (src-tauri/src/desktop_auth.rs); the web page /desktop-sign-in, signed in, asks the auth service for a
 * one-time code bound to our challenge and sends the browser to that loopback address; the shell passes the code back
 * here as the "desktop-auth" event, and only this webview holds the verifier that can trade it for a session.
 */
export const DESKTOP_AUTH_EVENT = "desktop-auth";

export interface Pkce {
  /** 64 characters of base64url, kept in memory only. */
  verifier: string;
  /** base64url(SHA-256(verifier)), 43 characters. */
  challenge: string;
  /** Ties the loopback callback to this attempt. */
  state: string;
}

const VERIFIER_BYTES = 48;
const STATE_BYTES = 24;
const CODE = /^[A-Za-z0-9._~-]{1,512}$/;

function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

const randomText = (bytes: number) => base64url(crypto.getRandomValues(new Uint8Array(bytes)));

export async function pkceChallenge(verifier: string): Promise<string> {
  return base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
}

export async function createPkce(): Promise<Pkce> {
  const verifier = randomText(VERIFIER_BYTES);
  return { verifier, challenge: await pkceChallenge(verifier), state: randomText(STATE_BYTES) };
}

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const CONFIRMATION_LENGTH = 6;

/**
 * "ABC-DEF": the first 6 base32 characters (RFC 4648) of SHA-256 of the challenge. The app and the browser page both
 * show it, so the user can tell the browser request came from their own app (not from another program on the PC).
 */
export async function confirmationCode(challenge: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(challenge)));
  let code = "";
  let buffer = 0;
  let bits = 0;
  for (const byte of digest) {
    buffer = ((buffer << 8) | byte) & 0xffff;
    bits += 8;
    while (bits >= 5 && code.length < CONFIRMATION_LENGTH) {
      bits -= 5;
      code += BASE32[(buffer >>> bits) & 31];
    }
    if (code.length === CONFIRMATION_LENGTH) break;
  }
  return `${code.slice(0, 3)}-${code.slice(3)}`;
}

const failed = (code: string, message: string, kind: "invalid-response" | "unavailable" | "timeout" = "invalid-response") =>
  new AppError(kind, message, { code });

/** The shell's answer for this attempt: a code, or why there is none. Events of other attempts are ignored (null). */
function outcome(payload: unknown, state: string): { code: string } | AppError | null {
  if (!isRecord(payload) || payload.state !== state) return null;
  if (typeof payload.code === "string" && CODE.test(payload.code)) return { code: payload.code };
  if (payload.error === "timeout") return failed("BROWSER_TIMEOUT", "Sign-in in the browser timed out.", "timeout");
  if (payload.error === "cancelled") return new AppError("aborted", "Sign-in in the browser was cancelled.");
  return failed("BROWSER_SIGN_IN_FAILED", "Sign-in in the browser didn't finish.");
}

/**
 * Opens `<API>/desktop-sign-in` in the system browser for this `pkce` attempt and resolves with the one-time code (the
 * caller keeps the verifier to trade it). Rejects with an AppError: code BROWSER_TIMEOUT / BROWSER_SIGN_IN_FAILED /
 * BROWSER_UNAVAILABLE / SHELL_OUTDATED, or kind "aborted" when `signal` aborts (the shell's listener is stopped too).
 */
export async function waitForBrowserSignIn(pkce: Pkce, signal: AbortSignal): Promise<string> {
  const webBase = env.apiBaseUrl;
  if (!webBase) throw failed("BROWSER_UNAVAILABLE", "No Verba address is configured.", "unavailable");
  const [{ invoke }, { listen }, { openUrl }] = await Promise.all([
    import("@tauri-apps/api/core"),
    import("@tauri-apps/api/event"),
    import("@tauri-apps/plugin-opener"),
  ]);
  const stopListener = () => void invoke("desktop_auth_cancel").catch((error: unknown) => console.error("Couldn't stop the sign-in listener", error));

  let settle: (result: { code: string } | AppError) => void = () => undefined;
  const answered = new Promise<{ code: string } | AppError>((resolve) => (settle = resolve));
  const onAbort = () => settle(new AppError("aborted", "Sign-in in the browser was cancelled."));
  signal.addEventListener("abort", onAbort, { once: true });
  let unlisten: (() => void) | undefined;
  try {
    let port: number;
    try {
      // Registered before the shell starts listening, so even an instant callback is not missed.
      unlisten = await listen<unknown>(DESKTOP_AUTH_EVENT, ({ payload }) => {
        const result = outcome(payload, pkce.state);
        if (result) settle(result);
      });
      if (signal.aborted) throw new AppError("aborted", "Sign-in in the browser was cancelled.");
      port = await invoke<number>("desktop_auth_listen", { state: pkce.state });
    } catch (cause) {
      if (cause instanceof AppError) throw cause;
      // shortcut: any refusal is read as "this shell predates the command" (binding 127.0.0.1:0 practically never fails).
      throw new AppError("unavailable", "This version of the app can't sign in through the browser.", { code: "SHELL_OUTDATED", cause });
    }
    if (signal.aborted) {
      stopListener();
      throw new AppError("aborted", "Sign-in in the browser was cancelled.");
    }
    const url = new URL("/desktop-sign-in", webBase);
    url.search = new URLSearchParams({ port: String(port), challenge: pkce.challenge, state: pkce.state }).toString();
    try {
      await openUrl(url.toString());
    } catch (cause) {
      stopListener();
      throw new AppError("unavailable", "The browser couldn't be opened.", { code: "BROWSER_UNAVAILABLE", cause });
    }
    const result = await answered;
    if (result instanceof AppError) {
      if (result.kind === "aborted") stopListener();
      throw result;
    }
    return result.code;
  } finally {
    signal.removeEventListener("abort", onAbort);
    unlisten?.();
  }
}
