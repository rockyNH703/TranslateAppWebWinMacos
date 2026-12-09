import { useEffect, useState } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { useServices } from "@/app/services";
import { Button } from "@/components/ui/button";
import { AUTH_LINK, AuthLayout, FormAlert } from "@/features/auth/AuthLayout";
import { authErrorMessage, validateNewPassword } from "@/features/auth/authMessages";
import { PasswordField } from "@/features/auth/fields";
import { useAuthForm } from "@/features/auth/useAuthForm";
import { SIGN_IN_PATH } from "@/features/auth/routes";
import { useSessionStore } from "@/features/auth/sessionStore";
import { PASSWORD_MIN } from "@/services/auth/types";
import { toAppError } from "@/services/errors";

const PATH = "/reset-password";

export default function ResetPasswordPage() {
  const { auth } = useServices();
  const search = useSearch();
  const [, navigate] = useLocation();
  // Read once, then dropped from the address bar so the token is not left in history or shown on screen.
  const [token] = useState(() => new URLSearchParams(search).get("token") ?? "");
  const [expired, setExpired] = useState(() => !token || new URLSearchParams(search).has("error"));
  const { formRef, errors, formError, pending, submit } = useAuthForm<"password">();

  useEffect(() => {
    if (search) navigate(PATH, { replace: true });
  }, [navigate, search]);

  const backToSignIn = (
    <Link href={SIGN_IN_PATH} className={AUTH_LINK}>
      Back to sign in
    </Link>
  );

  if (expired) {
    return (
      <AuthLayout
        title="This link has expired"
        description="Reset links work once and expire after a while. Request a new one and open the newest email."
        footer={backToSignIn}
      >
        <Button asChild variant="brand" size="lg" className="w-full">
          <Link href="/forgot-password">Request a new link</Link>
        </Button>
      </AuthLayout>
    );
  }

  const onSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    const password = String(new FormData(event.currentTarget).get("password") ?? "");
    void submit(event, {
      errors: { password: validateNewPassword(password) },
      send: async () => {
        await auth.resetPassword(password, token);
        useSessionStore.getState().setNotice("password-reset");
        navigate(SIGN_IN_PATH, { replace: true });
      },
      describe: (error) => {
        if (toAppError(error).code === "INVALID_TOKEN") {
          setExpired(true);
          return null;
        }
        return authErrorMessage(error, "reset");
      },
    });
  };

  return (
    <AuthLayout title="Choose a new password" description="After this, you're signed out everywhere; sign in with the new password." footer={backToSignIn}>
      <form ref={formRef} noValidate onSubmit={onSubmit} className="flex flex-col gap-5">
        <PasswordField
          label="New password"
          name="password"
          autoComplete="new-password"
          hint={`At least ${PASSWORD_MIN} characters.`}
          error={errors.password}
        />
        {formError && <FormAlert>{formError}</FormAlert>}
        <Button type="submit" variant="brand" size="lg" disabled={pending}>
          {pending ? "Saving…" : "Set new password"}
        </Button>
      </form>
    </AuthLayout>
  );
}
