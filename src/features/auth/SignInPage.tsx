import { useState } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { useServices } from "@/app/services";
import { Button } from "@/components/ui/button";
import { AUTH_LINK, AuthLayout, FormAlert, StatusNote } from "@/features/auth/AuthLayout";
import { authErrorMessage, validateEmail, validatePassword } from "@/features/auth/authMessages";
import { Field, PasswordField } from "@/features/auth/fields";
import { useAuthForm } from "@/features/auth/useAuthForm";
import { isDesktopSignInNext } from "@/features/auth/desktopHandoff";
import { linkErrorFrom, nextQuery, safeNext, socialErrorFrom } from "@/features/auth/routes";
import { SocialSignIn } from "@/features/auth/SocialSignIn";
import { rememberedProviderName } from "@/features/auth/socialRedirect";
import { type SessionNotice, useSessionStore } from "@/features/auth/sessionStore";
import { DESKTOP_APP_NAME } from "@/platform/platform";
import { AppError, toAppError } from "@/services/errors";

const NOTICES: Record<SessionNotice, string> = {
  "signed-out": "You're signed out.",
  expired: "Your session ended. Sign in again to continue.",
  deleted: "Your account was deleted.",
  "other-tab": "You signed out in another tab.",
  "password-reset": "Your password was changed. Sign in with the new one.",
  everywhere: "You were signed out on all devices.",
  "two-factor-expired": "Sign-in timed out. Enter your email and password again.",
};

const LINK_EXPIRED = "That link has expired or was already used. Sign in, and if your email isn't confirmed yet we'll send a new link.";

export default function SignInPage() {
  const { auth } = useServices();
  const notice = useSessionStore((s) => s.notice);
  const search = useSearch();
  const linkError = linkErrorFrom(search);
  const [, navigate] = useLocation();
  const [password, setPassword] = useState("");
  const { formRef, errors, formError, pending, submit } = useAuthForm<"email" | "password">();

  const onSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    const email = String(new FormData(event.currentTarget).get("email") ?? "").trim();
    void submit(event, {
      errors: { email: validateEmail(email), password: validatePassword(password) },
      send: async () => {
        const result = await auth.signIn({ email, password });
        if (result.twoFactorRedirect) {
          navigate(`/two-factor${nextQuery(search)}`);
          return;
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
        return authErrorMessage(error);
      },
    });
  };

  const message = socialErrorFrom(search)
    ? `Sign-in with ${rememberedProviderName()} didn't finish. Try again.`
    : linkError
      ? LINK_EXPIRED
      : notice
        ? NOTICES[notice]
        : isDesktopSignInNext(safeNext(search))
          ? `Sign in to continue to ${DESKTOP_APP_NAME}.`
          : null;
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
      {message && <StatusNote className="mb-5">{message}</StatusNote>}
      <SocialSignIn />
      <form ref={formRef} noValidate onSubmit={onSubmit} className="flex flex-col gap-5">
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
        {formError && <FormAlert>{formError}</FormAlert>}
        <Button type="submit" variant="brand" size="lg" disabled={pending}>
          {pending ? "Signing in…" : "Sign in"}
        </Button>
      </form>
    </AuthLayout>
  );
}
