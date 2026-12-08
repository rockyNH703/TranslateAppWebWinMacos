import { MicIcon, SparklesIcon, XIcon } from "lucide-react";
import type { Ref } from "react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { isRtl, languageName } from "@/features/languages/languages";
import { useSettingsStore } from "@/features/settings/settingsStore";
import { useTranslatorStore } from "@/features/translate/translatorStore";
import { AUTO_DETECT, MAX_INPUT_CHARS } from "@/services/translation/types";

interface SourceEditorProps {
  source: string;
  detected?: string;
  textareaRef?: Ref<HTMLTextAreaElement>;
}

const numberFormat = new Intl.NumberFormat();

export function SourceEditor({ source, detected, textareaRef }: SourceEditorProps) {
  const input = useTranslatorStore((s) => s.input);
  const setInput = useTranslatorStore((s) => s.setInput);
  const clearInput = useTranslatorStore((s) => s.clearInput);
  const submitNow = useTranslatorStore((s) => s.submitNow);
  const autoTranslate = useSettingsStore((s) => s.autoTranslate);
  const label = source === AUTO_DETECT ? "Detect language" : languageName(source);
  const nearLimit = input.length > MAX_INPUT_CHARS * 0.9;
  const atLimit = input.length >= MAX_INPUT_CHARS;

  return (
    <section
      aria-label="Source text"
      className="flex min-h-[220px] flex-col gap-3 rounded-card border border-border bg-card p-5 shadow-card md:min-h-[300px] md:p-6"
    >
      <header className="flex min-h-7 items-center justify-between gap-3">
        <span className="text-[0.6875rem] font-semibold tracking-[0.12em] text-muted-foreground uppercase">{label}</span>
        {source === AUTO_DETECT && detected && input.trim() && (
          <span className="flex items-center gap-1 text-xs text-muted-foreground">
            <SparklesIcon aria-hidden="true" className="size-3.5" /> Detected {languageName(detected)}
          </span>
        )}
      </header>

      <textarea
        ref={textareaRef}
        value={input}
        onChange={(e) => setInput(e.target.value)}
        maxLength={MAX_INPUT_CHARS}
        aria-label="Text to translate"
        aria-describedby="char-count"
        placeholder="Type or paste text"
        lang={source === AUTO_DETECT ? undefined : source}
        dir={source !== AUTO_DETECT && isRtl(source) ? "rtl" : "auto"}
        spellCheck
        className="min-h-24 w-full flex-1 resize-none bg-transparent text-xl leading-snug outline-none field-sizing-content placeholder:text-muted-foreground/80 md:text-[1.375rem]"
      />

      <footer className="flex items-center gap-1">
        <span id="char-count" className={nearLimit ? "font-mono text-xs text-brand-strong" : "font-mono text-xs text-muted-foreground"}>
          <span className="sr-only">Characters used: </span>
          {numberFormat.format(input.length)} / {numberFormat.format(MAX_INPUT_CHARS)}
        </span>
        <span role="status" className="text-xs text-brand-strong">
          {atLimit && "Limit reached: text past this point isn't translated."}
        </span>
        <span className="ml-auto flex items-center gap-1">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button asChild variant="ghost" size="icon" aria-label="Speak instead">
                <Link href="/voice">
                  <MicIcon aria-hidden="true" />
                </Link>
              </Button>
            </TooltipTrigger>
            <TooltipContent>Speak instead</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="Clear text" onClick={clearInput} disabled={!input}>
                <XIcon aria-hidden="true" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Clear text</TooltipContent>
          </Tooltip>
          {!autoTranslate && (
            <Button size="sm" onClick={submitNow} disabled={!input.trim()} className="ml-1">
              Translate
            </Button>
          )}
        </span>
      </footer>
    </section>
  );
}
