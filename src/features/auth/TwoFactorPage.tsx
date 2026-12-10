import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { useServices } from "@/app/services";
import { Button } from "@/components/ui/button";
import { AUTH_LINK, AuthLayout, FormAlert } from "@/features/auth/AuthLayout";
import { authErrorMessage } from "@/features/auth/authMessages";
import { Field, TotpField } from "@/features/auth/fields";
import { digitsOnly } from "@/features/auth/otpauth";
import { nextQuery, SIGN_IN_PATH } from "@/features/auth/routes";
import { useSessionStore } from "@/features/auth/sessionStore";
import { clearField, useAuthForm } from "@/features/auth/useAuthForm";
import { DEMO_TOTP_CODE } from "@/services/auth/mockAuthService";
import { AppError, toAppError } from "@/services/errors";

const SIX_DIGITS = /^\d{6}$/;

/**
 * The second sign-in step (two-step verification on): a code from the authenticator app, or a single-use backup code.
 * The password step left a 10-minute signed cookie; when it has run out, the user starts again at Sign in.
 */
export default function TwoFactorPage() {
  const { auth } = useServices();
  const search = useSearch();
  const [, navigate] = useLocation();
  const [backup, setBackup] = useState(false);
  const [trust, setTrust] = useState(false);
  const switched = useRef(false);
  const { formRef, errors, formError, pending, submit } = useAuthForm<"code">();

  // After switching between app and backup code, the new field gets focus.
  useEffect(() => {
    if (switched.current) formRef.current?.querySelector<HTMLInputElement>("input[name=code]")?.focus();
  }, [backup, formRef]);

  const onSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    const form = event.currentTarget;
    const raw = String(new FormData(form).get("code") ?? "").trim();
    const code = backup ? raw : digitsOnly(raw);
    const problem = backup
      ? raw
        ? null
        : "Enter one of your backup codes."
      : SIX_DIGITS.test(code)
        ? null
        : "Enter the 6-digit code from your authenticator app.";
    void submit(event, {
      errors: { code: problem },
      send: async () => {
        await (backup ? auth.verifyBackupCode(code, trust) : auth.verifyTotp(code, trust));
        const user = await auth.getSession();
        if (!user) throw new AppError("permission-denied", "No session after sign-in.", { code: "SESSION_NOT_STORED" });
        useSessionStore.getState().signedIn(user); // the guard then opens the screen the user asked for
      },
      describe: (error) => {
        clearField(form, "code"); // the trust choice stays
        if (toAppError(error).code === "INVALID_TWO_FACTOR_COOKIE") {
          useSessionStore.getState().setNotice("two-factor-expired");
          navigate(`${SIGN_IN_PATH}${nextQuery(search)}`, { replace: true });
          return null;
        }
        return authErrorMessage(error);
      },
    });
  };

  const toggle = () => {
    switched.current = true;
    setBackup((value) => !value);
  };

  return (
    <AuthLayout
      title="Two-step verification"
      description={
        backup
          ? "Enter one of the backup codes you saved when you turned on two-step verification. Each code works once."
          : "Enter the 6-digit code from your authenticator app."
      }
      footer={
        <Link href={`${SIGN_IN_PATH}${nextQuery(search)}`} className={AUTH_LINK}>
          Back to sign in
        </Link>
      }
    >
      <form ref={formRef} noValidate onSubmit={onSubmit} className="flex flex-col gap-5">
        {backup ? (
          <Field key="backup" label="Backup code" name="code" autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={64} error={errors.code} />
        ) : (
          <div key="app" className="flex flex-col gap-1.5">
            <TotpField error={errors.code} />
            {auth.kind === "demo" && <p className="text-sm text-muted-foreground">Demo mode: the code is {DEMO_TOTP_CODE}.</p>}
          </div>
        )}
        <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
          <input
            type="checkbox"
            checked={trust}
            onChange={(e) => setTrust(e.target.checked)}
            className="size-5 shrink-0 cursor-pointer accent-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring"
          />
          Trust this device for 30 days
        </label>
        {formError && <FormAlert>{formError}</FormAlert>}
        <Button type="submit" variant="brand" size="lg" disabled={pending}>
          {pending ? "Verifying…" : "Verify"}
        </Button>
        <Button type="button" variant="link" className="self-center pointer-coarse:h-11" onClick={toggle}>
          {backup ? "Use your authenticator app instead" : "Use a backup code instead"}
        </Button>
      </form>
    </AuthLayout>
  );
}
