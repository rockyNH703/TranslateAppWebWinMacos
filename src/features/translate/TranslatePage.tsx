import { MessagesSquareIcon, MicIcon } from "lucide-react";
import { useRef } from "react";
import { Link } from "wouter";
import { PageHeader } from "@/components/PageHeader";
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
] as const;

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
          result={view.result}
          isLoading={view.isLoading}
          isStale={view.isStale}
          error={view.error}
          onRetry={view.retry}
        />
      </div>
      <nav aria-label="More ways to translate" className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        {QUICK_ACTIONS.map(({ href, label, hint, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            className="group tactile flex items-center gap-3 rounded-2xl bg-card p-4 hover:bg-muted"
          >
            <Icon aria-hidden="true" className="size-5 shrink-0 text-brand" strokeWidth={1.75} />
            <span className="min-w-0">
              <span className="block font-bold">{label}</span>
              <span className="block truncate text-xs text-muted-foreground">{hint}</span>
            </span>
          </Link>
        ))}
      </nav>
    </>
  );
}
