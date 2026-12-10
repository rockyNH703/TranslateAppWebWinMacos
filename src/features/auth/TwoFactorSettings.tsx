import { CopyIcon, DownloadIcon } from "lucide-react";
import { useRef, useState } from "react";
import { useServices } from "@/app/services";
import { Button } from "@/components/ui/button";
import { FormAlert, StatusNote } from "@/features/auth/AuthLayout";
import { authErrorMessage, validatePassword } from "@/features/auth/authMessages";
import { PasswordField, TotpField } from "@/features/auth/fields";
import { digitsOnly, groupSecret, secretFromOtpauth } from "@/features/auth/otpauth";
import { PasswordConfirmDialog } from "@/features/auth/PasswordConfirmDialog";
import { QrCode } from "@/features/auth/QrCode";
import { endIfSignedOut, useSessionStore } from "@/features/auth/sessionStore";
import { useSignInMethods } from "@/features/auth/useSignInMethods";
import { clearField, useAuthForm } from "@/features/auth/useAuthForm";
import { copyText } from "@/platform/clipboard";
import { DEMO_TOTP_CODE } from "@/services/auth/mockAuthService";
import type { TwoFactorSetup } from "@/services/auth/types";

const TOUCH = "pointer-coarse:h-11";
const METHOD_NAMES: Record<string, string> = { credential: "Password", google: "Google", apple: "Apple" };

/** "Password", "Google", "Apple" chips; without a password, how to add one. Nothing while loading or on failure. */
export function SignInMethods() {
  const { ids, hasPassword } = useSignInMethods();
  if (!ids) return null;
  const social = ids.filter((id) => id !== "credential").map((id) => METHOD_NAMES[id] ?? id);
  return (
    <div className="flex flex-col gap-2 px-5 py-4">
      <h3 className="font-bold">Sign-in methods</h3>
      <ul aria-label="Sign-in methods" className="flex flex-wrap gap-2">
        {ids.map((id) => (
          <li key={id} className="rounded-md bg-muted px-2.5 py-1 text-sm font-bold">
            {METHOD_NAMES[id] ?? id}
          </li>
        ))}
      </ul>
      {!hasPassword && social.length > 0 && (
        <p className="text-sm text-muted-foreground">
          You sign in with {social.join(" or ")}. To add a password, use Forgot password on the sign-in screen.
        </p>
      )}
    </div>
  );
}

type Step =
  | { kind: "idle" }
  | { kind: "password"; purpose: "enable" | "codes" }
  | { kind: "scan"; setup: TwoFactorSetup }
  | { kind: "codes"; codes: string[]; purpose: "enable" | "codes" };

const DONE: Record<"enable" | "codes", string> = {
  enable: "Two-step verification is on. We emailed you a confirmation.",
  codes: "New backup codes are ready. We emailed you a confirmation.",
};

/** Settings > Account security: turn two-step verification on (QR + key, confirm a code, save backup codes) or off. */
export function TwoFactorSection() {
  const { auth } = useServices();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const startRef = useRef<HTMLButtonElement>(null);
  const user = useSessionStore((s) => s.user);
  const enabled = user?.twoFactorEnabled === true;
  const { hasPassword } = useSignInMethods();
  const askPassword = hasPassword !== false;
  const [step, setStep] = useState<Step>({ kind: "idle" });
  const [note, setNote] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const setEnabled = (on: boolean) => {
    const current = useSessionStore.getState().user;
    if (current) useSessionStore.getState().signedIn({ ...current, twoFactorEnabled: on });
  };

  /** Back to the card's resting state; focus goes to the heading (the buttons that were used are gone). */
  const finish = (message: string | null) => {
    setStep({ kind: "idle" });
    setProblem(null);
    setNote(message);
    requestAnimationFrame(() => headingRef.current?.focus());
  };

  /** Runs the password-protected request of `purpose`, then moves to its next step. */
  const run = async (purpose: "enable" | "codes", password: string | undefined) => {
    if (purpose === "enable") setStep({ kind: "scan", setup: await auth.enableTwoFactor(password) });
    else setStep({ kind: "codes", purpose, codes: await auth.generateBackupCodes(password) });
  };

  const begin = async (purpose: "enable" | "codes") => {
    setNote(null);
    setProblem(null);
    if (askPassword) {
      setStep({ kind: "password", purpose });
      return;
    }
    setBusy(true);
    try {
      await run(purpose, undefined);
    } catch (error) {
      if (!endIfSignedOut(error)) setProblem(authErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const cancel = () => {
    setStep({ kind: "idle" });
    setProblem(null);
    // The "Turn on" / "New backup codes" button is back: return focus to the one the user started from.
    requestAnimationFrame(() => startRef.current?.focus());
  };

  let body: React.ReactNode;
  if (step.kind === "password") {
    body = <PasswordStep onCancel={cancel} onSubmit={(password) => run(step.purpose, password)} />;
  } else if (step.kind === "scan") {
    body = (
      <ScanStep
        setup={step.setup}
        demo={auth.kind === "demo"}
        onCancel={cancel}
        onVerify={async (code) => {
          await auth.verifyTotp(code);
          setEnabled(true);
          setStep({ kind: "codes", purpose: "enable", codes: step.setup.backupCodes });
        }}
      />
    );
  } else if (step.kind === "codes") {
    body = <BackupCodes codes={step.codes} replaced={step.purpose === "codes"} email={user?.email} onDone={() => finish(DONE[step.purpose])} />;
  } else {
    body = (
      <div className="flex flex-wrap gap-3">
        {enabled ? (
          <>
            <Button ref={startRef} variant="outline" size="sm" className={TOUCH} disabled={busy} onClick={() => void begin("codes")}>
              New backup codes
            </Button>
            <PasswordConfirmDialog
              label="Turn off"
              pendingLabel="Turning off…"
              title="Turn off two-step verification?"
              description="Signing in will no longer ask for a code, and your backup codes stop working."
              askPassword={askPassword}
              onConfirm={async (password) => {
                await auth.disableTwoFactor(password);
                setEnabled(false);
                finish("Two-step verification is off. We emailed you a confirmation.");
              }}
            />
          </>
        ) : (
          <Button ref={startRef} size="sm" className={TOUCH} disabled={busy} onClick={() => void begin("enable")}>
            Turn on
          </Button>
        )}
      </div>
    );
  }

  return (
    // aria-label, not aria-labelledby: Playwright's Firefox crashes in axe on this section with a useId reference.
    <section aria-label="Two-step verification" className="flex flex-col gap-3 px-5 py-4">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h3 ref={headingRef} tabIndex={-1} className="font-bold outline-none">
            Two-step verification
          </h3>
          <span className={enabled ? "rounded-md bg-foreground px-2 py-0.5 text-xs font-bold text-background" : "rounded-md bg-muted px-2 py-0.5 text-xs font-bold"}>
            {enabled ? "On" : "Off"}
          </span>
        </div>
        <p className="text-sm text-muted-foreground">When you sign in, Verba also asks for a code from an authenticator app on your phone.</p>
      </div>
      {body}
      {problem && <FormAlert>{problem}</FormAlert>}
      <StatusNote>{note}</StatusNote>
    </section>
  );
}

function PasswordStep({ onSubmit, onCancel }: { onSubmit: (password: string) => Promise<void>; onCancel: () => void }) {
  const { formRef, errors, formError, pending, submit } = useAuthForm<"password">();
  const onFormSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    const form = event.currentTarget;
    const password = String(new FormData(form).get("password") ?? "");
    void submit(event, {
      errors: { password: validatePassword(password) },
      send: () => onSubmit(password),
      describe: (error) => {
        clearField(form, "password");
        return endIfSignedOut(error) ? null : authErrorMessage(error);
      },
    });
  };
  return (
    <form ref={formRef} noValidate onSubmit={onFormSubmit} className="flex max-w-md flex-col gap-4">
      <PasswordField label="Password" name="password" autoComplete="current-password" hint="Confirm it's you." autoFocus error={errors.password} />
      {formError && <FormAlert>{formError}</FormAlert>}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" size="sm" aria-disabled={pending} className={TOUCH}>
          {pending ? "Checking…" : "Continue"}
        </Button>
        <Button type="button" variant="ghost" size="sm" className={TOUCH} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

interface ScanStepProps {
  setup: TwoFactorSetup;
  demo: boolean;
  onVerify: (code: string) => Promise<void>;
  onCancel: () => void;
}

function ScanStep({ setup, demo, onVerify, onCancel }: ScanStepProps) {
  const secret = secretFromOtpauth(setup.totpURI);
  const { formRef, errors, formError, pending, submit } = useAuthForm<"code">();
  const onFormSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    const form = event.currentTarget;
    const code = digitsOnly(String(new FormData(form).get("code") ?? ""));
    void submit(event, {
      errors: { code: /^\d{6}$/.test(code) ? null : "Enter the 6-digit code from your authenticator app." },
      send: () => onVerify(code),
      describe: (error) => {
        clearField(form, "code");
        return endIfSignedOut(error) ? null : authErrorMessage(error);
      },
    });
  };
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm">
        Scan this QR code with an authenticator app, such as Google Authenticator, Microsoft Authenticator or 1Password.
      </p>
      <div className="flex flex-wrap items-start gap-5">
        <QrCode value={setup.totpURI} label="QR code for your authenticator app" className="size-44 shrink-0 rounded-md border-2 border-outline" />
        {secret && (
          <div className="flex min-w-0 flex-col gap-1">
            <p className="text-sm font-bold">Can't scan it?</p>
            <p className="text-sm text-muted-foreground">Enter this key in the app instead:</p>
            <p className="font-bold tracking-[0.08em] break-words select-all">{groupSecret(secret)}</p>
          </div>
        )}
      </div>
      <form ref={formRef} noValidate onSubmit={onFormSubmit} className="flex max-w-md flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <TotpField error={errors.code} label="6-digit code" />
          {demo && <p className="text-sm text-muted-foreground">Demo mode: the code is {DEMO_TOTP_CODE}.</p>}
        </div>
        {formError && <FormAlert>{formError}</FormAlert>}
        <p className="text-sm text-muted-foreground">Two-step verification isn't on until you enter a code from the app.</p>
        <div className="flex flex-wrap gap-3">
          <Button type="submit" size="sm" aria-disabled={pending} className={TOUCH}>
            {pending ? "Turning on…" : "Turn on"}
          </Button>
          <Button type="button" variant="ghost" size="sm" className={TOUCH} onClick={onCancel}>
            Cancel
          </Button>
        </div>
      </form>
    </div>
  );
}

function download(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  const link = Object.assign(document.createElement("a"), { href: url, download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

interface BackupCodesProps {
  codes: string[];
  /** True when these replace older codes. */
  replaced: boolean;
  email?: string;
  onDone: () => void;
}

/** The backup codes, shown this once, with copy and download. */
function BackupCodes({ codes, replaced, email, onDone }: BackupCodesProps) {
  const [copied, setCopied] = useState<string | null>(null);
  const copy = async () => {
    try {
      await copyText(codes.join("\n"));
      setCopied("Codes copied.");
    } catch {
      setCopied("Couldn't copy. Download the codes, or select and copy them.");
    }
  };
  const text = `Verba backup codes${email ? ` for ${email}` : ""}\nEach code works once.\n\n${codes.join("\n")}\n`;
  return (
    <div className="flex flex-col gap-3">
      <div>
        <p className="font-bold">Save your backup codes</p>
        <p className="text-sm text-muted-foreground">
          {replaced && "Your old backup codes no longer work. "}
          If you lose your phone, sign in with one of these. Each code works once. Keep them somewhere safe, like a password
          manager: you won't see them again.
        </p>
      </div>
      <ul aria-label="Backup codes" className="grid max-w-md gap-x-6 gap-y-1 rounded-md bg-muted px-4 py-3 font-bold tracking-[0.04em] tabular-nums min-[420px]:grid-cols-2">
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-3">
        <Button variant="outline" size="sm" className={TOUCH} onClick={() => void copy()}>
          <CopyIcon aria-hidden="true" />
          Copy codes
        </Button>
        <Button variant="outline" size="sm" className={TOUCH} onClick={() => download("verba-backup-codes.txt", text)}>
          <DownloadIcon aria-hidden="true" />
          Download .txt
        </Button>
        <Button size="sm" className={TOUCH} onClick={onDone}>
          I saved my codes
        </Button>
      </div>
      <p role="status" className="text-sm">
        {copied}
      </p>
    </div>
  );
}
