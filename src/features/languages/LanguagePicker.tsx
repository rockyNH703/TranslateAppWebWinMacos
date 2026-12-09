import { CheckIcon, SearchIcon, SparklesIcon } from "lucide-react";
import { type KeyboardEvent, useId, useMemo, useState } from "react";
import { LangTag } from "@/components/LangTag";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  getLanguage,
  type Language,
  LANGUAGES,
  languageName,
  POPULAR_CODES,
  searchLanguages,
} from "@/features/languages/languages";
import { useSettingsStore } from "@/features/settings/settingsStore";
import { useSupportedLanguages } from "@/features/languages/useSupportedLanguages";
import { cn } from "@/lib/utils";
import { AUTO_DETECT } from "@/services/translation/types";

export type PickerSide = "source" | "target";

interface LanguagePickerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  side: PickerSide;
  /** When provided, a From/To switch is shown (Glossa's picker) and switching sides calls this. */
  onSideChange?: (side: PickerSide) => void;
  value: string;
  onSelect: (code: string) => void;
  /** Offer "Detect language" (source side only). */
  allowAuto?: boolean;
  otherValue?: string;
}

function Option({ language, selected, onPick }: { language: Language; selected: boolean; onPick: () => void }) {
  return (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      data-option=""
      onClick={onPick}
      className={cn(
        "flex min-h-14 w-full items-center gap-3 px-4 text-left outline-none transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
        selected && "bg-brand-soft hover:bg-brand-soft",
      )}
    >
      <LangTag code={language.code} active={selected} />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{language.name}</span>
        {language.nativeName !== language.name && (
          <span lang={language.code} className={cn("block truncate text-xs", selected ? "text-foreground/80" : "text-muted-foreground")}>
            {language.nativeName}
          </span>
        )}
      </span>
      {selected && <CheckIcon aria-hidden="true" className="size-4 text-brand-strong" />}
    </button>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const id = useId();
  return (
    <div role="group" aria-labelledby={id} className="flex flex-col gap-2">
      {/* A plain label, not a heading: a listbox group may only own options (axe aria-required-children). */}
      <div id={id} className="px-1 text-[0.6875rem] font-black tracking-[0.14em] text-brand-strong uppercase">
        {title}
      </div>
      <div className="divide-y divide-border overflow-hidden rounded-card border-2 border-outline bg-card">{children}</div>
    </div>
  );
}

/** Moves focus between options with the arrow keys, Home and End (the list is a single tab stop's worth of work). */
function onListKeyDown(event: KeyboardEvent<HTMLDivElement>) {
  if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
  const options = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("[data-option]"));
  if (options.length === 0) return;
  event.preventDefault();
  const index = options.indexOf(document.activeElement as HTMLElement);
  const next =
    event.key === "Home" ? 0
    : event.key === "End" ? options.length - 1
    : event.key === "ArrowDown" ? Math.min(options.length - 1, index + 1)
    : Math.max(0, index - 1);
  options[next]?.focus();
}

export function LanguagePicker({
  open,
  onOpenChange,
  side,
  onSideChange,
  value,
  onSelect,
  allowAuto = side === "source",
  otherValue,
}: LanguagePickerProps) {
  const [query, setQuery] = useState("");
  const recentCodes = useSettingsStore((s) => s.recentLanguages);
  const searchId = useId();
  const supported = useSupportedLanguages();
  const available = useMemo(() => (supported ? LANGUAGES.filter((l) => supported.has(l.code)) : LANGUAGES), [supported]);
  const isAvailable = (l: Language | undefined): l is Language => Boolean(l) && (!supported || supported.has(l!.code));
  const results = useMemo(() => searchLanguages(query, available), [query, available]);
  const recent = recentCodes.map(getLanguage).filter(isAvailable);
  const popular = POPULAR_CODES.map(getLanguage).filter(isAvailable);

  const pick = (code: string) => {
    onSelect(code);
    onOpenChange(false);
  };

  const close = (next: boolean) => {
    if (!next) setQuery("");
    onOpenChange(next);
  };

  const renderOptions = (list: readonly Language[]) =>
    list.map((language) => (
      <Option key={language.code} language={language} selected={language.code === value} onPick={() => pick(language.code)} />
    ));

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="flex h-[min(720px,90dvh)] flex-col gap-4 overflow-hidden p-0 sm:max-w-lg">
        <DialogHeader className="px-5 pt-5">
          <DialogTitle className="text-center">Choose language</DialogTitle>
          <DialogDescription className="sr-only">
            Search or pick the language to translate {side === "source" ? "from" : "into"}.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3 px-5">
          {onSideChange && (
            <ToggleGroup
              type="single"
              value={side}
              onValueChange={(next) => next && onSideChange(next as PickerSide)}
              aria-label="Which language to change"
              className="grid w-full grid-cols-2 rounded-md bg-muted p-1"
            >
              <ToggleGroupItem
                value="source"
                className="h-9 rounded-control data-[state=on]:bg-card data-[state=on]:text-foreground data-[state=on]:ring-2 data-[state=on]:ring-outline data-[state=on]:hover:bg-card"
              >
                From <span className="ml-1 truncate text-muted-foreground">{languageName(side === "source" ? value : (otherValue ?? ""))}</span>
              </ToggleGroupItem>
              <ToggleGroupItem
                value="target"
                className="h-9 rounded-control data-[state=on]:bg-card data-[state=on]:text-foreground data-[state=on]:ring-2 data-[state=on]:ring-outline data-[state=on]:hover:bg-card"
              >
                To <span className="ml-1 truncate text-muted-foreground">{languageName(side === "target" ? value : (otherValue ?? ""))}</span>
              </ToggleGroupItem>
            </ToggleGroup>
          )}
          <label htmlFor={searchId} className="relative block">
            <span className="sr-only">Search languages</span>
            <SearchIcon aria-hidden="true" className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
              id={searchId}
              type="search"
              autoComplete="off"
              spellCheck={false}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={`Search ${available.length} languages`}
              className="h-12 w-full rounded-md border-2 border-input bg-card pr-4 pl-11 text-[0.9375rem] outline-none placeholder:text-muted-foreground focus-visible:ring-3 focus-visible:ring-ring"
            />
          </label>
        </div>

        {query.trim() && results.length === 0 ? (
          <p role="status" className="flex-1 px-5 py-10 text-center text-sm text-muted-foreground">
            No languages match “{query.trim()}”.
          </p>
        ) : (
          <div
            role="listbox"
            aria-label={side === "source" ? "Source language" : "Target language"}
            onKeyDown={onListKeyDown}
            className="flex flex-1 flex-col gap-5 overflow-y-auto px-5 pb-5"
          >
            {query.trim() ? (
              <Section title={`${results.length} ${results.length === 1 ? "match" : "matches"}`}>{renderOptions(results)}</Section>
            ) : (
              <>
                {allowAuto && (
                  <Section title="Automatic">
                    <button
                      type="button"
                      role="option"
                      aria-selected={value === AUTO_DETECT}
                      data-option=""
                      onClick={() => pick(AUTO_DETECT)}
                      className={cn(
                        "flex min-h-14 w-full items-center gap-3 px-4 text-left outline-none hover:bg-muted focus-visible:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                        value === AUTO_DETECT && "bg-brand-soft hover:bg-brand-soft",
                      )}
                    >
                      <span className="flex h-6 min-w-8 items-center justify-center rounded-md bg-muted text-muted-foreground">
                        <SparklesIcon aria-hidden="true" className="size-3.5" />
                      </span>
                      <span className="flex-1 font-medium">Detect language</span>
                      {value === AUTO_DETECT && <CheckIcon aria-hidden="true" className="size-4 text-brand-strong" />}
                    </button>
                  </Section>
                )}
                {recent.length > 0 && <Section title="Recent">{renderOptions(recent)}</Section>}
                <Section title="Popular">{renderOptions(popular)}</Section>
                <Section title="All languages">{renderOptions(available)}</Section>
              </>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
