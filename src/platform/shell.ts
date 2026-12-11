import { isRecord } from "@/lib/persist";
import { capacitorBridge, isDesktop } from "@/platform/platform";

/**
 * The oldest desktop shell (src-tauri, its `shell_info` version) that has every native call this web build uses. The
 * shell loads the hosted web app, so the UI updates with every web deploy but the shell only with a new installer:
 * raise this when the web starts to depend on something a newer shell adds.
 */
export const MIN_DESKTOP_SHELL_VERSION = "0.2.0";
/** The same for the Android shell (mobile-shell/, VerbaShell.info version). Android shells update through app distribution. */
export const MIN_ANDROID_SHELL_VERSION = "0.1.0";
/** The same for the iOS shell (mobile-shell/ios, VerbaShell.info version), updated through the App Store / TestFlight. */
export const MIN_IOS_SHELL_VERSION = "0.1.0";

const MIN_MOBILE_SHELL_VERSION: Record<string, string> = { android: MIN_ANDROID_SHELL_VERSION, ios: MIN_IOS_SHELL_VERSION };

export type ShellStatus = "web" | "current" | "outdated";

/** Compares dotted numeric versions ("0.10.0" > "0.2.0"); anything unreadable counts as older. */
export function compareVersions(a: string, b: string): number {
  // A "-label" after the numbers (the Android debug build's "0.1.0-debug") names the build, not an older version.
  const parse = (value: string) => {
    const numbers = value.replace(/-[0-9A-Za-z.-]+$/, "");
    return /^\d+(\.\d+)*$/.test(numbers) ? numbers.split(".").map(Number) : null;
  };
  const left = parse(a);
  const right = parse(b);
  if (!left || !right) return left ? 1 : -1;
  for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
    const difference = (left[i] ?? 0) - (right[i] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

/** "web" in a browser; in the desktop, Android or iOS app, whether its shell is new enough (no version answer: too old). */
export async function shellStatus(): Promise<ShellStatus> {
  const mobile = capacitorBridge();
  const minimum = mobile && Object.hasOwn(MIN_MOBILE_SHELL_VERSION, mobile.getPlatform()) ? MIN_MOBILE_SHELL_VERSION[mobile.getPlatform()] : null;
  if (mobile && minimum) {
    const info: unknown = await mobile.nativePromise("VerbaShell", "info", {}).catch(() => null);
    return isRecord(info) && typeof info.version === "string" && compareVersions(info.version, minimum) >= 0 ? "current" : "outdated";
  }
  if (!isDesktop()) return "web";
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const info: unknown = await invoke("shell_info");
    if (isRecord(info) && typeof info.version === "string" && compareVersions(info.version, MIN_DESKTOP_SHELL_VERSION) >= 0) return "current";
  } catch {
    // no such command (or not allowed): a shell from before shell_info
  }
  return "outdated";
}

/** Sent by the shell (src-tauri/src/updater.rs) when a newer shell is downloaded and verified. */
export const SHELL_UPDATE_EVENT = "shell-update";

/**
 * The version of a downloaded, verified shell update that installs when the app closes; null when there is none, in
 * a browser, or in a shell without updates (before 0.3.0).
 */
export async function readyShellUpdate(): Promise<string | null> {
  if (!isDesktop()) return null;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const status: unknown = await invoke("shell_update_status");
    return isRecord(status) && typeof status.ready === "string" ? status.ready : null;
  } catch {
    return null; // no such command: a shell from before updates
  }
}

/** Calls `onReady` with the version whenever the shell finishes downloading an update; returns the unsubscribe. */
export async function onShellUpdateReady(onReady: (version: string) => void): Promise<() => void> {
  if (!isDesktop()) return () => undefined;
  const { listen } = await import("@tauri-apps/api/event");
  return listen<unknown>(SHELL_UPDATE_EVENT, ({ payload }) => {
    if (isRecord(payload) && typeof payload.ready === "string") onReady(payload.ready);
  });
}

/** True when this shell can update itself (0.3.0 and later). */
export async function canUpdateShell(): Promise<boolean> {
  if (!isDesktop()) return false;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("shell_update_status");
    return true;
  } catch {
    return false;
  }
}

/**
 * Installs the newest shell now; on Windows the app closes and reopens on the new version, so this only returns when
 * there was nothing newer (false). Rejects when the update couldn't be fetched, verified or started.
 */
export async function installShellUpdate(): Promise<boolean> {
  const { invoke } = await import("@tauri-apps/api/core");
  return (await invoke<boolean>("shell_update_install")) === true;
}
