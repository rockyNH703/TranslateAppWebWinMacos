import { ChevronRightIcon, MonitorIcon, MoonIcon, SunIcon } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { ConfirmButton } from "@/components/ConfirmButton";
import { LangTag } from "@/components/LangTag";
import { PageHeader } from "@/components/PageHeader";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { toast } from "sonner";
import { useServices } from "@/app/services";
import { Button } from "@/components/ui/button";
import { APP_NAME, APP_VERSION, env } from "@/config/env";
import { ChangePasswordForm, DevicesSection } from "@/features/auth/AccountSecurity";
import { DeleteAccountButton } from "@/features/auth/DeleteAccountButton";
import { SignInMethods, TwoFactorSection } from "@/features/auth/TwoFactorSettings";
import { useSignInMethods } from "@/features/auth/useSignInMethods";
import { useSessionStore } from "@/features/auth/sessionStore";
import { LanguagePicker, type PickerSide } from "@/features/languages/LanguagePicker";
import { languageName } from "@/features/languages/languages";
import { SPEECH_RATES, type ThemePreference, useSettingsStore } from "@/features/settings/settingsStore";
import { comboKeys, SHORTCUTS } from "@/features/shortcuts/shortcuts";
import { useSpeechVoices } from "@/hooks/useSpeechVoices";
import { isAndroidApp, isIosApp, os, runtime } from "@/platform/platform";
import { isSpeechSynthesisSupported } from "@/services/speech/textToSpeech";

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-2">
      <h2 className="px-1 text-[0.6875rem] font-black tracking-[0.14em] text-brand-strong uppercase">{title}</h2>
      <div className="divide-y divide-border rounded-card border-2 border-outline bg-card shadow-card">{children}</div>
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
  if (isAndroidApp()) return "Android app";
  if (isIosApp()) return "iOS app";
  if (runtime === "web") return "Web browser";
  return os === "macos" ? "macOS desktop" : os === "windows" ? "Windows desktop" : "Desktop";
}

function AccountGroup() {
  const { auth } = useServices();
  const user = useSessionStore((s) => s.user);
  const { hasPassword } = useSignInMethods();
  const [signingOut, setSigningOut] = useState(false);

  const signOut = async () => {
    setSigningOut(true);
    try {
      await auth.signOut();
      useSessionStore.getState().signedOut("signed-out");
    } catch {
      // The session cookie can only be ended by the server: stay signed in and say so.
      toast.error("Couldn't sign out. Check your connection and try again.");
      setSigningOut(false);
    }
  };

  return (
    <Group title="Account">
      <Row label={user?.name || "Your account"} description={user?.email} control={null} />
      <Row
        label="Sign out"
        description="Signs you out here and in this browser's other Verba tabs."
        control={
          <Button variant="outline" size="sm" onClick={() => void signOut()} disabled={signingOut}>
            {signingOut ? "Signing out…" : "Sign out"}
          </Button>
        }
      />
      <Row
        label="Delete account"
        description={hasPassword === false ? "Removes your account for good." : "Removes your account for good. Asks for your password first."}
        control={<DeleteAccountButton hasPassword={hasPassword !== false} />}
      />
    </Group>
  );
}

/** Sign-in methods, change password (accounts with one), two-step verification, devices. */
function AccountSecurityGroup() {
  const { hasPassword } = useSignInMethods();
  return (
    <Group title="Account security">
      <SignInMethods />
      {hasPassword !== false && <ChangePasswordForm />}
      <TwoFactorSection />
      <DevicesSection />
    </Group>
  );
}

export default function SettingsPage() {
  const settings = useSettingsStore(
    useShallow((s) => ({
      theme: s.theme,
      source: s.sourceLanguage,
      target: s.targetLanguage,
      autoTranslate: s.autoTranslate,
      speechRate: s.speechRate,
      recent: s.recentLanguages,
    })),
  );
  const actions = useSettingsStore.getState();
  const voices = useSpeechVoices();
  const [picker, setPicker] = useState<PickerSide | null>(null);
  const autoId = useId();

  return (
    <>
      <PageHeader title="Settings" />
      <div className="flex max-w-3xl flex-col gap-7">
        <AccountGroup />

        <AccountSecurityGroup />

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
                className="flex gap-1 rounded-md bg-muted p-1"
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
                      className="tactile flex h-10 items-center gap-2 rounded-control px-3 text-sm font-bold hover:bg-muted"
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
                className="h-9 rounded-control px-3 text-sm font-bold text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50"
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
                className="flex gap-1 rounded-md bg-muted p-1"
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
            control={<span className="rounded-md bg-muted px-3 py-1 text-xs font-bold">Not connected</span>}
          />
        </Group>

        <Group title="Privacy">
          <Row
            label="Your translations aren't stored"
            description="Text and translations stay in this tab's memory only, and are cleared when you sign out. Only your preferences are kept on this device."
            control={null}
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
            description="Restore theme, languages and preferences. Your account is not affected."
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
