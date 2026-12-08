import { afterEach, describe, expect, it, vi } from "vitest";
import { TYPING_DEBOUNCE_MS, useTranslatorStore, WORD_END_DEBOUNCE_MS } from "@/features/translate/translatorStore";

afterEach(() => {
  useTranslatorStore.getState().clearInput();
  vi.useRealTimers();
});

describe("translator typing debounce", () => {
  it("translates after a short pause, and sooner when a word is finished", () => {
    vi.useFakeTimers();
    const store = useTranslatorStore.getState();
    store.setInput("Hel");
    vi.advanceTimersByTime(TYPING_DEBOUNCE_MS - 1);
    expect(useTranslatorStore.getState().requestText).toBe("");
    vi.advanceTimersByTime(1);
    expect(useTranslatorStore.getState().requestText).toBe("Hel");

    store.setInput("Hello there ");
    vi.advanceTimersByTime(WORD_END_DEBOUNCE_MS);
    expect(useTranslatorStore.getState().requestText).toBe("Hello there");
  });
});
