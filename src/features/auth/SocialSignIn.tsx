import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useSearch } from "wouter";
import { useServices } from "@/app/services";
import { Button } from "@/components/ui/button";
import { FormAlert, StatusNote } from "@/features/auth/AuthLayout";
import { authErrorMessage } from "@/features/auth/authMessages";
import { safeNext } from "@/features/auth/routes";
import { useSessionStore } from "@/features/auth/sessionStore";
import { PROVIDER_NAMES, startSocialRedirect } from "@/features/auth/socialRedirect";
import { useShellStatus } from "@/hooks/useShellStatus";
import { confirmationCode, createPkce, waitForBrowserSignIn } from "@/platform/desktopAuth";
import { isDesktop } from "@/platform/platform";
import type { SocialProvider } from "@/services/auth/types";
import { AppError, toAppError } from "@/services/errors";

const PROVIDERS_KEY = ["auth", "providers"] as const;

/** Google's four-colour "G" (brand guidelines: always on white, never recoloured). */
function GoogleMark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 48 48" className="size-5">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

/** The Apple logo in the button's text colour (Apple's guidelines: black button, white logo; white button on dark). */
function AppleMark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="currentColor">
      <path d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701" />
    </svg>
  );
}

const STYLE: Record<SocialProvider, string> = {
  // Brand surfaces stay fixed in both themes; the house tactile outline and shadow frame them.
  google: "tactile bg-white text-[#1f1f1f] hover:bg-[#f2f2f2]",
  apple: "tactile bg-black text-white hover:bg-[#262626] dark:bg-white dark:text-black dark:hover:bg-[#f2f2f2]",
};

const UNFINISHED = "Sign-in in your browser didn't finish. Try again.";
const BROWSER_MESSAGES: Record<string, string> = {
  BROWSER_TIMEOUT: "Sign-in in your browser timed out. Try again.",
  BROWSER_SIGN_IN_FAILED: UNFINISHED,
  // From the exchange: the code expired, was used, or the browser's session ended meanwhile.
  INVALID_CODE: UNFINISHED,
  BROWSER_UNAVAILABLE: "Verba couldn't open your browser. Try again.",
};

/** What went wrong with a sign-in in the system browser; null when the user cancelled it. */
function browserMessage(failure: unknown): string | null {
  const { kind, code } = toAppError(failure);
  if (kind === "aborted") return null;
  return code && Object.hasOwn(BROWSER_MESSAGES, code) ? BROWSER_MESSAGES[code] : authErrorMessage(failure);
}

/**
 * "Continue with Google / Apple" above an "or" divider, only for the providers the auth service has set up (none: the
 * block is not rendered at all). Returns to the screen the user asked for (`?next`). In the desktop app the webview
 * never visits the provider: sign-in happens in the system browser and comes back as a one-time code.
 */
export function SocialSignIn() {
  const { auth } = useServices();
  const next = safeNext(useSearch());
  const [pending, setPending] = useState<SocialProvider | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Asked once per page load; a failure simply shows no buttons (email sign-in still works).
  const providers = useQuery({ queryKey: PROVIDERS_KEY, queryFn: () => auth.getProviders(), staleTime: Infinity, retry: false });
  const viaBrowser = isDesktop() && auth.exchangeDesktopCode !== undefined;
  const shell = useShellStatus();
  const [listenerMissing, setListenerMissing] = useState(false);
  const needsUpdate = viaBrowser && (listenerMissing || shell === "outdated");
  const [confirmation, setConfirmation] = useState<string | null>(null);
  const browser = useRef<AbortController | null>(null);
  useEffect(() => () => browser.current?.abort(), []);
  const offered = (["google", "apple"] as const).filter((provider) => providers.data?.[provider]);
  if (offered.length === 0) return null;

  const signInInBrowser = async () => {
    const controller = new AbortController();
    browser.current = controller;
    try {
      const pkce = await createPkce();
      setConfirmation(await confirmationCode(pkce.challenge));
      const code = await waitForBrowserSignIn(pkce, controller.signal);
      await auth.exchangeDesktopCode?.(code, pkce.verifier);
      const user = await auth.getSession();
      if (!user) throw new AppError("permission-denied", "No session after sign-in.", { code: "SESSION_NOT_STORED" });
      useSessionStore.getState().signedIn(user); // the guard then opens the screen the user asked for
    } catch (failure) {
      if (toAppError(failure).code === "SHELL_OUTDATED") setListenerMissing(true);
      else setError(browserMessage(failure));
      setConfirmation(null);
      setPending(null);
    } finally {
      if (browser.current === controller) browser.current = null;
    }
  };

  const start = async (provider: SocialProvider) => {
    if (pending || needsUpdate) return;
    setPending(provider);
    setError(null);
    if (viaBrowser) return signInInBrowser();
    try {
      startSocialRedirect(provider, await auth.signInSocial(provider, next));
    } catch (failure) {
      setError(authErrorMessage(failure));
      setPending(null);
    }
  };

  const name = pending ? PROVIDER_NAMES[pending] : "";
  const status = !pending ? null : viaBrowser ? (
    <>
      Continue in your browser… Verba signs you in here when you're done.
      {confirmation && <span className="mt-1 block font-bold">Confirmation code {confirmation}</span>}
    </>
  ) : (
    `Opening ${name}…`
  );

  return (
    <div className="mb-6 flex flex-col gap-3">
      {offered.map((provider) => (
        <Button
          key={provider}
          type="button"
          size="lg"
          className={STYLE[provider]}
          // aria-disabled, not disabled: focus stays on the button while the provider's page opens.
          aria-disabled={pending !== null || needsUpdate}
          onClick={() => void start(provider)}
        >
          {provider === "google" ? <GoogleMark /> : <AppleMark />}
          {needsUpdate ? `Update the app to use ${PROVIDER_NAMES[provider]} sign-in` : `Continue with ${PROVIDER_NAMES[provider]}`}
        </Button>
      ))}
      {error && <FormAlert>{error}</FormAlert>}
      {/* The desktop's wait is visible (the browser is another window); the web's "Opening…" is for screen readers. */}
      <StatusNote className={viaBrowser ? undefined : "sr-only"}>{status}</StatusNote>
      {viaBrowser && pending && (
        <Button type="button" variant="outline" size="lg" onClick={() => browser.current?.abort()}>
          Cancel
        </Button>
      )}
      <div className="mt-1 flex items-center gap-3 text-sm text-muted-foreground">
        <span aria-hidden="true" className="h-px flex-1 bg-border" />
        or
        <span aria-hidden="true" className="h-px flex-1 bg-border" />
      </div>
    </div>
  );
}
