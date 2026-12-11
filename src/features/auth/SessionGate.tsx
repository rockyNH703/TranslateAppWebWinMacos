import type { ReactNode } from "react";
import { Redirect, Route, Switch, useLocation, useSearch } from "wouter";
import { BrandMark } from "@/components/BrandMark";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { AuthLayout } from "@/features/auth/AuthLayout";
import CheckEmailPage from "@/features/auth/CheckEmailPage";
import AndroidReturnPage from "@/features/auth/AndroidReturnPage";
import { ANDROID_CALLBACK_PATH, DESKTOP_SIGN_IN_PATH, IOS_CALLBACK_PATH } from "@/features/auth/desktopHandoff";
import DesktopSignInPage from "@/features/auth/DesktopSignInPage";
import ForgotPasswordPage from "@/features/auth/ForgotPasswordPage";
import ResetPasswordPage from "@/features/auth/ResetPasswordPage";
import { isAuthPath, safeNext, signInPathFor } from "@/features/auth/routes";
import { useSessionStore } from "@/features/auth/sessionStore";
import SignInPage from "@/features/auth/SignInPage";
import SignUpPage from "@/features/auth/SignUpPage";
import TwoFactorPage from "@/features/auth/TwoFactorPage";
import { useSessionLifecycle } from "@/features/auth/useSessionLifecycle";

/** While the session is restored: the brand and a card-shaped placeholder, never a flash of the sign-in screen. */
function SessionLoading() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading Verba" className="flex min-h-dvh flex-col items-center justify-center gap-6 px-4">
      <BrandMark />
      <Skeleton className="h-40 w-full max-w-md rounded-card" />
    </div>
  );
}

function SessionError() {
  const retry = useSessionStore((s) => s.checking);
  return (
    <AuthLayout title="Can't reach Verba">
      <div className="flex flex-col items-start gap-4">
        <p role="alert">Verba can't check your sign-in right now. Check your connection and try again.</p>
        <Button onClick={retry}>Try again</Button>
      </div>
    </AuthLayout>
  );
}

function AuthRoutes() {
  return (
    <Switch>
      <Route path="/sign-in" component={SignInPage} />
      <Route path="/sign-up" component={SignUpPage} />
      <Route path="/check-email" component={CheckEmailPage} />
      <Route path="/forgot-password" component={ForgotPasswordPage} />
      <Route path="/reset-password" component={ResetPasswordPage} />
      <Route path="/two-factor" component={TwoFactorPage} />
    </Switch>
  );
}

/**
 * Every app screen needs a session: signed-out visitors go to Sign in (remembering where they were going), signed-in
 * users never see the auth screens. Redirects replace the history entry, so Back never returns to a guarded screen.
 */
export function SessionGate({ children }: { children: ReactNode }) {
  useSessionLifecycle();
  const status = useSessionStore((s) => s.status);
  const [location] = useLocation();
  const search = useSearch();

  if (status === "loading") return <SessionLoading />;
  if (status === "error") return <SessionError />;
  // Signed in or out: the page that hands this browser's session to the desktop app (signed-out visitors sign in first).
  if (location === DESKTOP_SIGN_IN_PATH) return <DesktopSignInPage />;
  if (location === ANDROID_CALLBACK_PATH) return <AndroidReturnPage />;
  // The iOS app's sign-in window takes this address before it loads; a browser that shows it can't hand it to the app.
  if (location === IOS_CALLBACK_PATH) return <AuthLayout title="Finish in the Verba app" description="If Verba didn't sign you in, start again from the app." />;
  if (isAuthPath(location)) return status === "signed-in" ? <Redirect to={safeNext(search)} replace /> : <AuthRoutes />;
  if (status !== "signed-in") return <Redirect to={signInPathFor(location, search)} replace />;
  return children;
}
