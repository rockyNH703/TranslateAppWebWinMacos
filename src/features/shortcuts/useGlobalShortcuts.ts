import { useEffect, useRef } from "react";
import { useLocation } from "wouter";
import { PATH_FOR_ACTION } from "@/app/navigation";
import { findShortcut, type ShortcutAction } from "@/features/shortcuts/shortcuts";
import { useSettingsStore } from "@/features/settings/settingsStore";
import { onMenuAction, type MenuId } from "@/platform/desktop";
import { os, runtime } from "@/platform/platform";

/** Commands handled by the page that owns the relevant state (the translate screen). */
export type PageCommand = "translate-now" | "swap-languages" | "copy-translation" | "clear-text" | "focus-text";

export const COMMAND_EVENT = "verba:command";

export function dispatchCommand(command: PageCommand): void {
  window.dispatchEvent(new CustomEvent<PageCommand>(COMMAND_EVENT, { detail: command }));
}

/** Runs `handler` for page commands while the calling component is mounted. */
export function useCommand(handler: (command: PageCommand) => void): void {
  const ref = useRef(handler);
  useEffect(() => {
    ref.current = handler;
  });
  useEffect(() => {
    const listener = (event: Event) => ref.current((event as CustomEvent<PageCommand>).detail);
    window.addEventListener(COMMAND_EVENT, listener);
    return () => window.removeEventListener(COMMAND_EVENT, listener);
  }, []);
}

const MENU_TO_ACTION: Record<MenuId, ShortcutAction | "new-translation" | null> = {
  "nav:translate": "go-translate",
  "nav:conversation": "go-conversation",
  "nav:voice": "go-voice",
  // shortcut: History and Saved are gone, but the native menu (src-tauri/src/menu.rs) still lists them until the
  // desktop build is updated; their clicks do nothing.
  "nav:history": null,
  "nav:saved": null,
  "nav:settings": "go-settings",
  "action:new-translation": "new-translation",
  "action:swap-languages": "swap-languages",
  "action:copy-translation": "copy-translation",
};

/** Keyboard shortcuts and native menu items, wired once at the app shell. */
export function useGlobalShortcuts(): void {
  const [location, navigate] = useLocation();
  const swapLanguages = useSettingsStore((s) => s.swapLanguages);
  const run = useRef<(action: ShortcutAction | "new-translation") => void>(() => {});

  useEffect(() => {
    run.current = (action) => {
      const path = PATH_FOR_ACTION[action as ShortcutAction];
      if (path) {
        navigate(path);
        return;
      }
      if (action === "new-translation") {
        navigate("/");
        // Let the translate page mount before it receives the commands.
        setTimeout(() => {
          dispatchCommand("clear-text");
          dispatchCommand("focus-text");
        }, 0);
        return;
      }
      if (action === "swap-languages" && location !== "/") {
        swapLanguages();
        return;
      }
      dispatchCommand(action as PageCommand);
    };
  });

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      const action = findShortcut(event, os, runtime);
      if (!action) return;
      event.preventDefault();
      run.current(action);
    };
    window.addEventListener("keydown", onKeyDown);
    const stopMenu = onMenuAction((id) => {
      const action = MENU_TO_ACTION[id];
      if (action) run.current(action);
    });
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      stopMenu();
    };
  }, []);
}
