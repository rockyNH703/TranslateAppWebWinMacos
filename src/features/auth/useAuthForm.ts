import { type FormEvent, useEffect, useRef, useState } from "react";

type FieldErrors<F extends string> = Partial<Record<F, string | null>>;

interface SubmitPlan<F extends string> {
  /** Field problems found before sending; any non-empty one stops the request. */
  errors: FieldErrors<F>;
  send: () => Promise<void>;
  /** The message for a failed request, or null when the failure was handled (e.g. by navigating away). */
  describe: (error: unknown) => string | null;
}

/** Field errors, a form error and a pending flag; moves focus to the first invalid field after a failed check. */
export function useAuthForm<F extends string>() {
  const formRef = useRef<HTMLFormElement>(null);
  const [errors, setErrors] = useState<FieldErrors<F>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    formRef.current?.querySelector<HTMLElement>("[aria-invalid='true']")?.focus();
  }, [errors]);

  async function submit(event: FormEvent, plan: SubmitPlan<F>): Promise<void> {
    event.preventDefault();
    if (pending) return;
    setErrors(plan.errors);
    setFormError(null);
    if (Object.values(plan.errors).some(Boolean)) return;
    setPending(true);
    try {
      await plan.send();
    } catch (error) {
      setFormError(plan.describe(error));
    } finally {
      setPending(false);
    }
  }

  return { formRef, errors, formError, pending, submit };
}

/** Empties one field of a failed form and puts the cursor in it, ready for the next try. */
export function clearField(form: HTMLFormElement, name: string): void {
  const input = form.querySelector<HTMLInputElement>(`input[name="${name}"]`);
  if (!input) return;
  input.value = "";
  input.focus();
}
