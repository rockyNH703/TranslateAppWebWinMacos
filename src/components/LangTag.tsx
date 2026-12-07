import { languageTag } from "@/features/languages/languages";
import { cn } from "@/lib/utils";

interface LangTagProps {
  code: string;
  active?: boolean;
  className?: string;
}

/** Glossa's small Geist Mono language code chip ("EN", "PT"). Decorative: the full name is always nearby. */
export function LangTag({ code, active = false, className }: LangTagProps) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex h-6 min-w-8 shrink-0 items-center justify-center rounded-md px-1.5 font-mono text-[0.6875rem] font-medium tracking-wider",
        active ? "bg-brand-strong text-brand-foreground" : "bg-muted text-muted-foreground",
        className,
      )}
    >
      {languageTag(code)}
    </span>
  );
}
