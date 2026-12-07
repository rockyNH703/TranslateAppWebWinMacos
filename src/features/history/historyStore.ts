import { create } from "zustand";
import { persist } from "zustand/middleware";
import { createId } from "@/lib/id";
import { appStorage, isNonEmptyString, isRecord, STORAGE_KEYS } from "@/lib/persist";

export type HistoryKind = "text" | "voice" | "conversation";

export interface HistoryEntry {
  id: string;
  kind: HistoryKind;
  sourceText: string;
  translatedText: string;
  source: string;
  target: string;
  /** Epoch milliseconds. */
  createdAt: number;
}

export type NewHistoryEntry = Omit<HistoryEntry, "id" | "createdAt">;

interface HistoryState {
  entries: HistoryEntry[];
  add: (entry: NewHistoryEntry, now?: number) => void;
  remove: (id: string) => void;
  clear: () => void;
}

export const MAX_HISTORY = 300;
/** Typing that continues a phrase within this window updates the last entry instead of adding a new one. */
export const CONTINUATION_WINDOW_MS = 60_000;

function samePair(a: Pick<HistoryEntry, "source" | "target" | "kind">, b: Pick<HistoryEntry, "source" | "target" | "kind">) {
  return a.kind === b.kind && a.source === b.source && a.target === b.target;
}

export function addEntry(entries: readonly HistoryEntry[], entry: NewHistoryEntry, now: number): HistoryEntry[] {
  const sourceText = entry.sourceText.trim();
  const translatedText = entry.translatedText.trim();
  if (!sourceText || !translatedText) return [...entries];
  const last = entries[0];
  const isContinuation =
    last !== undefined &&
    samePair(last, entry) &&
    now - last.createdAt < CONTINUATION_WINDOW_MS &&
    (sourceText.startsWith(last.sourceText) || last.sourceText.startsWith(sourceText));
  const duplicate = entries.find((e) => samePair(e, entry) && e.sourceText === sourceText);
  const rest = entries.filter((e) => e !== duplicate && !(isContinuation && e === last));
  const next: HistoryEntry = { ...entry, sourceText, translatedText, id: duplicate?.id ?? createId(), createdAt: now };
  return [next, ...rest].slice(0, MAX_HISTORY);
}

const KINDS: readonly HistoryKind[] = ["text", "voice", "conversation"];

export function sanitizeEntries(raw: unknown): HistoryEntry[] {
  const list = isRecord(raw) && Array.isArray(raw.entries) ? raw.entries : [];
  return list
    .filter(
      (e): e is HistoryEntry =>
        isRecord(e) &&
        isNonEmptyString(e.id) &&
        KINDS.includes(e.kind as HistoryKind) &&
        isNonEmptyString(e.sourceText) &&
        typeof e.translatedText === "string" &&
        isNonEmptyString(e.source) &&
        isNonEmptyString(e.target) &&
        typeof e.createdAt === "number" &&
        Number.isFinite(e.createdAt),
    )
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, MAX_HISTORY);
}

export const useHistoryStore = create<HistoryState>()(
  persist(
    (set) => ({
      entries: [],
      add: (entry, now = Date.now()) => set((s) => ({ entries: addEntry(s.entries, entry, now) })),
      remove: (id) => set((s) => ({ entries: s.entries.filter((e) => e.id !== id) })),
      clear: () => set({ entries: [] }),
    }),
    {
      name: STORAGE_KEYS.history,
      version: 1,
      storage: appStorage,
      partialize: (s) => ({ entries: s.entries }),
      migrate: (persisted) => ({ entries: sanitizeEntries(persisted) }),
      merge: (persisted, current) => ({ ...current, entries: sanitizeEntries(persisted) }),
    },
  ),
);
