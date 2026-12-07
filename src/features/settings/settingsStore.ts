import { create } from "zustand";
import { persist } from "zustand/middleware";
import { isKnownLanguage } from "@/features/languages/languages";
import { appStorage, isRecord, STORAGE_KEYS } from "@/lib/persist";
import { AUTO_DETECT, type SourceLanguage } from "@/services/translation/types";

export type ThemePreference = "system" | "light" | "dark";

export interface SettingsData {
  theme: ThemePreference;
  sourceLanguage: SourceLanguage;
  targetLanguage: string;
  autoTranslate: boolean;
  saveHistory: boolean;
  speechRate: number;
  recentLanguages: string[];
}

interface SettingsActions {
  setTheme: (theme: ThemePreference) => void;
  setSourceLanguage: (code: SourceLanguage) => void;
  setTargetLanguage: (code: string) => void;
  /** Swaps the pair. With "Detect language" as source, the detected language (or English) takes its place. */
  swapLanguages: (detectedSource?: string) => void;
  setAutoTranslate: (value: boolean) => void;
  setSaveHistory: (value: boolean) => void;
  setSpeechRate: (value: number) => void;
  clearRecentLanguages: () => void;
  resetSettings: () => void;
}

export type SettingsState = SettingsData & SettingsActions;

export const MAX_RECENT_LANGUAGES = 6;
export const SPEECH_RATES = [0.75, 1, 1.25] as const;

export const DEFAULT_SETTINGS: SettingsData = {
  theme: "system",
  sourceLanguage: AUTO_DETECT,
  targetLanguage: "es",
  autoTranslate: true,
  saveHistory: true,
  speechRate: 1,
  recentLanguages: [],
};

export function withRecent(recent: readonly string[], code: string): string[] {
  if (code === AUTO_DETECT) return [...recent];
  return [code, ...recent.filter((c) => c !== code)].slice(0, MAX_RECENT_LANGUAGES);
}

/** Validates persisted data field by field, so one bad value never wipes the rest. */
export function sanitizeSettings(raw: unknown): SettingsData {
  const data = isRecord(raw) ? raw : {};
  const theme = data.theme === "light" || data.theme === "dark" || data.theme === "system" ? data.theme : DEFAULT_SETTINGS.theme;
  const source =
    data.sourceLanguage === AUTO_DETECT || isKnownLanguage(data.sourceLanguage) ? data.sourceLanguage : DEFAULT_SETTINGS.sourceLanguage;
  const target = isKnownLanguage(data.targetLanguage) ? data.targetLanguage : DEFAULT_SETTINGS.targetLanguage;
  const rate = typeof data.speechRate === "number" && data.speechRate >= 0.5 && data.speechRate <= 2 ? data.speechRate : 1;
  const recent = Array.isArray(data.recentLanguages)
    ? data.recentLanguages.filter(isKnownLanguage).slice(0, MAX_RECENT_LANGUAGES)
    : [];
  return {
    theme,
    sourceLanguage: source,
    targetLanguage: target,
    autoTranslate: typeof data.autoTranslate === "boolean" ? data.autoTranslate : DEFAULT_SETTINGS.autoTranslate,
    saveHistory: typeof data.saveHistory === "boolean" ? data.saveHistory : DEFAULT_SETTINGS.saveHistory,
    speechRate: rate,
    recentLanguages: recent,
  };
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      ...DEFAULT_SETTINGS,
      setTheme: (theme) => set({ theme }),
      setSourceLanguage: (code) =>
        set((s) => ({
          sourceLanguage: code,
          // Picking the target language as source swaps them instead of making a pair like EN -> EN.
          targetLanguage: code === s.targetLanguage ? (s.sourceLanguage === AUTO_DETECT ? "en" : s.sourceLanguage) : s.targetLanguage,
          recentLanguages: withRecent(s.recentLanguages, code),
        })),
      setTargetLanguage: (code) =>
        set((s) => ({
          targetLanguage: code,
          sourceLanguage: code === s.sourceLanguage ? s.targetLanguage : s.sourceLanguage,
          recentLanguages: withRecent(s.recentLanguages, code),
        })),
      swapLanguages: (detectedSource) =>
        set((s) => {
          const from = s.sourceLanguage === AUTO_DETECT ? (detectedSource ?? "en") : s.sourceLanguage;
          const to = s.targetLanguage;
          if (from === to) return {};
          return { sourceLanguage: to, targetLanguage: from };
        }),
      setAutoTranslate: (autoTranslate) => set({ autoTranslate }),
      setSaveHistory: (saveHistory) => set({ saveHistory }),
      setSpeechRate: (speechRate) => set({ speechRate }),
      clearRecentLanguages: () => set({ recentLanguages: [] }),
      resetSettings: () => set({ ...DEFAULT_SETTINGS }),
    }),
    {
      name: STORAGE_KEYS.settings,
      version: 1,
      storage: appStorage,
      partialize: (s): SettingsData => ({
        theme: s.theme,
        sourceLanguage: s.sourceLanguage,
        targetLanguage: s.targetLanguage,
        autoTranslate: s.autoTranslate,
        saveHistory: s.saveHistory,
        speechRate: s.speechRate,
        recentLanguages: s.recentLanguages,
      }),
      migrate: (persisted) => sanitizeSettings(persisted),
      merge: (persisted, current) => ({ ...current, ...sanitizeSettings(persisted) }),
    },
  ),
);
