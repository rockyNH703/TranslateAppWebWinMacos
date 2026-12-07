import { CircleAlertIcon, CopyIcon, RotateCcwIcon, StarIcon, Volume2Icon } from "lucide-react";
import { toast } from "sonner";
import { copyTranslation } from "@/features/translate/copyTranslation";
import { DemoNotice } from "@/components/DemoNotice";
import { InkCard } from "@/components/InkCard";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { isRtl, languageName } from "@/features/languages/languages";
import { useIsSaved, useSavedStore } from "@/features/saved/savedStore";
import { useSettingsStore } from "@/features/settings/settingsStore";
import { useSpeechVoices } from "@/hooks/useSpeechVoices";
import { cn } from "@/lib/utils";
import { modifierLabel } from "@/platform/platform";
import { userMessageFor } from "@/services/errors";
import { findVoice, speak } from "@/services/speech/textToSpeech";
import type { TranslateResult } from "@/services/translation/types";

interface TranslationCardProps {
  target: string;
  sourceText: string;
  result: TranslateResult | undefined;
  isLoading: boolean;
  isStale: boolean;
  error: unknown;
  onRetry: () => void;
}

function Action({ label, onClick, disabled, pressed, children }: { label: string; onClick: () => void; disabled?: boolean; pressed?: boolean; children: React.ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="onInk" size="icon" aria-label={label} aria-pressed={pressed} onClick={onClick} disabled={disabled}>
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

export function TranslationCard({ target, sourceText, result, isLoading, isStale, error, onRetry }: TranslationCardProps) {
  const voices = useSpeechVoices();
  const speechRate = useSettingsStore((s) => s.speechRate);
  const toggleSaved = useSavedStore((s) => s.toggle);
  const phrase = result ? { sourceText, translatedText: result.text, source: result.source, target: result.target } : null;
  const saved = useIsSaved(phrase);
  const voice = findVoice(voices, target);

  let body: React.ReactNode;
  if (error) {
    body = (
      <div role="alert" className="flex flex-col items-start gap-3">
        <p className="flex items-start gap-2 text-ink-foreground">
          <CircleAlertIcon aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-brand" />
          {userMessageFor(error)}
        </p>
        <Button variant="onInk" size="sm" onClick={onRetry} className="bg-ink-raised">
          <RotateCcwIcon data-icon="inline-start" aria-hidden="true" /> Try again
        </Button>
      </div>
    );
  } else if (isLoading) {
    body = (
      <div aria-hidden="true" className="flex flex-col gap-3 pt-1">
        <Skeleton className="h-7 w-11/12 bg-ink-raised" />
        <Skeleton className="h-7 w-8/12 bg-ink-raised" />
      </div>
    );
  } else if (result) {
    body = (
      <p
        lang={result.target}
        dir={isRtl(result.target) ? "rtl" : "auto"}
        className={cn(
          "font-heading text-[1.625rem] leading-snug font-normal text-pretty break-words transition-opacity md:text-[1.875rem]",
          isStale && "opacity-55",
        )}
      >
        {result.text}
      </p>
    );
  } else {
    body = (
      <div className="flex flex-col gap-3">
        <p className="font-heading text-[1.625rem] leading-snug text-ink-muted md:text-[1.875rem]">Translation appears here</p>
        <p className="text-sm text-ink-muted">
          Start typing, or press <Kbd className="bg-ink-raised text-ink-foreground">{modifierLabel()}</Kbd>{" "}
          <Kbd className="bg-ink-raised text-ink-foreground">Enter</Kbd> to translate right away.
        </p>
      </div>
    );
  }

  return (
    <InkCard
      aria-label="Translation"
      className="min-h-[220px] md:min-h-[300px]"
      label={languageName(target)}
      badge={<DemoNotice tone="ink" />}
      footer={
        result && !error ? (
          <>
            <Action
              label={voice ? "Listen" : "No voice installed for this language"}
              disabled={!voice}
              onClick={() => speak(result.text, result.target, { voice, rate: speechRate })}
            >
              <Volume2Icon aria-hidden="true" />
            </Action>
            <Action label="Copy translation" onClick={() => void copyTranslation(result.text)}>
              <CopyIcon aria-hidden="true" />
            </Action>
            <Action
              label={saved ? "Remove from saved" : "Save phrase"}
              pressed={saved}
              onClick={() => {
                if (!phrase) return;
                const nowSaved = toggleSaved(phrase);
                toast.success(nowSaved ? "Saved to your phrases" : "Removed from saved");
              }}
            >
              <StarIcon aria-hidden="true" className={cn(saved && "fill-brand text-brand")} />
            </Action>
          </>
        ) : undefined
      }
    >
      <div aria-live="polite" aria-busy={isLoading || isStale}>
        {body}
        {(isLoading || isStale) && <span className="sr-only">Translating…</span>}
      </div>
    </InkCard>
  );
}
