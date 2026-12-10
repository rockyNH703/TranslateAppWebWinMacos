import { SIGN_IN_PATH } from "@/features/auth/routes";
import type { DesktopHandoffRequest } from "@/services/auth/types";

/** The web page the desktop app opens in the system browser to borrow this browser's sign-in. */
export const DESKTOP_SIGN_IN_PATH = "/desktop-sign-in";

// The auth service's rules: challenge = base64url(SHA-256), state 16–128 URL-safe characters, an unprivileged port.
const CHALLENGE = /^[A-Za-z0-9_-]{43}$/;
const STATE = /^[A-Za-z0-9_-]{16,128}$/;
const PORT = /^[1-9]\d{3,4}$/;
const MIN_PORT = 1024;
const MAX_PORT = 65535;

/** The link's port, challenge and state, or null when any of them breaks the rules. */
export function desktopHandoffFrom(search: string): DesktopHandoffRequest | null {
  const params = new URLSearchParams(search);
  const port = params.get("port") ?? "";
  const challenge = params.get("challenge") ?? "";
  const state = params.get("state") ?? "";
  if (!PORT.test(port) || !CHALLENGE.test(challenge) || !STATE.test(state)) return null;
  const number = Number(port);
  return number >= MIN_PORT && number <= MAX_PORT ? { port: number, challenge, state } : null;
}

/** This page with only its three checked parameters, e.g. as the screen to return to after signing in. */
export function desktopSignInPath({ port, challenge, state }: DesktopHandoffRequest): string {
  return `${DESKTOP_SIGN_IN_PATH}?${new URLSearchParams({ port: String(port), challenge, state })}`;
}

export function signInForDesktopPath(request: DesktopHandoffRequest): string {
  return `${SIGN_IN_PATH}?${new URLSearchParams({ next: desktopSignInPath(request) })}`;
}

/** True when sign-in will return to the desktop sign-in page. */
export function isDesktopSignInNext(next: string): boolean {
  return next === DESKTOP_SIGN_IN_PATH || next.startsWith(`${DESKTOP_SIGN_IN_PATH}?`);
}

/** Only the desktop app's own loopback callback, never another address the server might answer with. */
export function isDesktopCallback(address: string, port: number): boolean {
  return address.startsWith(`http://127.0.0.1:${port}/callback?`);
}

/** Leaves the page for the desktop app's loopback address (the app shows nothing; its tiny page says "close this tab"). */
export function goToDesktopApp(address: string): void {
  window.location.assign(address);
}
