import { useMutation } from "@tanstack/react-query";
import { CircleAlertIcon, CopyIcon, KeyboardIcon, MessagesSquareIcon, MicIcon, MicOffIcon, SquareIcon, Volume2Icon } from "lucide-react";
import { useCallback, useRef } from "react";
import { Link } from "wouter";
import { useShallow } from "zustand/react/shallow";
import { useServices } from "@/app/services";
import { InkCard } from "@/components/InkCard";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { useHistoryStore } from "@/features/history/historyStore";
import { languageName } from "@/features/languages/languages";
import { useSettingsStore } from "@/features/settings/settingsStore";
import { copyTranslation } from "@/features/translate/copyTranslation";
import { LanguageBar } from "@/features/translate/LanguageBar";
import { ASR_ERRORS, prewarmLiveSpeech, useAsrSupports } from "@/features/voice/liveSpeech";
import { useRealtimeAsr } from "@/features/voice/useRealtimeAsr";
import { useSpeak } from "@/hooks/useSpeak";
import { cn } from "@/lib/utils";
import { userMessageFor } from "@/services/errors";
import type { Gateway } from "@/services/gateway/gateway";
import { AUTO_DETECT, type TranslateResult } from "@/services/translation/types";

const BAR_COUNT = 32;
const normalise = (text: string) => text.replace(/\s+/g, " ").trim();

export function LiveVoice({ gateway }: { gateway: Gateway }) {
  const { translation } = useServices();
  const { source, target, saveHistory, swapLanguages } = useSettingsStore(
    useShallow((s) => ({ source: s.sourceLanguage, target: s.targetLanguage, saveHistory: s.saveHistory, swapLanguages: s.swapLanguages })),
  );
  const addHistory = useHistoryStore((s) => s.add);
  const speaker = useSpeak();
  const barsRef = useRef<HTMLDivElement>(null);
  const levels = useRef<number[]>(Array.from({ length: BAR_COUNT }, () => 0));

  const onLevel = useCallback((level: number) => {
    levels.current = [...levels.current.slice(1), level];
    const bars = barsRef.current?.children;
    if (!bars) return;
    for (let i = 0; i < bars.length; i++) (bars[i] as HTMLElement).style.transform = `scaleY(${0.08 + (levels.current[i] ?? 0) * 0.92})`;
  }, []);

  // On Stop, the words on screen are translated at once, while the provider confirms the last words (about 1-2 s).
  // When the confirmed transcript is the same (the usual case), that translation is already done or in flight.
  const early = useRef<{ text: string; result: Promise<TranslateResult> } | null>(null);
  const translate = useMutation({
    mutationFn: (text: string) => {
      const key = normalise(text);
      if (early.current?.text === key) return early.current.result;
      return translation.translate({ text: key, source, target });
    },
    onSuccess: (result, text) => {
      if (saveHistory) addHistory({ kind: "voice", sourceText: text, translatedText: result.text, source: result.source, target: result.target });
    },
  });

  const asr = useRealtimeAsr({
    gateway,
    language: source === AUTO_DETECT ? null : source,
    onLevel,
    onDone: (transcript) => translate.mutate(transcript),
  });
  const listening = asr.status === "listening";
  const busy = asr.status === "connecting" || asr.status === "finishing";
  const spoken = [...asr.finals, asr.partial].filter(Boolean).join(" ");
  // The last transcript stays on screen (it is what the translation below belongs to) until new words arrive.
  const previous = spoken ? "" : (translate.variables ?? "");
  const asrSupported = useAsrSupports(source);

  let status: string;
  if (!asrSupported && !listening && !busy) status = `Live speech isn't available in ${languageName(source)} yet. Pick another language or type instead.`;
  else if (asr.status === "connecting") status = "Starting the microphone…";
  else if (listening) status = "Listening. Words appear as you speak; tap stop when you're done.";
  else if (asr.status === "finishing") status = "Finishing the last words…";
  else if (translate.isPending) status = "Translating…";
  else status = `Tap the microphone and speak in ${source === AUTO_DETECT ? "English, Hindi, Spanish or French" : languageName(source)}.`;

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6">
      <PageHeader title="Voice" hideTitle />
      <LanguageBar onSwap={() => swapLanguages()} />

      <section aria-label="Live transcript" aria-live="polite" className="min-h-28">
        {listening && (
          <p className="mb-2 flex items-center gap-2 text-xs font-semibold tracking-[0.14em] text-brand-strong uppercase">
            <span aria-hidden="true" className="size-2 rounded-full bg-brand" /> Listening
          </p>
        )}
        {spoken ? (
          <p className="text-[1.625rem] leading-snug font-medium text-balance md:text-[1.875rem]">
            {asr.finals.join(" ")} <span className="text-muted-foreground">{asr.partial}</span>
          </p>
        ) : previous ? (
          <p className={cn("text-[1.625rem] leading-snug font-medium text-balance md:text-[1.875rem]", (listening || busy) && "text-muted-foreground")}>
            {previous}
          </p>
        ) : (
          <p className="text-[1.625rem] leading-snug text-muted-foreground md:text-[1.875rem]">{listening ? "Listening…" : "Say something to translate"}</p>
        )}
      </section>

      {translate.isSuccess && (
        <InkCard
          aria-label="Translation"
          label={languageName(translate.data.target)}
          footer={
            <>
              <Button variant="onInk" size="icon" aria-label="Listen" onClick={() => void speaker.speak(translate.data.text, translate.data.target)}>
                <Volume2Icon aria-hidden="true" />
              </Button>
              <Button variant="onInk" size="icon" aria-label="Copy translation" onClick={() => void copyTranslation(translate.data.text)}>
                <CopyIcon aria-hidden="true" />
              </Button>
            </>
          }
        >
          <p lang={translate.data.target} className="font-heading text-[1.625rem] leading-snug md:text-[1.875rem]">
            {translate.data.text}
          </p>
        </InkCard>
      )}

      {translate.isError && (
        <div role="alert" className="flex items-center gap-3 rounded-card border border-border bg-card p-5 shadow-card">
          <CircleAlertIcon aria-hidden="true" className="size-5 shrink-0 text-brand-strong" />
          <p className="flex-1">{userMessageFor(translate.error)}</p>
          <Button size="sm" variant="outline" onClick={() => translate.mutate(translate.variables ?? spoken)}>
            Try again
          </Button>
        </div>
      )}

      {asr.status === "error" && asr.error && (
        <div role="alert" className="flex items-start gap-3 rounded-card border border-border bg-card p-5 shadow-card">
          <MicOffIcon aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-brand-strong" />
          <div className="flex flex-col gap-1">
            <p className="font-medium">{ASR_ERRORS[asr.error].title}</p>
            <p className="text-sm text-muted-foreground">{ASR_ERRORS[asr.error].body}</p>
          </div>
        </div>
      )}

      <div ref={barsRef} aria-hidden="true" className="flex h-16 items-center justify-center gap-[3px]">
        {Array.from({ length: BAR_COUNT }, (_, i) => (
          <span
            key={i}
            className={cn("h-full w-[3px] origin-center rounded-full transition-transform duration-75", listening ? "bg-foreground" : "bg-border")}
            style={{ transform: "scaleY(0.08)" }}
          />
        ))}
      </div>

      <p role="status" className="text-center text-sm text-muted-foreground">
        {status}
      </p>

      <div className="flex items-center justify-center gap-8">
        <Button asChild variant="outline" size="icon-lg" aria-label="Type instead">
          <Link href="/">
            <KeyboardIcon aria-hidden="true" />
          </Link>
        </Button>
        <button
          type="button"
          onPointerEnter={() => prewarmLiveSpeech(gateway)}
          onPointerDown={() => prewarmLiveSpeech(gateway)}
          onFocus={() => prewarmLiveSpeech(gateway)}
          onClick={() => {
            if (!listening) return asr.start();
            const text = normalise(spoken);
            early.current = null;
            if (text) {
              const result = translation.translate({ text, source, target });
              result.catch(() => undefined); // the real request reports any error
              early.current = { text, result };
            }
            asr.stop();
          }}
          disabled={busy || (!asrSupported && !listening)}
          aria-label={listening ? "Stop listening" : "Start listening"}
          aria-pressed={listening}
          className={cn(
            "relative flex size-20 items-center justify-center rounded-full bg-brand-strong text-brand-foreground shadow-[0_10px_30px_-8px_var(--brand)] transition-transform outline-none focus-visible:ring-4 focus-visible:ring-ring/40 active:scale-95 disabled:opacity-60",
            listening && "pulse-ring",
          )}
        >
          {listening ? <SquareIcon aria-hidden="true" className="size-7 fill-current" /> : <MicIcon aria-hidden="true" className="size-8" strokeWidth={1.75} />}
        </button>
        <Button asChild variant="outline" size="icon-lg" aria-label="Conversation mode">
          <Link href="/conversation">
            <MessagesSquareIcon aria-hidden="true" />
          </Link>
        </Button>
      </div>
    </div>
  );
}
