import { describe, expect, it } from "vitest";
import { getLanguage, isRtl, LANGUAGES, languageName, languageTag, searchLanguages } from "@/features/languages/languages";

describe("languages", () => {
  it("has unique codes and complete names", () => {
    const codes = LANGUAGES.map((l) => l.code);
    expect(new Set(codes).size).toBe(codes.length);
    expect(LANGUAGES.every((l) => l.name && l.nativeName)).toBe(true);
    expect(LANGUAGES.length).toBeGreaterThan(100);
  });

  it("finds languages by English name, native name, code and without accents", () => {
    expect(searchLanguages("port")[0]?.code).toBe("pt");
    expect(searchLanguages("francais").map((l) => l.code)).toContain("fr");
    expect(searchLanguages("日本").map((l) => l.code)).toEqual(["ja"]);
    expect(searchLanguages("de")[0]?.code).toBe("de");
    expect(searchLanguages("zzzz")).toEqual([]);
  });

  it("returns every language for an empty query", () => {
    expect(searchLanguages("  ")).toHaveLength(LANGUAGES.length);
  });

  it("formats tags and names, including detect", () => {
    expect(languageTag("zh-Hans")).toBe("ZH");
    expect(languageTag("auto")).toBe("AUTO");
    expect(languageName("auto")).toBe("Detect language");
    expect(languageName("pt")).toBe("Portuguese");
    expect(getLanguage("xx")).toBeUndefined();
  });

  it("knows right-to-left scripts", () => {
    expect(isRtl("ar")).toBe(true);
    expect(isRtl("he")).toBe(true);
    expect(isRtl("en")).toBe(false);
  });
});
