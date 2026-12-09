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

let warnedQuota = false;

function resolveStorage(): StateStorage {
  try {
    const probe = "__verba_probe__";
    const storage = window.localStorage;
    storage.setItem(probe, probe);
    storage.removeItem(probe);
    return {
      getItem: (key) => storage.getItem(key),
      // A full or blocked storage must not throw out of a store update: the in-memory state stays correct.
      setItem: (key, value) => {
        try {
          storage.setItem(key, value);
        } catch (error) {
          if (!warnedQuota) console.warn("Verba could not save to this browser's storage", error);
          warnedQuota = true;
        }
      },
      removeItem: (key) => storage.removeItem(key),
    };
  } catch {
    return memoryStorage();
  }
}

/**
 * Local persistence for preferences only (theme, languages, speech rate). Translation content is never written to the
 * device. localStorage works in browsers and in the Tauri webviews (WebView2 and WKWebView keep it in the app's data
 * folder), so web and desktop share one code path.
 */
export const appStorage = createJSONStorage(resolveStorage);

export const STORAGE_KEYS = {
  settings: "verba.settings",
} as const;

/** Written by versions before accounts: history and saved phrases (content), the anonymous id and session token. */
const LEGACY_LOCAL_KEYS = ["verba.history", "verba.saved", "verba.clientId"] as const;
const LEGACY_SESSION_KEYS = ["verba.session"] as const;

/** Removes what older versions stored on the device. Runs at every start; after the first it finds nothing. */
export function wipeLegacyContent(): void {
  for (const [storage, keys] of [
    [() => window.localStorage, LEGACY_LOCAL_KEYS],
    [() => window.sessionStorage, LEGACY_SESSION_KEYS],
  ] as const) {
    try {
      const target = storage();
      keys.forEach((key) => target.removeItem(key));
    } catch {
      // storage blocked: nothing could have been stored there either
    }
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}
