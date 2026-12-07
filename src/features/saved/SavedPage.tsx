import { CopyIcon, PlayIcon, StarIcon, Trash2Icon } from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "wouter";
import { ConfirmButton } from "@/components/ConfirmButton";
import { LangTag } from "@/components/LangTag";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { languageName } from "@/features/languages/languages";
import { type SavedPhrase, useSavedStore } from "@/features/saved/savedStore";
import { useSettingsStore } from "@/features/settings/settingsStore";
import { copyTranslation } from "@/features/translate/copyTranslation";
import { useSpeechVoices } from "@/hooks/useSpeechVoices";
import { findVoice, speak } from "@/services/speech/textToSpeech";

function PhraseRow({ phrase }: { phrase: SavedPhrase }) {
  const remove = useSavedStore((s) => s.remove);
  const rate = useSettingsStore((s) => s.speechRate);
  const voices = useSpeechVoices();
  const voice = findVoice(voices, phrase.target);
  return (
    <li className="flex items-center gap-3 px-4 py-3 md:px-5">
      <Button
        size="icon"
        aria-label={voice ? `Listen to “${phrase.translatedText}”` : "No voice installed for this language"}
        disabled={!voice}
        onClick={() => speak(phrase.translatedText, phrase.target, { voice, rate })}
      >
        <PlayIcon aria-hidden="true" className="fill-current" />
      </Button>
      <div className="min-w-0 flex-1">
        <p lang={phrase.target} className="truncate font-medium">
          {phrase.translatedText}
        </p>
        <p lang={phrase.source} className="truncate text-sm text-muted-foreground">
          {phrase.sourceText}
        </p>
      </div>
      <LangTag code={phrase.target} />
      <Button variant="ghost" size="icon" aria-label="Copy translation" onClick={() => void copyTranslation(phrase.translatedText)}>
        <CopyIcon aria-hidden="true" />
      </Button>
      <Button variant="ghost" size="icon" aria-label="Remove from saved" onClick={() => remove(phrase.id)}>
        <StarIcon aria-hidden="true" className="fill-brand text-brand" />
      </Button>
    </li>
  );
}

export default function SavedPage() {
  const phrases = useSavedStore((s) => s.phrases);
  const clear = useSavedStore((s) => s.clear);
  const [language, setLanguage] = useState("all");
  const languages = useMemo(() => [...new Set(phrases.map((p) => p.target))].sort(), [phrases]);
  const active = languages.includes(language) ? language : "all";
  const visible = active === "all" ? phrases : phrases.filter((p) => p.target === active);

  return (
    <>
      <PageHeader
        title="Saved"
        description={phrases.length > 0 ? `${phrases.length} starred ${phrases.length === 1 ? "phrase" : "phrases"}` : undefined}
        actions={
          <ConfirmButton
            size="icon"
            aria-label="Remove all saved phrases"
            disabled={phrases.length === 0}
            title="Remove all saved phrases?"
            description="Every starred phrase is removed from this device. Your history is not affected."
            confirmLabel="Remove all"
            onConfirm={clear}
          >
            <Trash2Icon aria-hidden="true" />
          </ConfirmButton>
        }
      />

      {phrases.length === 0 ? (
        <Empty className="rounded-card border border-dashed border-border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <StarIcon aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>No saved phrases yet</EmptyTitle>
            <EmptyDescription>Star a translation to keep it here for quick listening and copying.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button asChild>
              <Link href="/">Translate something</Link>
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <>
          {languages.length > 1 && (
            <ToggleGroup
              type="single"
              value={active}
              onValueChange={(v) => v && setLanguage(v)}
              aria-label="Filter by language"
              className="mb-5 flex flex-wrap gap-2"
            >
              <ToggleGroupItem value="all" variant="outline" size="sm">
                All <span className="ml-1 font-mono text-xs opacity-70">{phrases.length}</span>
              </ToggleGroupItem>
              {languages.map((code) => (
                <ToggleGroupItem key={code} value={code} variant="outline" size="sm">
                  {languageName(code)}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          )}
          <ul className="divide-y divide-border overflow-hidden rounded-card border border-border bg-card shadow-card">
            {visible.map((phrase) => (
              <PhraseRow key={phrase.id} phrase={phrase} />
            ))}
          </ul>
        </>
      )}
    </>
  );
}
