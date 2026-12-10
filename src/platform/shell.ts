import { isRecord } from "@/lib/persist";
import { isDesktop } from "@/platform/platform";

/**
 * The oldest desktop shell (src-tauri, its `shell_info` version) that has every native call this web build uses. The
 * shell loads the hosted web app, so the UI updates with every web deploy but the shell only with a new installer:
 * raise this when the web starts to depend on something a newer shell adds.
 */
export const MIN_DESKTOP_SHELL_VERSION = "0.2.0";

export type ShellStatus = "web" | "current" | "outdated";

/** Compares dotted numeric versions ("0.10.0" > "0.2.0"); anything unreadable counts as older. */
export function compareVersions(a: string, b: string): number {
  const parse = (value: string) => (/^\d+(\.\d+)*$/.test(value) ? value.split(".").map(Number) : null);
  const left = parse(a);
  const right = parse(b);
  if (!left || !right) return left ? 1 : -1;
  for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
    const difference = (left[i] ?? 0) - (right[i] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

/** "web" in a browser; in the desktop app, whether its shell is new enough (a missing `shell_info` means too old). */
export async function shellStatus(): Promise<ShellStatus> {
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
