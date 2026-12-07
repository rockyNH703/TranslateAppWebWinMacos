import { useMutation } from "@tanstack/react-query";
import { ArrowRightIcon, CircleAlertIcon, CopyIcon, KeyboardIcon, MessagesSquareIcon, MicIcon, MicOffIcon, SquareIcon, Volume2Icon } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef } from "react";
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
import { LiveVoice } from "@/features/voice/LiveVoice";
import { type RecorderError, useRecorder } from "@/features/voice/useRecorder";
import { useSpeechVoices } from "@/hooks/useSpeechVoices";
import { cn } from "@/lib/utils";
import { os, runtime } from "@/platform/platform";
import { toAppError, userMessageFor } from "@/services/errors";
import { findVoice, speak } from "@/services/speech/textToSpeech";

const BAR_COUNT = 32;

function deniedHelp(): string {
  if (runtime === "desktop" && os === "windows")
    return "Turn on microphone access for desktop apps in Windows Settings > Privacy & security > Microphone, then try again.";
  if (runtime === "desktop" && os === "macos")
    return "Allow Verba in System Settings > Privacy & Security > Microphone, then try again.";
  return "Allow microphone access for this site from the icon in your browser's address bar, then try again.";
}

const ERROR_COPY: Record<RecorderError, { title: string; body: () => string }> = {
  denied: { title: "Microphone access is off", body: deniedHelp },
  "no-device": { title: "No microphone found", body: () => "Connect a microphone or headset, then try again." },
  unsupported: { title: "Recording isn't available here", body: () => "This browser can't record audio. Type your text instead." },
  failed: { title: "The microphone couldn't start", body: () => "It may be in use by another app. Close it and try again." },
};

function formatElapsed(ms: number): string {
  const total = Math.floor(ms / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

/** Waveform bars driven imperatively from the analyser, so React does not re-render every frame. */
function useLevelBars() {
  const barsRef = useRef<HTMLDivElement>(null);
  const levels = useRef<number[]>(Array.from({ length: BAR_COUNT }, () => 0));
  const onLevel = useCallback((level: number) => {
    levels.current = [...levels.current.slice(1), level];
    const bars = barsRef.current?.children;
    if (!bars) return;
    for (let i = 0; i < bars.length; i++) {
      (bars[i] as HTMLElement).style.transform = `scaleY(${0.08 + (levels.current[i] ?? 0) * 0.92})`;
    }
  }, []);
  return { barsRef, onLevel };
}

function RecordedVoice() {
  const { translation, speechToText } = useServices();
  const { source, target, saveHistory, rate, swapLanguages } = useSettingsStore(
    useShallow((s) => ({ source: s.sourceLanguage, target: s.targetLanguage, saveHistory: s.saveHistory, rate: s.speechRate, swapLanguages: s.swapLanguages })),
  );
  const addHistory = useHistoryStore((s) => s.add);
  const voices = useSpeechVoices();
  const { barsRef, onLevel } = useLevelBars();

  const pipeline = useMutation({
    mutationFn: async (audio: Blob) => {
      const transcript = await speechToText.transcribe({ audio, language: source });
      const result = await translation.translate({ text: transcript.text, source: transcript.language || source, target });
      return { transcript, result };
    },
    onSuccess: ({ transcript, result }) => {
      if (saveHistory) {
        addHistory({ kind: "voice", sourceText: transcript.text, translatedText: result.text, source: result.source, target: result.target });
      }
    },
  });

  const recorder = useRecorder({ onLevel, onStop: (blob) => pipeline.mutate(blob) });
  const recording = recorder.status === "recording";
  const audioUrl = useMemo(() => (recorder.blob ? URL.createObjectURL(recorder.blob) : null), [recorder.blob]);
  useEffect(() => () => {
    if (audioUrl) URL.revokeObjectURL(audioUrl);
  }, [audioUrl]);

  const serviceUnavailable = pipeline.isError && toAppError(pipeline.error).kind === "unavailable";
  const voice = pipeline.data ? findVoice(voices, pipeline.data.result.target) : undefined;

  const toggle = () => {
    if (recording) {
      recorder.stop();
      return;
    }
    pipeline.reset();
    void recorder.start();
  };

  let status: string;
  if (recorder.status === "requesting") status = "Waiting for microphone permission…";
  else if (recording) status = `Listening ${formatElapsed(recorder.elapsedMs)}. Tap stop when you're done.`;
  else if (pipeline.isPending) status = "Transcribing…";
  else if (pipeline.isSuccess) status = "Tap the microphone to speak again.";
  else status = `Tap the microphone and speak in ${source === "auto" ? "any language" : languageName(source)}.`;

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6">
      <PageHeader title="Voice" hideTitle />
      <LanguageBar onSwap={() => swapLanguages(pipeline.data?.result.source)} />

      <section aria-label="Transcript" className="min-h-28">
        {recording && (
          <p className="mb-2 flex items-center gap-2 text-xs font-semibold tracking-[0.14em] text-brand-strong uppercase">
            <span aria-hidden="true" className="size-2 rounded-full bg-brand" /> Listening
          </p>
        )}
        {pipeline.isSuccess ? (
          <>
            {speechToText.kind === "demo" && (
              <p className="mb-2 text-xs font-medium text-muted-foreground">Demo transcript: sample text, not your recording</p>
            )}
            <p lang={pipeline.data.transcript.language} className="text-[1.625rem] leading-snug font-medium text-balance md:text-[1.875rem]">
              {pipeline.data.transcript.text}
            </p>
          </>
        ) : (
          <p className="text-[1.625rem] leading-snug text-muted-foreground md:text-[1.875rem]">
            {recording ? "Listening…" : pipeline.isPending ? "Turning speech into text…" : "Say something to translate"}
          </p>
        )}
      </section>

      {pipeline.isSuccess && (
        <InkCard
          aria-label="Translation"
          label={languageName(pipeline.data.result.target)}
          footer={
            <>
              <Button
                variant="onInk"
                size="icon"
                aria-label={voice ? "Listen" : "No voice installed for this language"}
                disabled={!voice}
                onClick={() => speak(pipeline.data.result.text, pipeline.data.result.target, { voice, rate })}
              >
                <Volume2Icon aria-hidden="true" />
              </Button>
              <Button variant="onInk" size="icon" aria-label="Copy translation" onClick={() => void copyTranslation(pipeline.data.result.text)}>
                <CopyIcon aria-hidden="true" />
              </Button>
            </>
          }
        >
          <p lang={pipeline.data.result.target} className="font-heading text-[1.625rem] leading-snug md:text-[1.875rem]">
            {pipeline.data.result.text}
          </p>
        </InkCard>
      )}

      {recorder.status === "error" && recorder.error && (
        <div role="alert" className="flex items-start gap-3 rounded-card border border-border bg-card p-5 shadow-card">
          <MicOffIcon aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-brand-strong" />
          <div className="flex flex-col gap-1">
            <p className="font-medium">{ERROR_COPY[recorder.error].title}</p>
            <p className="text-sm text-muted-foreground">{ERROR_COPY[recorder.error].body()}</p>
          </div>
        </div>
      )}

      {serviceUnavailable && (
        <div role="alert" className="flex flex-col gap-3 rounded-card border border-border bg-card p-5 shadow-card">
          <p className="flex items-start gap-2 font-medium">
            <CircleAlertIcon aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-brand-strong" />
            Your recording worked, but speech-to-text isn't connected yet.
          </p>
          <p className="text-sm text-muted-foreground">
            The clip stays on this device. Voice translation turns on when the speech API is connected. You can listen
            back to check your microphone, or type instead.
          </p>
          {audioUrl && <audio controls src={audioUrl} className="w-full" aria-label="Your recording" />}
          <Button asChild variant="outline" size="sm" className="self-start">
            <Link href="/">
              <KeyboardIcon data-icon="inline-start" aria-hidden="true" /> Type instead
            </Link>
          </Button>
        </div>
      )}

      {pipeline.isError && !serviceUnavailable && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-card border border-border bg-card p-5 shadow-card">
          <CircleAlertIcon aria-hidden="true" className="size-5 shrink-0 text-brand-strong" />
          <p className="flex-1">{userMessageFor(pipeline.error)}</p>
          {recorder.blob && (
            <Button size="sm" variant="outline" onClick={() => recorder.blob && pipeline.mutate(recorder.blob)}>
              Try again
            </Button>
          )}
        </div>
      )}

      <div ref={barsRef} aria-hidden="true" className="flex h-16 items-center justify-center gap-[3px]">
        {Array.from({ length: BAR_COUNT }, (_, i) => (
          <span
            key={i}
            className={cn("h-full w-[3px] origin-center rounded-full transition-transform duration-75", recording ? "bg-foreground" : "bg-border")}
            style={{ transform: "scaleY(0.08)" }}
          />
        ))}
      </div>

      <p role="status" aria-live="polite" className="text-center text-sm text-muted-foreground">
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
          onClick={toggle}
          disabled={recorder.status === "requesting" || pipeline.isPending}
          aria-label={recording ? "Stop recording" : "Start recording"}
          aria-pressed={recording}
          className={cn(
            "relative flex size-20 items-center justify-center rounded-full bg-brand-strong text-brand-foreground shadow-[0_10px_30px_-8px_var(--brand)] transition-transform outline-none focus-visible:ring-4 focus-visible:ring-ring/40 active:scale-95 disabled:opacity-60",
            recording && "pulse-ring",
          )}
        >
          {recording ? <SquareIcon aria-hidden="true" className="size-7 fill-current" /> : <MicIcon aria-hidden="true" className="size-8" strokeWidth={1.75} />}
        </button>
        <Button asChild variant="outline" size="icon-lg" aria-label="Conversation mode">
          <Link href="/conversation">
            <MessagesSquareIcon aria-hidden="true" />
          </Link>
        </Button>
      </div>

      {speechToText.kind === "unavailable" && !serviceUnavailable && (
        <p className="text-center text-xs text-muted-foreground">
          Speech-to-text connects with the speech API.{" "}
          <Link href="/" className="inline-flex items-center gap-1 font-medium underline underline-offset-4">
            Type a translation <ArrowRightIcon aria-hidden="true" className="size-3" />
          </Link>
        </p>
      )}
    </div>
  );
}

/** Live mode streams speech to the gateway as you talk; demo mode records locally and shows a labelled sample. */
export default function VoicePage() {
  const { gateway } = useServices();
  return gateway ? <LiveVoice gateway={gateway} /> : <RecordedVoice />;
}
