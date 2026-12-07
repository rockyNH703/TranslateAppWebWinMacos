import { FlaskConicalIcon } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { env } from "@/config/env";
import { cn } from "@/lib/utils";

interface DemoNoticeProps {
  tone?: "light" | "ink";
  className?: string;
}

/** Shown wherever results come from the built-in demo adapters, so sample output is never mistaken for real. */
export function DemoNotice({ tone = "light", className }: DemoNoticeProps) {
  if (env.apiMode !== "mock") return null;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          className={cn(
            "inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium",
            tone === "ink" ? "bg-ink-raised text-ink-foreground" : "bg-brand-soft text-brand-strong",
            className,
          )}
        >
          <FlaskConicalIcon aria-hidden="true" className="size-3.5" />
          Demo mode
        </button>
      </TooltipTrigger>
      <TooltipContent className="max-w-64 text-pretty">
        Translations come from a small built-in sample set until the translation API is connected. Other text is
        returned marked with the target language code.
      </TooltipContent>
    </Tooltip>
  );
}
