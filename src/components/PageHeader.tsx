import { type ReactNode, useEffect } from "react";
import { APP_NAME } from "@/config/env";
import { cn } from "@/lib/utils";

interface PageHeaderProps {
  title: string;
  description?: string;
  actions?: ReactNode;
  /** Visually hide the title (it still names the page for assistive tech and the window title). */
  hideTitle?: boolean;
  className?: string;
}

export function PageHeader({ title, description, actions, hideTitle = false, className }: PageHeaderProps) {
  useEffect(() => {
    document.title = title === "Translate" ? APP_NAME : `${title} · ${APP_NAME}`;
  }, [title]);

  return (
    <header className={cn("mb-5 flex flex-wrap items-end justify-between gap-3", hideTitle && "mb-0", className)}>
      <div className={cn("min-w-0", hideTitle && "sr-only")}>
        <h1 className="font-heading text-[2rem] leading-tight font-black tracking-[-0.02em] md:text-[2.25rem]">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </header>
  );
}
