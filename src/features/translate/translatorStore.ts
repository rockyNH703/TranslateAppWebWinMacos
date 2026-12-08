import { create } from "zustand";
import { useSettingsStore } from "@/features/settings/settingsStore";
import { MAX_INPUT_CHARS } from "@/services/translation/types";

/**
 * Pause before typing triggers a translation. Short enough to feel live, long enough that a fast typist (about one
 * key per 150-200 ms) does not send a request per keystroke; superseded requests are cancelled. A finished word or
 * sentence (space, punctuation, new line) translates sooner.
 */
export const TYPING_DEBOUNCE_MS = 250;
export const WORD_END_DEBOUNCE_MS = 150;
const WORD_END = /[\s.,!?;:。、！？]$/u;

/**
 * Session-only state of the translate screen. The text survives navigation between pages but is not written to
 * disk (history is the user-controlled record).
 *
 * `input` is what the user typed; `requestText` is what gets translated. Typing updates `requestText` after a short
 * pause (when "translate while typing" is on); Ctrl/Cmd+Enter, retry and swap update it immediately.
 */
interface TranslatorState {
  input: string;
  requestText: string;
  setInput: (text: string) => void;
  /** Replaces the text and translates it immediately (used by swap and "open from history"). */
  replaceInput: (text: string) => void;
  clearInput: () => void;
  submitNow: () => void;
}

let typingTimer: ReturnType<typeof setTimeout> | undefined;

export const useTranslatorStore = create<TranslatorState>()((set, get) => ({
  input: "",
  requestText: "",
  setInput: (text) => {
    const input = text.slice(0, MAX_INPUT_CHARS);
    set({ input });
    clearTimeout(typingTimer);
    if (!input.trim()) {
      set({ requestText: "" });
      return;
    }
    if (useSettingsStore.getState().autoTranslate) {
      const delay = WORD_END.test(input) ? WORD_END_DEBOUNCE_MS : TYPING_DEBOUNCE_MS;
      typingTimer = setTimeout(() => set({ requestText: get().input.trim() }), delay);
    }
  },
  replaceInput: (text) => {
    clearTimeout(typingTimer);
    const input = text.slice(0, MAX_INPUT_CHARS);
    set({ input, requestText: input.trim() });
  },
  clearInput: () => {
    clearTimeout(typingTimer);
    set({ input: "", requestText: "" });
  },
  submitNow: () => {
    clearTimeout(typingTimer);
    set({ requestText: get().input.trim() });
  },
}));
