export type OsFamily = "windows" | "macos" | "linux" | "android" | "other";
export type Runtime = "desktop" | "web";

/** True inside the Tauri desktop shell; false in a normal browser. */
export function isDesktop(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

/** The bridge the Android shell (mobile-shell/, Capacitor) injects into the hosted page, and only into this origin. */
export interface CapacitorBridge {
  getPlatform(): string;
  nativePromise(plugin: string, method: string, options?: Record<string, unknown>): Promise<unknown>;
}

export function capacitorBridge(): CapacitorBridge | null {
  const bridge = typeof window === "undefined" ? undefined : (window as { Capacitor?: Partial<CapacitorBridge> }).Capacitor;
  return typeof bridge?.getPlatform === "function" && typeof bridge.nativePromise === "function" ? (bridge as CapacitorBridge) : null;
}

/** True inside the Android shell; false in a browser (also Chrome on Android) and in the desktop app. */
export function isAndroidApp(): boolean {
  return capacitorBridge()?.getPlatform() === "android";
}

export function detectOs(userAgent: string = typeof navigator === "undefined" ? "" : navigator.userAgent): OsFamily {
  if (/Windows/i.test(userAgent)) return "windows";
  if (/Mac OS X|Macintosh/i.test(userAgent)) return "macos";
  if (/Android/i.test(userAgent)) return "android";
  if (/Linux|X11/i.test(userAgent)) return "linux";
  return "other";
}

export const runtime: Runtime = isDesktop() ? "desktop" : "web";
export const os: OsFamily = detectOs();
/** The native app as people know it on this device (the web page that hands it a sign-in runs on the same one). */
export const DESKTOP_APP_NAME = os === "macos" ? "Verba for Mac" : os === "android" ? "Verba for Android" : "Verba for Windows";

/** The primary modifier: Cmd on macOS, Ctrl elsewhere. */
export function modifierLabel(family: OsFamily = os): string {
  return family === "macos" ? "⌘" : "Ctrl";
}
