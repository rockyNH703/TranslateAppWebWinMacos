import { CircleAlertIcon, InfoIcon } from "lucide-react";
import { type ReactNode, useEffect, useId } from "react";
import { BrandMark } from "@/components/BrandMark";
import { DemoNotice } from "@/components/DemoNotice";
import { UpdateNotice } from "@/components/UpdateNotice";
import { APP_NAME } from "@/config/env";
import { cn } from "@/lib/utils";

interface AuthLayoutProps {
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  /** Links under the card, e.g. "New to Verba? Create an account". */
  footer?: ReactNode;
}

/** Signed-out screens: the brand, one outlined card with the task, and the way to the neighbouring screens. */
export function AuthLayout({ title, description, children, footer }: AuthLayoutProps) {
  const headingId = useId();
  useEffect(() => {
    document.title = `${title} · ${APP_NAME}`;
  }, [title]);

  return (
    <div className="flex min-h-dvh flex-col">
      {/* The brand stays in the page's top-left corner (sticky, on the page colour), the task card centred below. */}
      <header className="sticky top-0 z-10 flex w-full items-center justify-between gap-3 bg-background px-4 py-4 sm:px-6 sm:py-5 lg:px-8">
        <BrandMark />
        <DemoNotice />
      </header>
      <main id="main" tabIndex={-1} className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 pt-4 pb-10 outline-none sm:px-0 sm:pb-14">
        <UpdateNotice className="mb-4" />
        <section aria-labelledby={headingId} className="rounded-card border-2 border-outline bg-card p-5 shadow-card sm:p-8">
          <h1 id={headingId} className="font-heading text-[1.75rem] leading-tight font-black tracking-[-0.02em] text-balance">
            {title}
          </h1>
          {description && <div className="mt-2 text-pretty text-muted-foreground">{description}</div>}
          {children && <div className="mt-6">{children}</div>}
        </section>
        {footer && <div className="mt-6 flex flex-col items-center gap-2 text-center text-sm">{footer}</div>}
      </main>
    </div>
  );
}

/** A form-level problem: announced at once, explains what went wrong and what to do. */
export function FormAlert({ children }: { children: ReactNode }) {
  return (
    <div role="alert" className="flex items-start gap-2.5 rounded-md border-2 border-destructive bg-card px-3 py-2.5 text-sm font-bold">
      <CircleAlertIcon aria-hidden="true" className="mt-px size-[18px] shrink-0 text-destructive" strokeWidth={1.75} />
      <span>{children}</span>
    </div>
  );
}

/** A calm status line (signed out, link sent, …), read out politely. Keep it mounted and change its text. */
export function StatusNote({ children, className }: { children?: ReactNode; className?: string }) {
  return (
    <div role="status" className={cn(children && "flex items-start gap-2.5 rounded-md bg-muted px-3 py-2.5 text-sm", className)}>
      {children && (
        <>
          <InfoIcon aria-hidden="true" className="mt-px size-[18px] shrink-0" strokeWidth={1.75} />
          <span>{children}</span>
        </>
      )}
    </div>
  );
}

/** Text links between the auth screens: blue and underlined, so they never rely on colour alone. */
export const AUTH_LINK =
  "rounded-sm font-bold text-select-text underline underline-offset-4 outline-none hover:decoration-2 focus-visible:ring-3 focus-visible:ring-ring";
