import { describe, expect, it } from "vitest";
import {
  DEFAULT_SETTINGS,
  MAX_RECENT_LANGUAGES,
  sanitizeSettings,
  useSettingsStore,
  withRecent,
} from "@/features/settings/settingsStore";

describe("settings store", () => {
  it("keeps valid persisted values and replaces invalid ones with defaults", () => {
    const result = sanitizeSettings({
      theme: "neon",
      sourceLanguage: "pt",
      targetLanguage: "klingon",
      autoTranslate: "yes",
      saveHistory: false, // a setting from before accounts: dropped
      speechRate: 9,
      recentLanguages: ["ja", "nope", 3],
    });
    expect(result).toEqual({
      ...DEFAULT_SETTINGS,
      sourceLanguage: "pt",
      recentLanguages: ["ja"],
    });
    expect(result).not.toHaveProperty("saveHistory");
    expect(sanitizeSettings(null)).toEqual(DEFAULT_SETTINGS);
  });

  it("tracks recent languages newest first, without duplicates or auto, capped", () => {
    expect(withRecent(["fr", "de"], "de")).toEqual(["de", "fr"]);
    expect(withRecent(["fr"], "auto")).toEqual(["fr"]);
    const many = withRecent(["a", "b", "c", "d", "e", "f"], "g");
    expect(many).toHaveLength(MAX_RECENT_LANGUAGES);
    expect(many[0]).toBe("g");
  });

  it("swaps a detected source with the target", () => {
    useSettingsStore.setState({ sourceLanguage: "auto", targetLanguage: "es" });
    useSettingsStore.getState().swapLanguages("pt");
    expect(useSettingsStore.getState()).toMatchObject({ sourceLanguage: "es", targetLanguage: "pt" });
  });

  it("choosing the target language as the source swaps them instead of making EN -> EN", () => {
    useSettingsStore.setState({ sourceLanguage: "en", targetLanguage: "pt" });
    useSettingsStore.getState().setSourceLanguage("pt");
    expect(useSettingsStore.getState()).toMatchObject({ sourceLanguage: "pt", targetLanguage: "en" });
    useSettingsStore.getState().setTargetLanguage("pt");
    expect(useSettingsStore.getState()).toMatchObject({ sourceLanguage: "en", targetLanguage: "pt" });
  });
});
