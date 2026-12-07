import { create } from "zustand";
import { createId } from "@/lib/id";

export type Speaker = "me" | "them";

export interface Turn {
  id: string;
  speaker: Speaker;
  text: string;
  from: string;
  to: string;
  status: "pending" | "done" | "error";
  translation: string | null;
  error: string | null;
  createdAt: number;
}

interface ConversationState {
  languages: Record<Speaker, string>;
  turns: Turn[];
  setLanguage: (speaker: Speaker, code: string) => void;
  swapLanguages: () => void;
  addTurn: (speaker: Speaker, text: string) => Turn;
  resolveTurn: (id: string, translation: string) => void;
  failTurn: (id: string, error: string) => void;
  retryTurn: (id: string) => Turn | null;
  clear: () => void;
}

/** A face-to-face session. Kept in memory: each finished turn is also written to history when history is on. */
export const useConversationStore = create<ConversationState>()((set, get) => ({
  languages: { me: "en", them: "es" },
  turns: [],
  setLanguage: (speaker, code) =>
    set((s) => {
      const other: Speaker = speaker === "me" ? "them" : "me";
      const languages = { ...s.languages, [speaker]: code };
      if (code === s.languages[other]) languages[other] = s.languages[speaker];
      return { languages };
    }),
  swapLanguages: () => set((s) => ({ languages: { me: s.languages.them, them: s.languages.me } })),
  addTurn: (speaker, text) => {
    const { languages } = get();
    const turn: Turn = {
      id: createId(),
      speaker,
      text: text.trim(),
      from: languages[speaker],
      to: languages[speaker === "me" ? "them" : "me"],
      status: "pending",
      translation: null,
      error: null,
      createdAt: Date.now(),
    };
    set((s) => ({ turns: [...s.turns, turn] }));
    return turn;
  },
  resolveTurn: (id, translation) =>
    set((s) => ({ turns: s.turns.map((t) => (t.id === id ? { ...t, status: "done", translation, error: null } : t)) })),
  failTurn: (id, error) =>
    set((s) => ({ turns: s.turns.map((t) => (t.id === id ? { ...t, status: "error", error } : t)) })),
  retryTurn: (id) => {
    const turn = get().turns.find((t) => t.id === id);
    if (!turn) return null;
    const pending: Turn = { ...turn, status: "pending", error: null };
    set((s) => ({ turns: s.turns.map((t) => (t.id === id ? pending : t)) }));
    return pending;
  },
  clear: () => set({ turns: [] }),
}));
