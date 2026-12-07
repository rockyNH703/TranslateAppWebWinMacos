import { HistoryIcon, MessagesSquareIcon, MicIcon, SearchIcon, StarIcon, Trash2Icon, TypeIcon, XIcon } from "lucide-react";
import { useDeferredValue, useMemo, useState } from "react";
import { Link, useLocation } from "wouter";
import { ConfirmButton } from "@/components/ConfirmButton";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { type HistoryEntry, type HistoryKind, useHistoryStore } from "@/features/history/historyStore";
import { languageTag } from "@/features/languages/languages";
import { phraseKey, useSavedStore } from "@/features/saved/savedStore";
import { useSettingsStore } from "@/features/settings/settingsStore";
import { useTranslatorStore } from "@/features/translate/translatorStore";
import { cn } from "@/lib/utils";
import { groupByDay, timeLabel } from "@/lib/time";

type Filter = "all" | HistoryKind;

const KIND_ICON = { text: TypeIcon, voice: MicIcon, conversation: MessagesSquareIcon } as const;

function matchesQuery(entry: HistoryEntry, query: string): boolean {
  if (!query) return true;
  const q = query.toLowerCase();
  return entry.sourceText.toLowerCase().includes(q) || entry.translatedText.toLowerCase().includes(q);
}

function Row({ entry, saved }: { entry: HistoryEntry; saved: boolean }) {
  const remove = useHistoryStore((s) => s.remove);
  const toggleSaved = useSavedStore((s) => s.toggle);
  const replaceInput = useTranslatorStore((s) => s.replaceInput);
  const setSource = useSettingsStore((s) => s.setSourceLanguage);
  const setTarget = useSettingsStore((s) => s.setTargetLanguage);
  const [, navigate] = useLocation();
  const Icon = KIND_ICON[entry.kind];

  const open = () => {
    setSource(entry.source);
    setTarget(entry.target);
    replaceInput(entry.sourceText);
    navigate("/");
  };

  return (
    <li className="flex items-center gap-3 px-4 py-3 md:px-5">
      <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground">
        <Icon className="size-[18px]" strokeWidth={1.75} />
      </span>
      <button
        type="button"
        onClick={open}
        className="min-w-0 flex-1 rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
        aria-label={`Open “${entry.sourceText}” in the translator`}
      >
        <span className="block font-mono text-[0.6875rem] text-muted-foreground">
          {languageTag(entry.source)} to {languageTag(entry.target)}, {timeLabel(entry.createdAt)}
        </span>
        <span lang={entry.source} className="block truncate font-medium">
          {entry.sourceText}
        </span>
        <span lang={entry.target} className="block truncate text-sm text-muted-foreground">
          {entry.translatedText}
        </span>
      </button>
      <Button
        variant="ghost"
        size="icon"
        aria-label={saved ? "Remove from saved" : "Save phrase"}
        aria-pressed={saved}
        onClick={() => toggleSaved(entry)}
      >
        <StarIcon aria-hidden="true" className={cn(saved && "fill-brand text-brand")} />
      </Button>
      <Button variant="ghost" size="icon" aria-label="Delete from history" onClick={() => remove(entry.id)}>
        <XIcon aria-hidden="true" />
      </Button>
    </li>
  );
}

export default function HistoryPage() {
  const entries = useHistoryStore((s) => s.entries);
  const clear = useHistoryStore((s) => s.clear);
  const phrases = useSavedStore((s) => s.phrases);
  const saveHistory = useSettingsStore((s) => s.saveHistory);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const deferredQuery = useDeferredValue(query.trim());

  const savedKeys = useMemo(() => new Set(phrases.map(phraseKey)), [phrases]);
  const visible = useMemo(
    () => entries.filter((e) => (filter === "all" || e.kind === filter) && matchesQuery(e, deferredQuery)),
    [entries, filter, deferredQuery],
  );
  const groups = useMemo(() => groupByDay(visible, (e) => e.createdAt), [visible]);

  return (
    <>
      <PageHeader
        title="History"
        actions={
          <ConfirmButton
            size="icon"
            aria-label="Clear history"
            disabled={entries.length === 0}
            title="Clear all history?"
            description="This removes every translation from this device. Saved phrases are kept."
            confirmLabel="Clear history"
            onConfirm={clear}
          >
            <Trash2Icon aria-hidden="true" />
          </ConfirmButton>
        }
      />

      {!saveHistory && (
        <p role="status" className="mb-4 rounded-2xl bg-muted px-4 py-3 text-sm">
          History is turned off, so new translations aren't recorded.{" "}
          <Link href="/settings" className="font-medium underline underline-offset-4">
            Change in Settings
          </Link>
        </p>
      )}

      {entries.length === 0 ? (
        <Empty className="rounded-card border border-dashed border-border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <HistoryIcon aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>No translations yet</EmptyTitle>
            <EmptyDescription>Everything you translate shows up here, newest first, on this device only.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button asChild>
              <Link href="/">Start translating</Link>
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <>
          <div className="mb-5 flex flex-col gap-3 md:flex-row md:items-center">
            <label className="relative block md:w-80">
              <span className="sr-only">Search history</span>
              <SearchIcon aria-hidden="true" className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-muted-foreground" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search history"
                className="h-11 w-full rounded-full border border-border bg-card pr-4 pl-11 outline-none placeholder:text-muted-foreground focus-visible:ring-3 focus-visible:ring-ring/40"
              />
            </label>
            <ToggleGroup
              type="single"
              value={filter}
              onValueChange={(v) => v && setFilter(v as Filter)}
              aria-label="Filter by type"
              className="flex flex-wrap gap-2"
            >
              {(["all", "text", "voice", "conversation"] as const).map((value) => (
                <ToggleGroupItem key={value} value={value} variant="outline" size="sm" className="capitalize">
                  {value}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>

          {groups.length === 0 ? (
            <p role="status" className="py-10 text-center text-muted-foreground">
              Nothing matches “{deferredQuery || filter}”.
            </p>
          ) : (
            <div className="flex flex-col gap-6">
              {groups.map((group) => (
                <section key={group.label} aria-label={group.label}>
                  <h2 className="mb-2 px-1 text-[0.6875rem] font-semibold tracking-[0.12em] text-muted-foreground uppercase">
                    {group.label}
                  </h2>
                  <ul className="divide-y divide-border overflow-hidden rounded-card border border-border bg-card shadow-card">
                    {group.items.map((entry) => (
                      <Row key={entry.id} entry={entry} saved={savedKeys.has(phraseKey(entry))} />
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </>
      )}
    </>
  );
}
