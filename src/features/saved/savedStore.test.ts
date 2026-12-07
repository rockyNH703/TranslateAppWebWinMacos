import { describe, expect, it } from "vitest";
import { phraseKey, sanitizePhrases, useSavedStore } from "@/features/saved/savedStore";

const phrase = { sourceText: "Hello", translatedText: "Olá", source: "en", target: "pt" };

describe("saved phrases", () => {
  it("toggles a phrase on and off", () => {
    expect(useSavedStore.getState().toggle(phrase)).toBe(true);
    expect(useSavedStore.getState().phrases).toHaveLength(1);
    expect(useSavedStore.getState().toggle({ ...phrase, sourceText: " Hello " })).toBe(false);
    expect(useSavedStore.getState().phrases).toHaveLength(0);
  });

  it("treats the same text in another pair as a different phrase", () => {
    expect(phraseKey(phrase)).not.toBe(phraseKey({ ...phrase, target: "es" }));
  });

  it("removes by id and clears", () => {
    useSavedStore.getState().toggle(phrase);
    useSavedStore.getState().toggle({ ...phrase, target: "es", translatedText: "Hola" });
    const [first] = useSavedStore.getState().phrases;
    useSavedStore.getState().remove(first.id);
    expect(useSavedStore.getState().phrases).toHaveLength(1);
    useSavedStore.getState().clear();
    expect(useSavedStore.getState().phrases).toEqual([]);
  });

  it("drops malformed persisted phrases", () => {
    const valid = { id: "a", ...phrase, createdAt: 1 };
    expect(sanitizePhrases({ phrases: [valid, { id: "b" }, 42] })).toEqual([valid]);
  });
});
