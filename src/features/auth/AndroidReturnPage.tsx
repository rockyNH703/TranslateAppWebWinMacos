import { useSearch } from "wouter";
import { Button } from "@/components/ui/button";
import { AuthLayout } from "@/features/auth/AuthLayout";
import { androidReturnLink } from "@/features/auth/desktopHandoff";

/**
 * The Android app's App Link (/app/android-callback?code&state), shown only when the browser kept it instead of
 * handing it to the app (Chrome's Auth Tab returns it to the app directly; a Custom Tab follows the verified App Link).
 * A tap opens the Verba app explicitly (an intent link for its package), which checks the state and trades the code.
 */
export default function AndroidReturnPage() {
  const link = androidReturnLink(useSearch());
  if (!link) return <AuthLayout title="This sign-in link isn't valid" description="Start again from the Verba app." />;
  return (
    <AuthLayout title="Return to the Verba app" description="Open Verba to finish signing in. This link works for a minute.">
      <Button asChild variant="brand" size="lg" className="w-full">
        <a href={link}>Open Verba</a>
      </Button>
    </AuthLayout>
  );
}
