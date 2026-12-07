import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface InkCardProps {
  label: ReactNode;
  badge?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  className?: string;
  "aria-label"?: string;
}

/** The one deep ink card per screen that carries the translation, introduced by a vermilion corner bracket. */
export function InkCard({ label, badge, footer, children, className, ...rest }: InkCardProps) {
  return (
    <section
      aria-label={rest["aria-label"]}
      className={cn("flex flex-col gap-4 rounded-card bg-ink p-5 text-ink-foreground shadow-ink md:p-6", className)}
    >
      <header className="flex min-h-7 items-center justify-between gap-3">
        <span className="flex min-w-0 items-center gap-2 text-sm text-ink-muted">
          <span aria-hidden="true" className="size-2.5 shrink-0 border-t-2 border-l-2 border-brand" />
          <span className="truncate">{label}</span>
        </span>
        {badge}
      </header>
      <div className="flex-1">{children}</div>
      {footer && <footer className="flex flex-wrap items-center gap-1">{footer}</footer>}
    </section>
  );
}
