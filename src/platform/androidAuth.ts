import { isRecord } from "@/lib/persist";
import type { Pkce } from "@/platform/desktopAuth";
import { capacitorBridge } from "@/platform/platform";
import type { SocialProvider } from "@/services/auth/types";
import { AppError } from "@/services/errors";

/**
 * Sign-in in the browser for the Android app: the same hand-off as the desktop (one-time code + PKCE), returned
 * through the app's verified App Link instead of a loopback port. The shell (mobile-shell/android, VerbaShellPlugin)
 * opens `<host>/desktop-sign-in?target=android&challenge&state[&provider]` in a Chrome Auth Tab (a Custom Tab where
 * Auth Tab is missing), waits for `<host>/app/android-callback?code&state`, checks the state and answers with the code.
 * The verifier never leaves this page: only this webview can trade the code (same origin, the cookie is set here).
 * The iOS shell (mobile-shell/ios, VerbaShellPlugin.swift) answers the same call: it opens `target=ios` in an
 * ASWebAuthenticationSession whose https callback is `<host>/app/ios-callback`.
 */
const CODE = /^[A-Za-z0-9_-]{43}$/;

const failed = (code: string, message: string, kind: "invalid-response" | "unavailable" = "invalid-response", cause?: unknown) =>
  new AppError(kind, message, { code, cause });

/** The shell's refusal (Capacitor rejects with `{code}`) as the errors the sign-in screen knows. */
function refusal(cause: unknown): AppError {
  const code = isRecord(cause) ? cause.code : undefined;
  if (code === "cancelled") return new AppError("aborted", "Sign-in in the browser was cancelled.");
  if (code === "BROWSER_UNAVAILABLE") return failed("BROWSER_UNAVAILABLE", "The browser couldn't be opened.", "unavailable", cause);
  // Capacitor's answer for a plugin or method this shell doesn't have.
  if (code === "UNIMPLEMENTED") return failed("SHELL_OUTDATED", "This version of the app can't sign in through the browser.", "unavailable", cause);
  return failed("BROWSER_SIGN_IN_FAILED", "Sign-in in the browser didn't finish.", "invalid-response", cause);
}

/** Resolves with the one-time code for this `pkce` attempt; rejects like waitForBrowserSignIn (desktopAuth.ts). */
export async function waitForAndroidSignIn(pkce: Pkce, signal: AbortSignal, provider?: SocialProvider): Promise<string> {
  const bridge = capacitorBridge();
  if (!bridge) throw failed("SHELL_OUTDATED", "This version of the app can't sign in through the browser.", "unavailable");
  const request = { challenge: pkce.challenge, state: pkce.state, ...(provider ? { provider } : {}) };
  let onAbort: () => void = () => undefined;
  const aborted = new Promise<never>((_resolve, reject) => {
    onAbort = () => reject(new AppError("aborted", "Sign-in in the browser was cancelled."));
    if (signal.aborted) onAbort();
    else signal.addEventListener("abort", onAbort, { once: true });
  });
  try {
    const answer = await Promise.race([bridge.nativePromise("VerbaShell", "signIn", request).catch((cause: unknown) => Promise.reject(refusal(cause))), aborted]);
    if (!isRecord(answer) || answer.state !== pkce.state || typeof answer.code !== "string" || !CODE.test(answer.code)) {
      throw failed("BROWSER_SIGN_IN_FAILED", "Sign-in in the browser didn't finish.");
    }
    return answer.code;
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
}
