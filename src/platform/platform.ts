export type OsFamily = "windows" | "macos" | "linux" | "other";
export type Runtime = "desktop" | "web";

/** True inside the Tauri desktop shell; false in a normal browser. */
export function isDesktop(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function detectOs(userAgent: string = typeof navigator === "undefined" ? "" : navigator.userAgent): OsFamily {
  if (/Windows/i.test(userAgent)) return "windows";
  if (/Mac OS X|Macintosh/i.test(userAgent)) return "macos";
  if (/Linux|X11/i.test(userAgent)) return "linux";
  return "other";
}

export const runtime: Runtime = isDesktop() ? "desktop" : "web";
export const os: OsFamily = detectOs();

/** The primary modifier: Cmd on macOS, Ctrl elsewhere. */
export function modifierLabel(family: OsFamily = os): string {
  return family === "macos" ? "⌘" : "Ctrl";
}
