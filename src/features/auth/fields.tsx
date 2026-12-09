import { CircleAlertIcon, EyeIcon, EyeOffIcon } from "lucide-react";
import { type ComponentProps, type ReactNode, type RefObject, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { CAPTCHA_LOAD_FAILED } from "@/features/auth/useCaptcha";
import { cn } from "@/lib/utils";

interface FieldProps extends ComponentProps<"input"> {
  label: string;
  /** Shown under the input and read with it, e.g. the password rule. */
  hint?: string;
  error?: string | null;
  /** Something placed on the label's line, e.g. a "Forgot password?" link. */
  labelAside?: ReactNode;
  trailing?: ReactNode;
}

/** A labelled input whose hint and error are part of its accessible description. */
export function Field({ label, hint, error, labelAside, trailing, id, className, ...input }: FieldProps) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const hintId = `${inputId}-hint`;
  const errorId = `${inputId}-error`;
  const describedBy = [hint && hintId, error && errorId].filter(Boolean).join(" ") || undefined;
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <label htmlFor={inputId} className="text-sm font-bold">
          {label}
        </label>
        {labelAside}
      </div>
      <div className="relative">
        <input
          id={inputId}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={cn(
            "h-11 w-full rounded-md border-2 border-input bg-card px-3 text-base outline-none placeholder:text-muted-foreground focus-visible:ring-3 focus-visible:ring-ring aria-invalid:border-destructive",
            trailing && "pr-12",
          )}
          {...input}
        />
        {trailing && <div className="absolute inset-y-0 right-0.5 flex items-center">{trailing}</div>}
      </div>
      {hint && (
        <p id={hintId} className="text-sm text-muted-foreground">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className="flex items-start gap-1.5 text-sm font-bold text-destructive">
          <CircleAlertIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" strokeWidth={1.75} />
          {error}
        </p>
      )}
    </div>
  );
}

/** A password input with a show/hide toggle (a pressed-state button, so its name stays the same). */
export function PasswordField(props: Omit<FieldProps, "type" | "trailing">) {
  const [visible, setVisible] = useState(false);
  return (
    <Field
      {...props}
      type={visible ? "text" : "password"}
      spellCheck={false}
      autoCapitalize="none"
      trailing={
        <Button type="button" variant="ghost" size="icon" aria-label="Show password" aria-pressed={visible} onClick={() => setVisible((v) => !v)}>
          {visible ? <EyeOffIcon aria-hidden="true" /> : <EyeIcon aria-hidden="true" />}
        </Button>
      }
    />
  );
}

interface CaptchaSlotProps {
  containerRef: RefObject<HTMLDivElement | null>;
  siteKey: string;
  failed: boolean;
}

/** Where the Turnstile widget appears (nothing in demo mode, where no site key is configured). */
export function CaptchaSlot({ containerRef, siteKey, failed }: CaptchaSlotProps) {
  if (!siteKey) return null;
  return (
    <div className="flex flex-col gap-1.5">
      <div ref={containerRef} className="min-h-[65px]" />
      {failed && <p className="text-sm font-bold text-destructive">{CAPTCHA_LOAD_FAILED}</p>}
    </div>
  );
}
