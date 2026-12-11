import { useCallback, useEffect, useRef, useState } from "react";
import { Redirect, useSearch } from "wouter";
import { useServices } from "@/app/services";
import { Button } from "@/components/ui/button";
import { AuthLayout, FormAlert, StatusNote } from "@/features/auth/AuthLayout";
import { authErrorMessage } from "@/features/auth/authMessages";
import {
  appNameFor,
  desktopHandoffFrom,
  desktopSignInPath,
  forgetDesktopSignIn,
  goToDesktopApp,
  handoffRequest,
  isDesktopCallback,
  rememberDesktopSignIn,
  signedInForDesktop,
  signInForDesktopPath,
} from "@/features/auth/desktopHandoff";
import { endIfSignedOut, useSessionStore } from "@/features/auth/sessionStore";
import { PROVIDER_NAMES, startSocialRedirect } from "@/features/auth/socialRedirect";
import { AppError, toAppError } from "@/services/errors";

type Step = "confirm" | "sending" | "done" | "cancelled" | "invalid";

const finishedNote = (step: Step, appName: string): string | undefined =>
  step === "done" ? `You're signed in on ${appName}. You can close this tab.` : step === "cancelled" ? "Cancelled. You can close this tab." : undefined;

/**
 * Opened by the desktop app in the system browser. `provider=google` (the user clicked Continue with Google in the
 * app): straight to Google. Signed out: sign in first. Once this tab has signed the user in for this request, the
 * session goes to the app without a click: a one-time code through the app's loopback address, which only the app
 * that started the request can trade (PKCE). A visitor who arrives already signed in (any other way here, e.g. a link
 * from another site) hands nothing over without clicking Continue. A link with `provider=google` can be sent by anyone,
 * but Google always asks the user to pick the account (the auth service sets prompt=select_account), so it never
 * completes without the user acting in the browser; the code still goes only to this PC's loopback address (Android:
 * this site's App Link, which Android opens only in the Verba app; iOS: this site's /app/ios-callback, which only the
 * app's own sign-in window intercepts), and is useless without the app's verifier.
 */
export default function DesktopSignInPage() {
  const { auth } = useServices();
  const search = useSearch();
  const [link] = useState(() => desktopHandoffFrom(search));
  const status = useSessionStore((s) => s.status);
  const email = useSessionStore((s) => s.user?.email);
  const [step, setStep] = useState<Step>(link ? "confirm" : "invalid");
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);
  const automatic = link !== null && !link.provider && status === "signed-in" && signedInForDesktop(link.state);

  const handOver = useCallback(async () => {
    if (!link) return;
    const request = handoffRequest(link);
    setError(null);
    setStep("sending");
    try {
      const address = await auth.desktopHandoff(request);
      if (!isDesktopCallback(address, request)) throw new AppError("invalid-response", "Not the app's callback address.");
      forgetDesktopSignIn();
      setStep("done");
      goToDesktopApp(address);
    } catch (failure) {
      forgetDesktopSignIn();
      if (toAppError(failure).code === "INVALID_REQUEST") {
        setStep("invalid");
        return;
      }
      setStep("confirm");
      if (!endIfSignedOut(failure)) setError(authErrorMessage(failure));
    }
  }, [auth, link]);

  useEffect(() => {
    if (started.current || !link) return;
    const { provider } = link;
    if (provider) {
      // Continue with Google from the app: the provider's page, then back here (without `provider`) signed in.
      started.current = true;
      rememberDesktopSignIn(link.state);
      auth.signInSocial(provider, desktopSignInPath(link)).then(
        (url) => startSocialRedirect(provider, url),
        (failure: unknown) => {
          forgetDesktopSignIn();
          setError(authErrorMessage(failure));
        },
      );
    } else if (automatic) {
      started.current = true;
      // After this render (the page already says "Signing you in…"), not synchronously inside the effect.
      void Promise.resolve().then(handOver);
    }
  }, [auth, automatic, handOver, link]);

  if (!link || step === "invalid") {
    return <AuthLayout title="This sign-in link isn't valid" description="Start again from the Verba app." />;
  }
  if (link.provider) {
    const name = PROVIDER_NAMES[link.provider];
    return (
      <AuthLayout title={`Sign in to ${appNameFor(link)}`} description={error ? "Start again from the Verba app." : `Opening ${name}…`}>
        {error && <FormAlert>{error}</FormAlert>}
      </AuthLayout>
    );
  }
  if (status !== "signed-in") {
    rememberDesktopSignIn(link.state);
    return <Redirect to={signInForDesktopPath(link)} replace />;
  }

  const appName = appNameFor(link);
  const finished = finishedNote(step, appName);
  const sending = step === "sending" || (automatic && step === "confirm" && !error);
  return (
    <AuthLayout
      title={`Sign in to ${appName}`}
      description={
        <p>
          Signed in as <strong className="font-bold break-all text-foreground">{email}</strong>.
        </p>
      }
    >
      <div className="flex flex-col gap-4">
        {!finished && sending && <StatusNote>Signing you in to {appName}…</StatusNote>}
        {!finished && !sending && (
          <>
            {error && <FormAlert>{error}</FormAlert>}
            <Button type="button" variant="brand" size="lg" onClick={() => void handOver()}>
              Continue
            </Button>
            <Button type="button" variant="outline" size="lg" onClick={() => setStep("cancelled")}>
              Cancel
            </Button>
          </>
        )}
        <StatusNote>{finished}</StatusNote>
      </div>
    </AuthLayout>
  );
}
