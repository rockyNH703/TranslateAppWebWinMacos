import { describe, expect, it } from "vitest";
import { addEntry, CONTINUATION_WINDOW_MS, type HistoryEntry, MAX_HISTORY, sanitizeEntries } from "@/features/history/historyStore";

const base = { kind: "text" as const, source: "en", target: "pt" };

describe("history entries", () => {
  it("adds newest first and ignores empty text", () => {
    let list = addEntry([], { ...base, sourceText: "Hello", translatedText: "Olá" }, 1000);
    list = addEntry(list, { ...base, sourceText: "  ", translatedText: "x" }, 2000);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ sourceText: "Hello", createdAt: 1000 });
  });

  it("replaces the last entry while the user keeps typing the same phrase", () => {
    let list = addEntry([], { ...base, sourceText: "Where is", translatedText: "Onde" }, 1000);
    list = addEntry(list, { ...base, sourceText: "Where is the pharmacy", translatedText: "Onde fica a farmácia" }, 3000);
    expect(list).toHaveLength(1);
    expect(list[0].sourceText).toBe("Where is the pharmacy");
  });

  it("keeps separate entries once the continuation window has passed", () => {
    let list = addEntry([], { ...base, sourceText: "Where is", translatedText: "Onde" }, 0);
    list = addEntry(list, { ...base, sourceText: "Where is it", translatedText: "Onde está" }, CONTINUATION_WINDOW_MS + 1);
    expect(list).toHaveLength(2);
  });

  it("moves a repeated phrase to the top instead of duplicating it", () => {
    let list = addEntry([], { ...base, sourceText: "Hello", translatedText: "Olá" }, 0);
    list = addEntry(list, { ...base, sourceText: "Thanks", translatedText: "Obrigado" }, CONTINUATION_WINDOW_MS * 2);
    list = addEntry(list, { ...base, sourceText: "Hello", translatedText: "Olá" }, CONTINUATION_WINDOW_MS * 4);
    expect(list.map((e) => e.sourceText)).toEqual(["Hello", "Thanks"]);
  });

  it("caps the list", () => {
    let list: HistoryEntry[] = [];
    for (let i = 0; i < MAX_HISTORY + 5; i++) {
      list = addEntry(list, { ...base, sourceText: `phrase ${i}`, translatedText: `t ${i}` }, i * CONTINUATION_WINDOW_MS * 2);
    }
    expect(list).toHaveLength(MAX_HISTORY);
  });

  it("drops malformed persisted entries", () => {
    const valid = { id: "1", ...base, sourceText: "Hi", translatedText: "Oi", createdAt: 5 };
    expect(sanitizeEntries({ entries: [valid, { id: 2 }, null, { ...valid, id: "3", kind: "fax" }] })).toEqual([valid]);
    expect(sanitizeEntries("garbage")).toEqual([]);
  });
});
