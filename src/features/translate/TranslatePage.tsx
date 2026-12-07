import { ArrowRightIcon, HistoryIcon, MessagesSquareIcon, MicIcon } from "lucide-react";
import { useRef } from "react";
import { Link, useLocation } from "wouter";
import { PageHeader } from "@/components/PageHeader";
import { useHistoryStore } from "@/features/history/historyStore";
import { languageTag } from "@/features/languages/languages";
import { useSettingsStore } from "@/features/settings/settingsStore";
import { useCommand } from "@/features/shortcuts/useGlobalShortcuts";
import { LanguageBar } from "@/features/translate/LanguageBar";
import { SourceEditor } from "@/features/translate/SourceEditor";
import { copyTranslation } from "@/features/translate/copyTranslation";
import { TranslationCard } from "@/features/translate/TranslationCard";
import { useTranslatorStore } from "@/features/translate/translatorStore";
import { useTranslate } from "@/features/translate/useTranslate";
import { AUTO_DETECT } from "@/services/translation/types";

const QUICK_ACTIONS = [
  { href: "/conversation", label: "Conversation", hint: "Talk across two languages", icon: MessagesSquareIcon },
  { href: "/voice", label: "Voice", hint: "Speak and translate", icon: MicIcon },
  { href: "/history", label: "History", hint: "Everything you translated", icon: HistoryIcon },
] as const;

function RecentStrip() {
  // Select the stable array and slice outside the selector (a new array per read would loop the store).
  const entries = useHistoryStore((s) => s.entries);
  const recent = entries.slice(0, 3);
  const replaceInput = useTranslatorStore((s) => s.replaceInput);
  const setSource = useSettingsStore((s) => s.setSourceLanguage);
  const setTarget = useSettingsStore((s) => s.setTargetLanguage);
  const [, navigate] = useLocation();
  if (recent.length === 0) return null;
  return (
    <section aria-labelledby="recent-title" className="mt-8">
      <div className="mb-3 flex items-center justify-between">
        <h2 id="recent-title" className="text-[0.6875rem] font-semibold tracking-[0.12em] text-muted-foreground uppercase">
          Recent
        </h2>
        <Link href="/history" className="flex items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground">
          See all <ArrowRightIcon aria-hidden="true" className="size-4" />
        </Link>
      </div>
      <ul className="divide-y divide-border overflow-hidden rounded-card border border-border bg-card shadow-card">
        {recent.map((entry) => (
          <li key={entry.id}>
            <button
              type="button"
              onClick={() => {
                setSource(entry.source);
                setTarget(entry.target);
                replaceInput(entry.sourceText);
                navigate("/");
                window.scrollTo({ top: 0 });
              }}
              className="flex w-full items-center gap-3 px-5 py-3.5 text-left transition-colors hover:bg-muted"
            >
              <span className="shrink-0 font-mono text-[0.6875rem] text-muted-foreground">
                {languageTag(entry.source)} → {languageTag(entry.target)}
              </span>
              <span className="min-w-0 flex-1 truncate font-medium">{entry.sourceText}</span>
              <span className="hidden min-w-0 flex-1 truncate text-sm text-muted-foreground sm:block">{entry.translatedText}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function TranslatePage() {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const view = useTranslate();
  const source = useSettingsStore((s) => s.sourceLanguage);
  const target = useSettingsStore((s) => s.targetLanguage);
  const swapLanguages = useSettingsStore((s) => s.swapLanguages);
  const { replaceInput, clearInput, submitNow } = useTranslatorStore.getState();
  const detected = source === AUTO_DETECT && view.result?.detected ? view.result.source : undefined;

  const swap = () => {
    const translated = view.result && !view.isStale ? view.result.text : null;
    swapLanguages(detected);
    if (translated) replaceInput(translated);
  };

  useCommand((command) => {
    switch (command) {
      case "translate-now":
        submitNow();
        break;
      case "swap-languages":
        swap();
        break;
      case "copy-translation":
        if (view.result && !view.isStale) void copyTranslation(view.result.text);
        break;
      case "clear-text":
        clearInput();
        textareaRef.current?.focus();
        break;
      case "focus-text":
        textareaRef.current?.focus();
        break;
    }
  });

  return (
    <>
      <PageHeader title="Translate" hideTitle />
      <LanguageBar onSwap={swap} detected={detected} />
      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        <SourceEditor source={source} detected={detected} textareaRef={textareaRef} />
        <TranslationCard
          target={target}
          sourceText={view.requestText}
          result={view.result}
          isLoading={view.isLoading}
          isStale={view.isStale}
          error={view.error}
          onRetry={view.retry}
        />
      </div>
      <nav aria-label="More ways to translate" className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        {QUICK_ACTIONS.map(({ href, label, hint, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            className="group flex items-center gap-3 rounded-2xl border border-border bg-card p-4 shadow-card transition-colors hover:bg-muted"
          >
            <Icon aria-hidden="true" className="size-5 shrink-0 text-brand" strokeWidth={1.75} />
            <span className="min-w-0">
              <span className="block font-medium">{label}</span>
              <span className="block truncate text-xs text-muted-foreground">{hint}</span>
            </span>
          </Link>
        ))}
      </nav>
      <RecentStrip />
    </>
  );
}
