import { ArrowLeftRightIcon, MessagesSquareIcon, MicIcon, MicOffIcon, RotateCcwIcon, SendHorizontalIcon, SquareIcon, Trash2Icon } from "lucide-react";
import { type FormEvent, type KeyboardEvent, useId, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useServices } from "@/app/services";
import { ConfirmButton } from "@/components/ConfirmButton";
import { LangTag } from "@/components/LangTag";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { type Speaker, type Turn, useConversationStore } from "@/features/conversation/conversationStore";
import { useHistoryStore } from "@/features/history/historyStore";
import { LanguagePicker } from "@/features/languages/LanguagePicker";
import { languageName } from "@/features/languages/languages";
import { useSettingsStore } from "@/features/settings/settingsStore";
import { ASR_ERRORS, prewarmLiveSpeech, useAsrSupports } from "@/features/voice/liveSpeech";
import { useRealtimeAsr } from "@/features/voice/useRealtimeAsr";
import { spokenSegments, useSegmentTranslation } from "@/features/voice/useSegmentTranslation";
import { cn } from "@/lib/utils";
import { userMessageFor } from "@/services/errors";

const WHO: Record<Speaker, string> = { me: "You", them: "Them" };
const normalise = (text: string) => text.replace(/\s+/g, " ").trim();

function TurnBubble({ turn, onRetry }: { turn: Turn; onRetry: (turn: Turn) => void }) {
  const mine = turn.speaker === "me";
  return (
    <li className={cn("flex", mine ? "justify-end" : "justify-start")}>
      <div
        className={cn(
          "flex max-w-[85%] flex-col gap-1.5 rounded-[1.25rem] px-4 py-3 md:max-w-[70%]",
          mine ? "border border-border bg-card shadow-card" : "bg-muted",
        )}
      >
        <span className="flex items-center gap-2 text-[0.6875rem] font-medium text-muted-foreground">
          {WHO[turn.speaker]} <LangTag code={turn.from} className="h-5" />
        </span>
        <p lang={turn.from} className="text-[0.9375rem] leading-snug font-medium">
          {turn.text}
        </p>
        {turn.status === "pending" && (
          <>
            <Skeleton aria-hidden="true" className="h-4 w-40" />
            <span className="sr-only">Translating…</span>
          </>
        )}
        {turn.status === "done" && (
          <p lang={turn.to} className="flex items-start gap-2 text-sm text-muted-foreground">
            <span aria-hidden="true" className="mt-1.5 size-2 shrink-0 border-t-2 border-l-2 border-brand" />
            <span>
              <span className="sr-only">{languageName(turn.to)} translation: </span>
              {turn.translation}
            </span>
          </p>
        )}
        {turn.status === "error" && (
          <div className="flex flex-wrap items-center gap-2 text-sm text-brand-strong">
            <span>{turn.error}</span>
            <Button variant="ghost" size="xs" onClick={() => onRetry(turn)}>
              <RotateCcwIcon data-icon="inline-start" aria-hidden="true" /> Retry
            </Button>
          </div>
        )}
      </div>
    </li>
  );
}

export default function ConversationPage() {
  const { translation, gateway } = useServices();
  const { languages, turns } = useConversationStore(useShallow((s) => ({ languages: s.languages, turns: s.turns })));
  const store = useConversationStore.getState();
  const saveHistory = useSettingsStore((s) => s.saveHistory);
  const addHistory = useHistoryStore((s) => s.add);
  const [speaker, setSpeaker] = useState<Speaker>("me");
  const [draft, setDraft] = useState("");
  const [picker, setPicker] = useState<Speaker | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const inputId = useId();

  const finishTurn = (turn: Turn, translated: string) => {
    store.resolveTurn(turn.id, translated);
    if (saveHistory) {
      addHistory({ kind: "conversation", sourceText: turn.text, translatedText: translated, source: turn.from, target: turn.to });
    }
    requestAnimationFrame(() => endRef.current?.scrollIntoView({ block: "end" }));
  };

  /** Translates a turn; `done` reuses the sentences already translated while it was spoken (only the rest is sent). */
  const runTurn = async (turn: Turn, done?: { sourceText: string; text: string; separator: string }) => {
    try {
      const rest = done ? normalise(turn.text).slice(done.sourceText.length).trim() : turn.text;
      const result = rest ? (await translation.translate({ text: rest, source: turn.from, target: turn.to })).text : "";
      finishTurn(turn, done ? [done.text, result].filter(Boolean).join(done.separator) : result);
    } catch (error) {
      store.failTurn(turn.id, userMessageFor(error));
      requestAnimationFrame(() => endRef.current?.scrollIntoView({ block: "end" }));
    }
  };

  /**
   * Typed and spoken turns take the same path: add, translate, then hand the turn to the other person. A spoken turn
   * whose sentences were all translated while it was spoken passes that translation and costs no further request.
   */
  const addTurn = (who: Speaker, text: string, translated?: string, done?: Parameters<typeof runTurn>[1]) => {
    const turn = store.addTurn(who, text);
    if (translated === undefined) void runTurn(turn, done);
    else finishTurn(turn, translated);
    // Face-to-face turns alternate; the switch stays visible to override.
    setSpeaker(who === "me" ? "them" : "me");
  };

  const send = (event?: FormEvent) => {
    event?.preventDefault();
    const text = draft.trim();
    if (!text) return;
    setDraft("");
    addTurn(speaker, text);
  };

  // One recogniser for the page, so only one microphone can be live; it listens in the active speaker's language.
  const [voiceSpeaker, setVoiceSpeaker] = useState<Speaker>(speaker);
  const asr = useRealtimeAsr({
    gateway,
    language: languages[speaker],
    // The turn is added once, with the whole transcript. Sentences already translated in order are reused and only
    // the rest (usually the last words, still being confirmed) is translated: no sentence is paid for twice.
    onDone: (text) => {
      const full = normalise(text);
      if (live.complete && live.sourceText === full) return addTurn(voiceSpeaker, text, live.text);
      const lead = live.lead;
      const reusable = lead.count > 0 && (full === lead.sourceText || full.startsWith(`${lead.sourceText} `));
      addTurn(voiceSpeaker, text, undefined, reusable ? { sourceText: lead.sourceText, text: lead.text, separator: live.separator } : undefined);
    },
  });
  const listening = asr.status === "listening";
  const voiceActive = listening || asr.status === "connecting" || asr.status === "finishing";
  // While the speaker talks (languages are locked meanwhile), each confirmed sentence is translated ahead of the turn.
  const live = useSegmentTranslation(voiceActive ? spokenSegments(asr) : [], languages[voiceSpeaker], languages[voiceSpeaker === "me" ? "them" : "me"]);
  const asrSupported = useAsrSupports(languages[speaker]);
  const voiceText = [...asr.finals, asr.partial].filter(Boolean).join(" ");
  let voiceStatus = "";
  if (asr.status === "connecting") voiceStatus = "Starting the microphone…";
  else if (listening) voiceStatus = `Listening in ${languageName(languages[speaker])}. Tap stop when ${speaker === "me" ? "you're" : "they're"} done.`;
  else if (asr.status === "finishing") voiceStatus = "Finishing the last words…";

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) send(event);
  };

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5">
      <PageHeader
        title="Conversation"
        description="Take turns. Each message is translated for the other person."
        actions={
          <ConfirmButton
            size="icon"
            aria-label="Clear conversation"
            disabled={turns.length === 0}
            title="Clear this conversation?"
            description="The messages on screen are removed. Anything already saved to history stays there."
            confirmLabel="Clear"
            onConfirm={store.clear}
          >
            <Trash2Icon aria-hidden="true" />
          </ConfirmButton>
        }
      />

      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
        {(["me", "them"] as const).map((who, index) => (
          <button
            key={who}
            type="button"
            onClick={() => setPicker(who)}
            disabled={voiceActive}
            className={cn(
              "flex min-w-0 items-center gap-3 rounded-2xl border border-border bg-card px-4 py-3 text-left shadow-card hover:bg-muted disabled:opacity-60",
              index === 1 && "col-start-3",
            )}
          >
            <LangTag code={languages[who]} active={who === speaker} />
            <span className="min-w-0">
              {/* The accessible name is the visible words plus screen-reader-only context (WCAG 2.5.3 label in name). */}
              <span className="block text-xs text-muted-foreground">{WHO[who]}</span>{" "}
              <span className="block truncate font-medium">{languageName(languages[who])}</span>
              <span className="sr-only">, change language</span>
            </span>
          </button>
        ))}
        <Button size="icon" aria-label="Swap the two languages" onClick={store.swapLanguages} disabled={voiceActive} className="col-start-2 row-start-1">
          <ArrowLeftRightIcon aria-hidden="true" />
        </Button>
      </div>

      {turns.length === 0 ? (
        <Empty className="rounded-card border border-dashed border-border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <MessagesSquareIcon aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>Start a conversation</EmptyTitle>
            <EmptyDescription>
              {gateway ? "Type or speak" : "Type"} what each person says. The speaker switches after every message, and you can change it any time.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ol aria-label="Conversation" aria-live="polite" className="flex flex-col gap-3">
          {turns.map((turn) => (
            <TurnBubble key={turn.id} turn={turn} onRetry={(t) => store.retryTurn(t.id) && void runTurn(t)} />
          ))}
        </ol>
      )}
      <div ref={endRef} />

      <form
        onSubmit={send}
        className="sticky bottom-24 flex flex-col gap-3 rounded-card border border-border bg-card p-3 shadow-card md:bottom-6"
      >
        <ToggleGroup
          type="single"
          value={speaker}
          onValueChange={(v) => v && setSpeaker(v as Speaker)}
          disabled={voiceActive}
          aria-label="Who is speaking"
          className="flex gap-1 self-start rounded-full bg-muted p-1"
        >
          {(["me", "them"] as const).map((who) => (
            <ToggleGroupItem key={who} value={who} size="sm">
              {WHO[who]} · {languageName(languages[who])}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        {voiceActive && (
          <p aria-live="polite" lang={languages[speaker]} className="px-1 text-[0.9375rem] leading-snug font-medium">
            {voiceText ? (
              <>
                {asr.finals.join(" ")} <span className="text-muted-foreground">{asr.partial}</span>
              </>
            ) : (
              <span className="font-normal text-muted-foreground">{voiceStatus}</span>
            )}
          </p>
        )}
        {asr.status === "error" && asr.error && (
          <div role="alert" className="flex items-start gap-2 px-1 text-sm">
            <MicOffIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-brand-strong" />
            <p>
              <span className="font-medium">{ASR_ERRORS[asr.error].title}.</span>{" "}
              <span className="text-muted-foreground">{ASR_ERRORS[asr.error].body}</span>
            </p>
          </div>
        )}
        {gateway && !asrSupported && !voiceActive && (
          <p className="px-1 text-xs text-muted-foreground">
            Live speech isn't available in {languageName(languages[speaker])} yet. Type this message instead.
          </p>
        )}
        <div className="flex items-end gap-2">
          <label htmlFor={inputId} className="sr-only">
            Message from {WHO[speaker].toLowerCase()} in {languageName(languages[speaker])}
          </label>
          <textarea
            id={inputId}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={onKeyDown}
            rows={1}
            maxLength={1000}
            lang={languages[speaker]}
            placeholder={`${speaker === "me" ? "You say" : "They say"}, in ${languageName(languages[speaker])}`}
            className="max-h-40 min-h-11 flex-1 resize-none rounded-2xl bg-muted px-4 py-2.5 outline-none field-sizing-content placeholder:text-muted-foreground focus-visible:ring-3 focus-visible:ring-ring/40"
          />
          {gateway ? (
            <Button
              type="button"
              variant={listening ? "brand" : "outline"}
              size="icon"
              disabled={asr.status === "connecting" || asr.status === "finishing" || (!asrSupported && !listening)}
              aria-label={listening ? "Stop and translate" : `Speak as ${WHO[speaker].toLowerCase()} in ${languageName(languages[speaker])}`}
              aria-pressed={listening}
              onPointerEnter={() => prewarmLiveSpeech(gateway)}
              onPointerDown={() => prewarmLiveSpeech(gateway)}
              onFocus={() => prewarmLiveSpeech(gateway)}
              onClick={() => {
                if (listening) return asr.stop();
                setVoiceSpeaker(speaker);
                asr.start();
              }}
              className={cn(listening && "pulse-ring")}
            >
              {listening ? <SquareIcon aria-hidden="true" className="fill-current" /> : <MicIcon aria-hidden="true" />}
            </Button>
          ) : (
            <Tooltip>
              <TooltipTrigger asChild>
                <span>
                  <Button type="button" variant="outline" size="icon" disabled aria-label="Speak a message (needs the speech API)">
                    <MicIcon aria-hidden="true" />
                  </Button>
                </span>
              </TooltipTrigger>
              <TooltipContent>Voice turns arrive with the speech API</TooltipContent>
            </Tooltip>
          )}
          <Button type="submit" size="icon" aria-label="Send and translate" disabled={!draft.trim()}>
            <SendHorizontalIcon aria-hidden="true" />
          </Button>
        </div>
      </form>

      <LanguagePicker
        open={picker !== null}
        onOpenChange={(open) => !open && setPicker(null)}
        side="target"
        allowAuto={false}
        value={picker ? languages[picker] : "en"}
        onSelect={(code) => picker && store.setLanguage(picker, code)}
      />
    </div>
  );
}
