import { ChevronRightIcon, MonitorIcon, MoonIcon, SunIcon } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { ConfirmButton } from "@/components/ConfirmButton";
import { LangTag } from "@/components/LangTag";
import { PageHeader } from "@/components/PageHeader";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { APP_NAME, APP_VERSION, env } from "@/config/env";
import { useHistoryStore } from "@/features/history/historyStore";
import { LanguagePicker, type PickerSide } from "@/features/languages/LanguagePicker";
import { languageName } from "@/features/languages/languages";
import { useSavedStore } from "@/features/saved/savedStore";
import { SPEECH_RATES, type ThemePreference, useSettingsStore } from "@/features/settings/settingsStore";
import { comboKeys, SHORTCUTS } from "@/features/shortcuts/shortcuts";
import { useSpeechVoices } from "@/hooks/useSpeechVoices";
import { os, runtime } from "@/platform/platform";
import { isSpeechSynthesisSupported } from "@/services/speech/textToSpeech";

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-2">
      <h2 className="px-1 text-[0.6875rem] font-semibold tracking-[0.12em] text-muted-foreground uppercase">{title}</h2>
      <div className="divide-y divide-border rounded-card border border-border bg-card shadow-card">{children}</div>
    </section>
  );
}

function Row({ label, description, control, htmlFor }: { label: string; description?: string; control: ReactNode; htmlFor?: string }) {
  return (
    <div className="flex min-h-16 flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 py-3">
      <div className="min-w-0">
        {htmlFor ? (
          <label htmlFor={htmlFor} className="font-medium">
            {label}
          </label>
        ) : (
          <p className="font-medium">{label}</p>
        )}
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
      {control}
    </div>
  );
}

const THEMES: Array<{ value: ThemePreference; label: string; icon: typeof SunIcon }> = [
  { value: "system", label: "System", icon: MonitorIcon },
  { value: "light", label: "Light", icon: SunIcon },
  { value: "dark", label: "Dark", icon: MoonIcon },
];

const RATE_LABELS: Record<number, string> = { 0.75: "Slow", 1: "Normal", 1.25: "Fast" };

function platformName(): string {
  if (runtime === "web") return "Web browser";
  return os === "macos" ? "macOS desktop" : os === "windows" ? "Windows desktop" : "Desktop";
}

export default function SettingsPage() {
  const settings = useSettingsStore(
    useShallow((s) => ({
      theme: s.theme,
      source: s.sourceLanguage,
      target: s.targetLanguage,
      autoTranslate: s.autoTranslate,
      saveHistory: s.saveHistory,
      speechRate: s.speechRate,
      recent: s.recentLanguages,
    })),
  );
  const actions = useSettingsStore.getState();
  const clearHistory = useHistoryStore((s) => s.clear);
  const historyCount = useHistoryStore((s) => s.entries.length);
  const clearSaved = useSavedStore((s) => s.clear);
  const savedCount = useSavedStore((s) => s.phrases.length);
  const voices = useSpeechVoices();
  const [picker, setPicker] = useState<PickerSide | null>(null);
  const autoId = useId();
  const historyId = useId();

  return (
    <>
      <PageHeader title="Settings" />
      <div className="flex max-w-3xl flex-col gap-7">
        <Group title="Appearance">
          <Row
            label="Theme"
            description="Follow your system, or keep Verba light or dark."
            control={
              <ToggleGroup
                type="single"
                value={settings.theme}
                onValueChange={(v) => v && actions.setTheme(v as ThemePreference)}
                aria-label="Theme"
                className="flex gap-1 rounded-full bg-muted p-1"
              >
                {THEMES.map(({ value, label, icon: Icon }) => (
                  <ToggleGroupItem key={value} value={value} size="sm" aria-label={label}>
                    <Icon aria-hidden="true" /> <span className="hidden sm:inline">{label}</span>
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            }
          />
        </Group>

        <Group title="Translation">
          <Row
            label="Default languages"
            description="The pair the translator opens with."
            control={
              <div className="flex flex-wrap items-center gap-2">
                {(["source", "target"] as const).map((side) => {
                  const code = side === "source" ? settings.source : settings.target;
                  return (
                    <button
                      key={side}
                      type="button"
                      onClick={() => setPicker(side)}
                      className="flex h-10 items-center gap-2 rounded-full border border-border px-3 text-sm font-medium hover:bg-muted"
                    >
                      {/* Name = the visible words (WCAG 2.5.3) plus a screen-reader-only hint. */}
                      <span className="text-muted-foreground">{side === "source" ? "From" : "To"}</span>
                      <span className="sr-only">:</span> {languageName(code)}
                      <LangTag code={code} />
                      <span className="sr-only">. Change</span>
                      <ChevronRightIcon aria-hidden="true" className="size-4 text-muted-foreground" />
                    </button>
                  );
                })}
              </div>
            }
          />
          <Row
            htmlFor={autoId}
            label="Translate while typing"
            description="When off, use the Translate button or the shortcut below."
            control={<Switch id={autoId} checked={settings.autoTranslate} onCheckedChange={actions.setAutoTranslate} />}
          />
          <Row
            label="Recent languages"
            description={settings.recent.length ? settings.recent.map(languageName).join(", ") : "None yet"}
            control={
              <button
                type="button"
                onClick={actions.clearRecentLanguages}
                disabled={settings.recent.length === 0}
                className="h-9 rounded-full px-3 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50"
              >
                Clear
              </button>
            }
          />
        </Group>

        <Group title="Voice">
          <Row
            label="Reading speed"
            description={
              isSpeechSynthesisSupported()
                ? `${voices.length} system ${voices.length === 1 ? "voice" : "voices"} available for listening.`
                : "Listening isn't supported in this browser."
            }
            control={
              <ToggleGroup
                type="single"
                value={String(settings.speechRate)}
                onValueChange={(v) => v && actions.setSpeechRate(Number(v))}
                aria-label="Reading speed"
                className="flex gap-1 rounded-full bg-muted p-1"
              >
                {SPEECH_RATES.map((rate) => (
                  <ToggleGroupItem key={rate} value={String(rate)} size="sm">
                    {RATE_LABELS[rate]}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            }
          />
          <Row
            label="Speech recognition"
            description={
              env.apiMode === "mock"
                ? "Demo mode: recordings stay on this device and a sample transcript is shown."
                : "Waiting for the speech API. Recording works; transcription will follow."
            }
            control={<span className="rounded-full bg-muted px-3 py-1 text-xs font-medium">Not connected</span>}
          />
        </Group>

        <Group title="Privacy and data">
          <Row
            htmlFor={historyId}
            label="Save history"
            description="Keep translations on this device. Nothing is uploaded."
            control={<Switch id={historyId} checked={settings.saveHistory} onCheckedChange={actions.setSaveHistory} />}
          />
          <Row
            label="Clear history"
            description={`${historyCount} ${historyCount === 1 ? "entry" : "entries"} on this device`}
            control={
              <ConfirmButton
                size="sm"
                variant="destructive"
                disabled={historyCount === 0}
                title="Clear all history?"
                description="This removes every translation from this device. Saved phrases are kept."
                confirmLabel="Clear history"
                onConfirm={clearHistory}
              >
                Clear
              </ConfirmButton>
            }
          />
          <Row
            label="Remove saved phrases"
            description={`${savedCount} saved`}
            control={
              <ConfirmButton
                size="sm"
                variant="destructive"
                disabled={savedCount === 0}
                title="Remove all saved phrases?"
                description="Every starred phrase is removed from this device."
                confirmLabel="Remove all"
                onConfirm={clearSaved}
              >
                Remove
              </ConfirmButton>
            }
          />
        </Group>

        <Group title="Keyboard shortcuts">
          <ul className="divide-y divide-border">
            {SHORTCUTS.map((def) => (
              <li key={def.action} className="flex min-h-12 items-center justify-between gap-4 px-5 py-2 text-sm">
                <span>{def.label}</span>
                <KbdGroup>
                  {comboKeys(runtime === "desktop" ? def.desktop : def.web, os).map((key) => (
                    <Kbd key={key}>{key}</Kbd>
                  ))}
                </KbdGroup>
              </li>
            ))}
          </ul>
        </Group>

        <Group title="About">
          <Row label={APP_NAME} description={`Version ${APP_VERSION} · ${platformName()}`} control={null} />
          <Row
            label="Translation service"
            description={
              env.apiMode === "mock"
                ? "Demo adapter with built-in sample phrases. Connect the API to translate anything."
                : env.apiBaseUrl
                  ? `Live API at ${new URL(env.apiBaseUrl).host}`
                  : "Live mode, but no API address is configured."
            }
            control={null}
          />
          <Row
            label="Reset settings"
            description="Restore theme, languages and preferences. History and saved phrases stay."
            control={
              <ConfirmButton
                size="sm"
                title="Reset all settings?"
                description="Theme, default languages and preferences go back to their defaults."
                confirmLabel="Reset"
                onConfirm={actions.resetSettings}
              >
                Reset
              </ConfirmButton>
            }
          />
        </Group>
      </div>

      <LanguagePicker
        open={picker !== null}
        onOpenChange={(open) => !open && setPicker(null)}
        side={picker ?? "source"}
        value={picker === "target" ? settings.target : settings.source}
        allowAuto={picker === "source"}
        onSelect={(code) => (picker === "target" ? actions.setTargetLanguage(code) : actions.setSourceLanguage(code))}
      />
    </>
  );
}
