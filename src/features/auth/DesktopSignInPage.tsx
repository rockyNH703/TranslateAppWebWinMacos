import { useEffect, useState } from "react";
import { Redirect, useSearch } from "wouter";
import { useServices } from "@/app/services";
import { Button } from "@/components/ui/button";
import { AuthLayout, FormAlert, StatusNote } from "@/features/auth/AuthLayout";
import { authErrorMessage } from "@/features/auth/authMessages";
import { desktopHandoffFrom, goToDesktopApp, isDesktopCallback, signInForDesktopPath } from "@/features/auth/desktopHandoff";
import { endIfSignedOut, useSessionStore } from "@/features/auth/sessionStore";
import { confirmationCode } from "@/platform/desktopAuth";
import { DESKTOP_APP_NAME } from "@/platform/platform";
import { AppError, toAppError } from "@/services/errors";

type Step = "confirm" | "sending" | "done" | "cancelled" | "invalid";

const FINISHED: Partial<Record<Step, string>> = {
  done: `You're signed in on ${DESKTOP_APP_NAME}. You can close this tab.`,
  cancelled: "Cancelled. You can close this tab.",
};

/**
 * Opened by the desktop app in the system browser. Signed out: sign in first (then this page again). Signed in: the
 * user compares the confirmation code with the app's and clicks Continue (never automatic), which hands the app a
 * one-time code through its loopback address.
 */
export default function DesktopSignInPage() {
  const { auth } = useServices();
  const search = useSearch();
  const [request] = useState(() => desktopHandoffFrom(search));
  const status = useSessionStore((s) => s.status);
  const email = useSessionStore((s) => s.user?.email);
  const [step, setStep] = useState<Step>(request ? "confirm" : "invalid");
  const [code, setCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!request) return;
    let current = true;
    void confirmationCode(request.challenge).then((value) => current && setCode(value));
    return () => {
      current = false;
    };
  }, [request]);

  if (!request || step === "invalid") {
    return <AuthLayout title="This sign-in link isn't valid" description="Start again from the Verba app." />;
  }
  if (status !== "signed-in") return <Redirect to={signInForDesktopPath(request)} replace />;

  const handOver = async () => {
    setError(null);
    setStep("sending");
    try {
      const address = await auth.desktopHandoff(request);
      if (!isDesktopCallback(address, request.port)) throw new AppError("invalid-response", "Not the app's callback address.");
      setStep("done");
      goToDesktopApp(address);
    } catch (failure) {
      if (toAppError(failure).code === "INVALID_REQUEST") {
        setStep("invalid");
        return;
      }
      setStep("confirm");
      if (!endIfSignedOut(failure)) setError(authErrorMessage(failure));
    }
  };

  const finished = FINISHED[step];
  return (
    <AuthLayout
      title={`Sign in to ${DESKTOP_APP_NAME}`}
      description={
        <p>
          Signed in as <strong className="font-bold break-all text-foreground">{email}</strong>.
        </p>
      }
    >
      <div className="flex flex-col gap-4">
        {!finished && (
          <>
            <div className="rounded-md bg-muted px-4 py-3">
              <p className="text-sm text-muted-foreground">Confirmation code</p>
              <p className="font-mono text-2xl font-black tracking-[0.14em]">{code}</p>
            </div>
            <p className="text-sm">Continue only if {DESKTOP_APP_NAME} shows this code.</p>
            {error && <FormAlert>{error}</FormAlert>}
            <Button type="button" variant="brand" size="lg" disabled={!code || step === "sending"} onClick={() => void handOver()}>
              {step === "sending" ? "Signing in…" : "Continue"}
            </Button>
            <Button type="button" variant="outline" size="lg" disabled={step === "sending"} onClick={() => setStep("cancelled")}>
              Cancel
            </Button>
          </>
        )}
        <StatusNote>{finished}</StatusNote>
      </div>
    </AuthLayout>
  );
}
