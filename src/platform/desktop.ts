import { isDesktop } from "@/platform/platform";

/** Ids sent by the native menu (src-tauri/src/menu.rs). Keep both lists in sync. */
export const MENU_IDS = [
  "nav:translate",
  "nav:conversation",
  "nav:voice",
  "nav:history",
  "nav:saved",
  "nav:settings",
  "action:new-translation",
  "action:swap-languages",
  "action:copy-translation",
] as const;
export type MenuId = (typeof MENU_IDS)[number];

function isMenuId(value: unknown): value is MenuId {
  return typeof value === "string" && (MENU_IDS as readonly string[]).includes(value);
}

/** Subscribes to native menu clicks. Returns an unsubscribe function; a no-op on the web. */
export function onMenuAction(handler: (id: MenuId) => void): () => void {
  if (!isDesktop()) return () => {};
  let unlisten: (() => void) | null = null;
  let cancelled = false;
  void import("@tauri-apps/api/event")
    .then(({ listen }) =>
      listen<string>("menu", (event) => {
        if (isMenuId(event.payload)) handler(event.payload);
      }),
    )
    .then((stop) => {
      if (cancelled) stop();
      else unlisten = stop;
    })
    .catch((error: unknown) => console.error("Native menu events are unavailable", error));
  return () => {
    cancelled = true;
    unlisten?.();
  };
}

/** Matches the native title bar to the app theme (Windows dark title bar, macOS appearance). */
export async function setNativeTheme(theme: "light" | "dark" | null): Promise<void> {
  if (!isDesktop()) return;
  try {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    await getCurrentWindow().setTheme(theme);
  } catch (error) {
    console.error("Could not set the native window theme", error);
  }
}
