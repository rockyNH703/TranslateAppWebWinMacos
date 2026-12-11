import { SIGN_IN_PATH } from "@/features/auth/routes";
import { os } from "@/platform/platform";
import type { DesktopHandoffRequest, DesktopSignInLink } from "@/services/auth/types";

/** The web page the desktop app opens in the system browser to borrow this browser's sign-in. */
export const DESKTOP_SIGN_IN_PATH = "/desktop-sign-in";
/** The Android app's App Link (auth service: /desktop/handoff with target "android"); the shell claims exactly this path. */
export const ANDROID_CALLBACK_PATH = "/app/android-callback";
/** The iOS app's sign-in return (target "ios"): its ASWebAuthenticationSession completes on exactly this https path. */
export const IOS_CALLBACK_PATH = "/app/ios-callback";
/** The Android shell's application id (mobile-shell/android); the fallback page opens only this app. */
export const ANDROID_PACKAGE = "com.verba.translator";

// The auth service's rules: challenge = base64url(SHA-256), state 16–128 URL-safe characters, an unprivileged port.
const CHALLENGE = /^[A-Za-z0-9_-]{43}$/;
const STATE = /^[A-Za-z0-9_-]{16,128}$/;
const PORT = /^[1-9]\d{3,4}$/;
const MIN_PORT = 1024;
const MAX_PORT = 65535;

/**
 * The link's port (desktop) or `target=android|ios`, its challenge and state (and `provider=google`, if given), or null
 * when any of them breaks the rules.
 */
export function desktopHandoffFrom(search: string): DesktopSignInLink | null {
  const params = new URLSearchParams(search);
  const port = params.get("port") ?? "";
  const challenge = params.get("challenge") ?? "";
  const state = params.get("state") ?? "";
  if (!CHALLENGE.test(challenge) || !STATE.test(state)) return null;
  const provider = params.get("provider") === "google" ? { provider: "google" as const } : {};
  if (params.has("target")) {
    const target = params.get("target");
    return (target === "android" || target === "ios") && !params.has("port") ? { target, challenge, state, ...provider } : null;
  }
  if (!PORT.test(port)) return null;
  const number = Number(port);
  if (number < MIN_PORT || number > MAX_PORT) return null;
  return { port: number, challenge, state, ...provider };
}

/** The app a hand-off link signs in, from its target (never the user agent: an iPad's browser says Macintosh). */
export function appNameFor(link: DesktopHandoffRequest): string {
  if ("port" in link) return os === "macos" ? "Verba for Mac" : "Verba for Windows";
  return link.target === "ios" ? "Verba for iOS" : "Verba for Android";
}

/** The app a sign-in that returns to `next` (the hand-off page) is for; null when `next` is not that page. */
export function appNameForNext(next: string): string | null {
  if (!isDesktopSignInNext(next)) return null;
  const link = desktopHandoffFrom(next.slice(DESKTOP_SIGN_IN_PATH.length));
  return link ? appNameFor(link) : "the Verba app";
}

/** The hand-off request of a link (without the provider it was opened for). */
export function handoffRequest(link: DesktopHandoffRequest): DesktopHandoffRequest {
  return "port" in link ? { port: link.port, challenge: link.challenge, state: link.state } : { target: link.target, challenge: link.challenge, state: link.state };
}

const FLOW_KEY = "verba.desktop-sign-in";
/** A sign-in started on this page must finish within this time to hand over without a click. */
const FLOW_MAX_AGE_MS = 15 * 60 * 1000;

/**
 * Marks that this tab sends the user to sign in for this request (its state). Only a session signed in after that, in
 * this same tab, goes to the app without a click: a page that merely links a signed-in visitor here gets nothing
 * unless they click Continue.
 */
export function rememberDesktopSignIn(state: string): void {
  try {
    sessionStorage.setItem(FLOW_KEY, JSON.stringify({ state, at: Date.now() }));
  } catch {
    // storage blocked: the page then asks for a click
  }
}

/** True when this tab sent the user to sign in for `state` (recently); see rememberDesktopSignIn. */
export function signedInForDesktop(state: string): boolean {
  try {
    const flow: unknown = JSON.parse(sessionStorage.getItem(FLOW_KEY) ?? "null");
    if (typeof flow !== "object" || flow === null) return false;
    const { state: started, at } = flow as { state?: unknown; at?: unknown };
    return started === state && typeof at === "number" && Date.now() - at >= 0 && Date.now() - at < FLOW_MAX_AGE_MS;
  } catch {
    return false;
  }
}

export function forgetDesktopSignIn(): void {
  try {
    sessionStorage.removeItem(FLOW_KEY);
  } catch {
    // nothing to forget
  }
}

/** This page with only its three checked parameters, e.g. as the screen to return to after signing in. */
export function desktopSignInPath(request: DesktopHandoffRequest): string {
  const { challenge, state } = request;
  const where: Record<string, string> = "port" in request ? { port: String(request.port) } : { target: request.target };
  return `${DESKTOP_SIGN_IN_PATH}?${new URLSearchParams({ ...where, challenge, state })}`;
}

export function signInForDesktopPath(request: DesktopHandoffRequest): string {
  return `${SIGN_IN_PATH}?${new URLSearchParams({ next: desktopSignInPath(request) })}`;
}

/** True when sign-in will return to the desktop sign-in page. */
export function isDesktopSignInNext(next: string): boolean {
  return next === DESKTOP_SIGN_IN_PATH || next.startsWith(`${DESKTOP_SIGN_IN_PATH}?`);
}

/** Only the app's own callback (its loopback port, or the mobile app's path here), never another address the server might answer with. */
export function isDesktopCallback(address: string, request: DesktopHandoffRequest): boolean {
  const mobilePath = "target" in request && request.target === "ios" ? IOS_CALLBACK_PATH : ANDROID_CALLBACK_PATH;
  const callback = "port" in request ? `http://127.0.0.1:${request.port}/callback` : `${window.location.origin}${mobilePath}`;
  return address.startsWith(`${callback}?`);
}

// The auth service's code: 43 base64url characters.
const CODE = /^[A-Za-z0-9_-]{43}$/;

/**
 * When the browser shows the App Link page instead of handing it to the app (no verified link, links set to open in
 * the browser): an Android intent link for the Verba app only (explicit package), with the checked code and state.
 * Null for anything else, so a crafted link can't add intent extras.
 */
export function androidReturnLink(search: string): string | null {
  const params = new URLSearchParams(search);
  const code = params.get("code") ?? "";
  const state = params.get("state") ?? "";
  if (!CODE.test(code) || !STATE.test(state)) return null;
  return `intent://${window.location.host}${ANDROID_CALLBACK_PATH}?code=${code}&state=${state}#Intent;scheme=https;package=${ANDROID_PACKAGE};end`;
}

/** Leaves the page for the desktop app's loopback address (the app shows nothing; its tiny page says "close this tab"). */
export function goToDesktopApp(address: string): void {
  window.location.assign(address);
}
