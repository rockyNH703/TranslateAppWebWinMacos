import { create } from "zustand";
import { persist } from "zustand/middleware";
import { createId } from "@/lib/id";
import { appStorage, isNonEmptyString, isRecord, STORAGE_KEYS } from "@/lib/persist";

export interface SavedPhrase {
  id: string;
  sourceText: string;
  translatedText: string;
  source: string;
  target: string;
  /** Epoch milliseconds. */
  createdAt: number;
}

export type PhraseInput = Omit<SavedPhrase, "id" | "createdAt">;

interface SavedState {
  phrases: SavedPhrase[];
  /** Saves the phrase, or removes it when it is already saved. Returns true when it is now saved. */
  toggle: (phrase: PhraseInput, now?: number) => boolean;
  remove: (id: string) => void;
  clear: () => void;
}

export const MAX_SAVED = 500;

/** Identity of a phrase: same text, same translation, same pair. */
export function phraseKey(p: Pick<SavedPhrase, "sourceText" | "translatedText" | "source" | "target">): string {
  return [p.source, p.target, p.sourceText.trim(), p.translatedText.trim()].join("␟");
}

export function sanitizePhrases(raw: unknown): SavedPhrase[] {
  const list = isRecord(raw) && Array.isArray(raw.phrases) ? raw.phrases : [];
  return list
    .filter(
      (p): p is SavedPhrase =>
        isRecord(p) &&
        isNonEmptyString(p.id) &&
        isNonEmptyString(p.sourceText) &&
        isNonEmptyString(p.translatedText) &&
        isNonEmptyString(p.source) &&
        isNonEmptyString(p.target) &&
        typeof p.createdAt === "number" &&
        Number.isFinite(p.createdAt),
    )
    .slice(0, MAX_SAVED);
}

export const useSavedStore = create<SavedState>()(
  persist(
    (set, get) => ({
      phrases: [],
      toggle: (phrase, now = Date.now()) => {
        const key = phraseKey(phrase);
        const existing = get().phrases.find((p) => phraseKey(p) === key);
        if (existing) {
          set((s) => ({ phrases: s.phrases.filter((p) => p.id !== existing.id) }));
          return false;
        }
        const next: SavedPhrase = {
          ...phrase,
          sourceText: phrase.sourceText.trim(),
          translatedText: phrase.translatedText.trim(),
          id: createId(),
          createdAt: now,
        };
        set((s) => ({ phrases: [next, ...s.phrases].slice(0, MAX_SAVED) }));
        return true;
      },
      remove: (id) => set((s) => ({ phrases: s.phrases.filter((p) => p.id !== id) })),
      clear: () => set({ phrases: [] }),
    }),
    {
      name: STORAGE_KEYS.saved,
      version: 1,
      storage: appStorage,
      partialize: (s) => ({ phrases: s.phrases }),
      migrate: (persisted) => ({ phrases: sanitizePhrases(persisted) }),
      merge: (persisted, current) => ({ ...current, phrases: sanitizePhrases(persisted) }),
    },
  ),
);

/** Selector-friendly check used by star buttons. */
export function useIsSaved(phrase: PhraseInput | null): boolean {
  const key = phrase ? phraseKey(phrase) : null;
  return useSavedStore((s) => (key ? s.phrases.some((p) => phraseKey(p) === key) : false));
}
