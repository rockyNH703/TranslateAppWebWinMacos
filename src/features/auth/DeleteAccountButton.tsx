import { useState } from "react";
import { useServices } from "@/app/services";
import { Button } from "@/components/ui/button";
import { PasswordConfirmDialog } from "@/features/auth/PasswordConfirmDialog";
import { useSessionStore } from "@/features/auth/sessionStore";
import { toAppError } from "@/services/errors";

/**
 * Deletes the account after the user confirms (with their password when the account has one); the session then ends
 * everywhere. Without a password the server only allows it within 24 h of signing in: then the user signs in again.
 */
export function DeleteAccountButton({ hasPassword = true }: { hasPassword?: boolean }) {
  const { auth } = useServices();
  const [signingOut, setSigningOut] = useState(false);

  const signInAgain = async () => {
    setSigningOut(true);
    try {
      await auth.signOut();
    } finally {
      // Signed out on the server or not, this tab goes to Sign in (a stale cookie is replaced by the next sign-in).
      useSessionStore.getState().signedOut("signed-out");
    }
  };

  return (
    <PasswordConfirmDialog
      label="Delete account"
      pendingLabel="Deleting…"
      title="Delete your account?"
      description="Your account is removed for good and you're signed out everywhere. Translations are never stored, so nothing else remains. This can't be undone."
      askPassword={hasPassword}
      onConfirm={async (password) => {
        await auth.deleteUser(password);
        useSessionStore.getState().signedOut("deleted");
      }}
      recovery={(error) =>
        toAppError(error).code === "SESSION_EXPIRED" && (
          <Button type="button" variant="outline" className="justify-self-start" disabled={signingOut} onClick={() => void signInAgain()}>
            Sign out & sign in
          </Button>
        )
      }
    />
  );
}
