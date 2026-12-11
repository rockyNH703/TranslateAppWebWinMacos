import { useEffect, useState } from "react";
import { Link } from "wouter";
import { useServices } from "@/app/services";
import { Button } from "@/components/ui/button";
import { AUTH_LINK, AuthLayout, FormAlert, StatusNote } from "@/features/auth/AuthLayout";
import { authErrorMessage } from "@/features/auth/authMessages";
import { useSessionStore } from "@/features/auth/sessionStore";
import { isAndroidApp, isDesktop } from "@/platform/platform";

/** One confirmation email a minute: the server rate-limits sends anyway, and the link needs time to arrive. */
const RESEND_COOLDOWN_MS = 60_000;
const AFTER_CONFIRMING = "After you confirm, come back and sign in here.";

function useSecondsUntil(until: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (until <= Date.now()) return;
    const timer = setInterval(() => {
      setNow(Date.now());
      if (Date.now() >= until) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [until]);
  return Math.max(0, Math.ceil((until - now) / 1000));
}

export default function CheckEmailPage() {
  const { auth } = useServices();
  const email = useSessionStore((s) => s.pendingEmail);
  const unverified = useSessionStore((s) => s.pendingUnverified);
  // Sign-up has just sent a link; a sign-in before confirming has not, so that resend is available at once.
  const [resendAt, setResendAt] = useState(() => (unverified ? 0 : Date.now() + RESEND_COOLDOWN_MS));
  const wait = useSecondsUntil(resendAt);
  const [pending, setPending] = useState<"resend" | "verify" | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const resend = async () => {
    if (!email) return;
    setError(null);
    setSent(null);
    setPending("resend");
    try {
      await auth.sendVerificationEmail(email);
      setSent(`We sent a new link to ${email}.`);
      setResendAt(Date.now() + RESEND_COOLDOWN_MS);
    } catch (failure) {
      setError(authErrorMessage(failure));
    } finally {
      setPending(null);
    }
  };

  const demoVerify = async () => {
    if (!email || !auth.demoVerifyEmail) return;
    setPending("verify");
    setError(null);
    try {
      await auth.demoVerifyEmail(email);
      const user = await auth.getSession();
      if (user) useSessionStore.getState().signedIn(user);
    } catch (failure) {
      setError(authErrorMessage(failure));
      setPending(null);
    }
  };

  const footer = (
    <>
      <Link href="/sign-in" className={AUTH_LINK}>
        Back to sign in
      </Link>
      {email && (
        <p>
          Wrong address?{" "}
          <Link href="/sign-up" className={AUTH_LINK}>
            Create the account again
          </Link>
        </p>
      )}
    </>
  );

  // Desktop and Android apps: the emailed link opens (and signs in) in the browser, so the app asks to sign in here afterwards.
  const desktop = isDesktop() || isAndroidApp();
  const signInHere = desktop && (
    <Button asChild variant="brand" size="lg">
      <Link href="/sign-in">Sign in</Link>
    </Button>
  );

  if (!email) {
    return (
      <AuthLayout
        title="Check your email"
        description={
          desktop
            ? `Open the link we sent to confirm your address. ${AFTER_CONFIRMING}`
            : "Open the link we sent to confirm your address. It signs you in."
        }
        footer={footer}
      >
        {signInHere}
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title={unverified ? "Confirm your email" : "Check your email"}
      description={
        <p>
          {unverified ? "Confirm your address to sign in. Open the link we sent to " : "We sent a link to "}
          <strong className="font-bold break-all text-foreground">{email}</strong>
          {unverified ? ", or get a new one." : desktop ? ". Open it to confirm your address." : ". Open it to confirm your address; it signs you in."}
        </p>
      }
      footer={footer}
    >
      <div className="flex flex-col gap-4">
        {desktop && <p className="text-sm">The link opens in your browser. {AFTER_CONFIRMING}</p>}
        <p className="text-sm text-muted-foreground">No email after a few minutes? Check your spam folder, then send a new link.</p>
        <StatusNote>{sent}</StatusNote>
        {error && <FormAlert>{error}</FormAlert>}
        <Button type="button" variant="outline" size="lg" onClick={() => void resend()} disabled={wait > 0 || pending !== null}>
          {pending === "resend" ? "Sending…" : wait > 0 ? `Resend link in ${wait} s` : "Resend link"}
        </Button>
        {signInHere}
        {auth.demoVerifyEmail && (
          <Button type="button" variant="secondary" size="lg" onClick={() => void demoVerify()} disabled={pending !== null}>
            Confirm email (demo)
          </Button>
        )}
      </div>
    </AuthLayout>
  );
}
