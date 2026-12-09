import { useState } from "react";
import { Link } from "wouter";
import { useServices } from "@/app/services";
import { Button } from "@/components/ui/button";
import { AUTH_LINK, AuthLayout, FormAlert, StatusNote } from "@/features/auth/AuthLayout";
import { authErrorMessage, validateEmail } from "@/features/auth/authMessages";
import { CaptchaSlot, Field } from "@/features/auth/fields";
import { useAuthForm } from "@/features/auth/useAuthForm";
import { useCaptcha } from "@/features/auth/useCaptcha";

export default function ForgotPasswordPage() {
  const { auth } = useServices();
  const { formRef, errors, formError, pending, submit } = useAuthForm<"email">();
  const { containerRef, siteKey, failed, check: captchaCheck, token: captchaToken, reset: resetCaptcha } = useCaptcha();
  const [sentTo, setSentTo] = useState<string | null>(null);

  const onSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    const email = String(new FormData(event.currentTarget).get("email") ?? "").trim();
    void submit(event, {
      errors: { email: validateEmail(email) },
      precheck: captchaCheck,
      send: async () => {
        try {
          await auth.requestPasswordReset(email, captchaToken());
        } finally {
          resetCaptcha();
        }
        setSentTo(email);
      },
      describe: (error) => authErrorMessage(error, "forgot"),
    });
  };

  return (
    <AuthLayout
      title="Reset your password"
      description="Enter the email of your account and we'll send a link to choose a new password."
      footer={
        <Link href="/sign-in" className={AUTH_LINK}>
          Back to sign in
        </Link>
      }
    >
      {/* The same answer for every address, so this screen never tells whether an account exists. */}
      <StatusNote className={sentTo ? "mb-5" : undefined}>
        {sentTo &&
          `If an account exists for ${sentTo}, we sent a link to reset its password. It can take a minute to arrive; check your spam folder too.`}
      </StatusNote>
      <form ref={formRef} noValidate onSubmit={onSubmit} className="flex flex-col gap-5">
        <Field label="Email" name="email" type="email" autoComplete="email" inputMode="email" spellCheck={false} error={errors.email} />
        <CaptchaSlot containerRef={containerRef} siteKey={siteKey} failed={failed} />
        {formError && <FormAlert>{formError}</FormAlert>}
        <Button type="submit" variant="brand" size="lg" disabled={pending}>
          {pending ? "Sending…" : sentTo ? "Send another link" : "Send reset link"}
        </Button>
      </form>
    </AuthLayout>
  );
}
