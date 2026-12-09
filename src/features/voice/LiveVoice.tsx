import { CircleAlertIcon, CopyIcon, KeyboardIcon, MessagesSquareIcon, MicIcon, MicOffIcon, RotateCcwIcon, SquareIcon, Volume2Icon } from "lucide-react";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { useShallow } from "zustand/react/shallow";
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
import { spokenSegments, useSegmentTranslation } from "@/features/voice/useSegmentTranslation";
import { useSpeak } from "@/hooks/useSpeak";
import { cn } from "@/lib/utils";
import { userMessageFor } from "@/services/errors";
import type { Gateway } from "@/services/gateway/gateway";
import { AUTO_DETECT } from "@/services/translation/types";

const BAR_COUNT = 32;

interface Shown {
  sourceText: string;
  text: string;
  target: string;
}

export function LiveVoice({ gateway }: { gateway: Gateway }) {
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

  // A session translates in the languages it started with; changing the bar applies to the next session.
  const [session, setSession] = useState({ source, target });
  // The last finished result stays on screen until the next session has words of its own.
  const [previous, setPrevious] = useState<Shown | null>(null);

  const asr = useRealtimeAsr({ gateway, language: source === AUTO_DETECT ? null : source, onLevel });
  const listening = asr.status === "listening";
  const busy = asr.status === "connecting" || asr.status === "finishing";
  // Each confirmed sentence is translated while the user is still speaking; Stop adds only the words still on screen.
  const live = useSegmentTranslation(spokenSegments(asr), session.source, session.target);
  const spoken = [...asr.finals, asr.partial].filter(Boolean).join(" ");
  const asrSupported = useAsrSupports(source);
  const showLive = live.segments.length > 0;
  const result: Shown | null = showLive ? (!listening && live.complete ? { sourceText: live.sourceText, text: live.text, target: session.target } : null) : previous;

  // One history entry per session (the whole transcript and its whole translation), once it is final.
  const savedRef = useRef(false);
  const sessionOver = !listening && !busy;
  useEffect(() => {
    if (!sessionOver || !live.complete || savedRef.current) return;
    savedRef.current = true;
    const first = live.segments[0].result;
    if (saveHistory && first) addHistory({ kind: "voice", sourceText: live.sourceText, translatedText: live.text, source: first.source, target: first.target });
  }, [sessionOver, live.complete, live.segments, live.sourceText, live.text, saveHistory, addHistory]);

  const start = () => {
    if (live.complete) setPrevious({ sourceText: live.sourceText, text: live.text, target: session.target });
    else if (showLive) setPrevious(null);
    live.reset();
    savedRef.current = false;
    setSession({ source, target });
    asr.start();
  };

  let status: string;
  if (!asrSupported && !listening && !busy) status = `Live speech isn't available in ${languageName(source)} yet. Pick another language or type instead.`;
  else if (asr.status === "connecting") status = "Starting the microphone…";
  else if (listening) status = "Listening. The translation follows each sentence; tap stop when you're done.";
  else if (live.pending) status = "Translating…";
  else if (asr.status === "finishing") status = "Finishing the last words…";
  else status = `Tap the microphone and speak in ${source === AUTO_DETECT ? "English, Hindi, Spanish or French" : languageName(source)}.`;

  const sourceLang = session.source === AUTO_DETECT ? undefined : session.source;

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
            {previous.sourceText}
          </p>
        ) : (
          <p className="text-[1.625rem] leading-snug text-muted-foreground md:text-[1.875rem]">{listening ? "Listening…" : "Say something to translate"}</p>
        )}
      </section>

      {(showLive || previous) && (
        <InkCard
          aria-label="Translation"
          label={languageName(showLive ? session.target : (previous?.target ?? session.target))}
          badge={
            showLive &&
            (listening || live.pending) && (
              <span className="flex items-center gap-1.5 text-xs font-semibold tracking-[0.14em] text-ink-muted uppercase">
                <span aria-hidden="true" className="size-1.5 rounded-full bg-brand" /> Live
              </span>
            )
          }
          footer={
            result && (
              <>
                <Button variant="onInk" size="icon" aria-label="Listen" onClick={() => void speaker.speak(result.text, result.target)}>
                  <Volume2Icon aria-hidden="true" />
                </Button>
                <Button variant="onInk" size="icon" aria-label="Copy translation" onClick={() => void copyTranslation(result.text)}>
                  <CopyIcon aria-hidden="true" />
                </Button>
              </>
            )
          }
        >
          {/* Only the in-order translated run is a live region (polite, not atomic): a screen reader hears each new
              sentence once and in order, never a later sentence that happened to finish first, nor the Retry button. */}
          <p lang={showLive ? session.target : previous?.target} className="font-heading text-[1.625rem] leading-snug md:text-[1.875rem]">
            <span aria-live="polite">{showLive ? live.lead.text : previous?.text}</span>
            {showLive &&
              live.segments.slice(live.lead.count).map((segment, i) => (
                  <Fragment key={segment.id}>
                    {(live.lead.count > 0 || i > 0) && live.separator}
                    {segment.status === "done" && <span>{segment.translation}</span>}
                    {segment.status === "pending" && (
                      <span aria-hidden="true" className="text-ink-muted">
                        …
                      </span>
                    )}
                    {segment.status === "error" && (
                      <span className="text-ink-muted">
                        <span lang={sourceLang}>{segment.text}</span>{" "}
                        <Button variant="onInk" size="sm" className="align-middle font-sans" aria-label={`Retry translating: ${segment.text}`} onClick={() => live.retry(segment.id)}>
                          <RotateCcwIcon data-icon="inline-start" aria-hidden="true" /> Retry
                        </Button>
                      </span>
                    )}
                  </Fragment>
                ))}
          </p>
          {showLive && live.failed && (
            <p role="alert" className="mt-3 flex items-start gap-2 text-sm text-ink-muted">
              <CircleAlertIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-brand" />
              Part of this wasn't translated: {userMessageFor(live.failed.error)}
            </p>
          )}
        </InkCard>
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
          onClick={() => (listening ? asr.stop() : start())}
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
