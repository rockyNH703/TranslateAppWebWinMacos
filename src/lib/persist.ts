import { createJSONStorage, type StateStorage } from "zustand/middleware";

/** In-memory fallback when localStorage is unavailable (private mode, storage disabled, tests). */
function memoryStorage(): StateStorage {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  };
}

function resolveStorage(): StateStorage {
  try {
    const probe = "__verba_probe__";
    window.localStorage.setItem(probe, probe);
    window.localStorage.removeItem(probe);
    return window.localStorage;
  } catch {
    return memoryStorage();
  }
}

/**
 * Local persistence for every store. localStorage works in browsers and in the Tauri webviews (WebView2 and
 * WKWebView keep it in the app's data folder), so web and desktop share one code path.
 */
export const appStorage = createJSONStorage(resolveStorage);

export const STORAGE_KEYS = {
  settings: "verba.settings",
  history: "verba.history",
  saved: "verba.saved",
} as const;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}
