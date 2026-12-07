import { ArrowLeftRightIcon } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { LangTag } from "@/components/LangTag";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { PickerSide } from "@/features/languages/LanguagePicker";
import { languageName } from "@/features/languages/languages";
import { useSettingsStore } from "@/features/settings/settingsStore";
import { cn } from "@/lib/utils";
import { AUTO_DETECT } from "@/services/translation/types";

// The picker (dialog, search, full language list) is not needed for first paint, so it loads on first open.
const LanguagePicker = lazy(() => import("@/features/languages/LanguagePicker").then((m) => ({ default: m.LanguagePicker })));

interface LanguageBarProps {
  onSwap: () => void;
  /** Detected source language, shown as a hint when the source is "Detect language". */
  detected?: string;
  className?: string;
}

/** Glossa's 56px white language pill with the 40px ink swap circle. */
export function LanguageBar({ onSwap, detected, className }: LanguageBarProps) {
  const { source, target, setSource, setTarget } = useSettingsStore(
    useShallow((s) => ({
      source: s.sourceLanguage,
      target: s.targetLanguage,
      setSource: s.setSourceLanguage,
      setTarget: s.setTargetLanguage,
    })),
  );
  const [picker, setPickerState] = useState<PickerSide | null>(null);
  const [pickerLoaded, setPickerLoaded] = useState(false);
  const setPicker = (side: PickerSide | null) => {
    if (side) setPickerLoaded(true);
    setPickerState(side);
  };
  const [turns, setTurns] = useState(0);
  const canSwap = source !== AUTO_DETECT || Boolean(detected);

  const sourceLabel = source === AUTO_DETECT ? (detected ? `${languageName(detected)} (detected)` : "Detect language") : languageName(source);

  return (
    <div
      className={cn(
        "mx-auto grid h-14 w-full max-w-2xl grid-cols-[1fr_auto_1fr] items-center gap-1 rounded-full border border-border bg-card p-1.5 shadow-card",
        className,
      )}
    >
      <button
        type="button"
        onClick={() => setPicker("source")}
        aria-label={`Translate from: ${sourceLabel}. Change language`}
        className="flex h-full min-w-0 items-center justify-center gap-2 rounded-full px-3 font-medium transition-colors hover:bg-muted"
      >
        <span className="truncate">{source === AUTO_DETECT ? (detected ? languageName(detected) : "Detect language") : languageName(source)}</span>
        <LangTag code={source === AUTO_DETECT && detected ? detected : source} />
      </button>

      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={() => {
              setTurns((n) => n + 1);
              onSwap();
            }}
            disabled={!canSwap}
            aria-label="Swap languages"
            className="flex size-10 items-center justify-center rounded-full bg-primary text-primary-foreground transition-[background-color,opacity] hover:bg-primary/85 disabled:opacity-40"
          >
            <ArrowLeftRightIcon
              aria-hidden="true"
              className="size-[18px] transition-transform duration-300 ease-out"
              strokeWidth={1.75}
              style={{ transform: `rotate(${turns * 180}deg)` }}
            />
          </button>
        </TooltipTrigger>
        <TooltipContent>{canSwap ? "Swap languages" : "Type something first so the language can be detected"}</TooltipContent>
      </Tooltip>

      <button
        type="button"
        onClick={() => setPicker("target")}
        aria-label={`Translate into: ${languageName(target)}. Change language`}
        className="flex h-full min-w-0 items-center justify-center gap-2 rounded-full px-3 font-medium transition-colors hover:bg-muted"
      >
        <span className="truncate">{languageName(target)}</span>
        <LangTag code={target} />
      </button>

      {pickerLoaded && (
        <Suspense fallback={null}>
          <LanguagePicker
            open={picker !== null}
            onOpenChange={(open) => !open && setPicker(null)}
            side={picker ?? "source"}
            onSideChange={setPicker}
            value={picker === "target" ? target : source}
            otherValue={picker === "target" ? source : target}
            allowAuto={picker !== "target"}
            onSelect={(code) => (picker === "target" ? setTarget(code) : setSource(code))}
          />
        </Suspense>
      )}
    </div>
  );
}
