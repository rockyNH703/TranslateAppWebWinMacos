import { useState } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { useServices } from "@/app/services";
import { Button } from "@/components/ui/button";
import { AUTH_LINK, AuthLayout, FormAlert, StatusNote } from "@/features/auth/AuthLayout";
import { authErrorMessage, validateEmail, validatePassword } from "@/features/auth/authMessages";
import { CaptchaSlot, Field, PasswordField } from "@/features/auth/fields";
import { useAuthForm } from "@/features/auth/useAuthForm";
import { linkErrorFrom } from "@/features/auth/routes";
import { type SessionNotice, useSessionStore } from "@/features/auth/sessionStore";
import { useCaptcha } from "@/features/auth/useCaptcha";
import { AppError, toAppError } from "@/services/errors";

const NOTICES: Record<SessionNotice, string> = {
  "signed-out": "You're signed out.",
  expired: "Your session ended. Sign in again to continue.",
  deleted: "Your account was deleted.",
  "other-tab": "You signed out in another tab.",
  "password-reset": "Your password was changed. Sign in with the new one.",
};

const LINK_EXPIRED = "That link has expired or was already used. Sign in, and if your email isn't confirmed yet we'll send a new link.";

export default function SignInPage() {
  const { auth } = useServices();
  const notice = useSessionStore((s) => s.notice);
  const linkError = linkErrorFrom(useSearch());
  const [, navigate] = useLocation();
  const [password, setPassword] = useState("");
  const { formRef, errors, formError, pending, submit } = useAuthForm<"email" | "password">();
  const { containerRef, siteKey, failed, check: captchaCheck, token: captchaToken, reset: resetCaptcha } = useCaptcha();

  const onSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    const email = String(new FormData(event.currentTarget).get("email") ?? "").trim();
    void submit(event, {
      errors: { email: validateEmail(email), password: validatePassword(password) },
      precheck: captchaCheck,
      send: async () => {
        try {
          await auth.signIn({ email, password }, captchaToken());
        } finally {
          resetCaptcha();
        }
        const user = await auth.getSession();
        if (!user) throw new AppError("permission-denied", "No session after sign-in.", { code: "SESSION_NOT_STORED" });
        useSessionStore.getState().signedIn(user); // the guard then opens the screen the user asked for
      },
      describe: (error) => {
        setPassword("");
        if (toAppError(error).code === "EMAIL_NOT_VERIFIED") {
          useSessionStore.getState().awaitConfirmation(email, true);
          navigate("/check-email");
          return null;
        }
        return authErrorMessage(error, "sign-in");
      },
    });
  };

  const message = linkError ? LINK_EXPIRED : notice ? NOTICES[notice] : null;
  return (
    <AuthLayout
      title="Sign in"
      description="Sign in to translate. Verba never stores what you translate."
      footer={
        <p>
          New to Verba?{" "}
          <Link href="/sign-up" className={AUTH_LINK}>
            Create an account
          </Link>
        </p>
      }
    >
      <form ref={formRef} noValidate onSubmit={onSubmit} className="flex flex-col gap-5">
        {message && <StatusNote>{message}</StatusNote>}
        <Field label="Email" name="email" type="email" autoComplete="email" inputMode="email" spellCheck={false} error={errors.email} />
        <PasswordField
          label="Password"
          name="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={errors.password}
          labelAside={
            <Link href="/forgot-password" className={`${AUTH_LINK} text-sm`}>
              Forgot password?
            </Link>
          }
        />
        <CaptchaSlot containerRef={containerRef} siteKey={siteKey} failed={failed} />
        {formError && <FormAlert>{formError}</FormAlert>}
        <Button type="submit" variant="brand" size="lg" disabled={pending}>
          {pending ? "Signing in…" : "Sign in"}
        </Button>
      </form>
    </AuthLayout>
  );
}
