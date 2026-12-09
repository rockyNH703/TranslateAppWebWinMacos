import { useRef, useState } from "react";
import { useServices } from "@/app/services";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { authErrorMessage, validatePassword } from "@/features/auth/authMessages";
import { PasswordField } from "@/features/auth/fields";
import { useSessionStore } from "@/features/auth/sessionStore";

/** Deletes the account after the user confirms with their password; the session then ends everywhere. */
export function DeleteAccountButton() {
  const { auth } = useServices();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const onOpenChange = (next: boolean) => {
    if (pending) return; // the deletion is under way: keep the dialog until it answers
    setOpen(next);
    setPassword("");
    setError(null);
  };

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const problem = validatePassword(password);
    if (problem) {
      setError(problem);
      inputRef.current?.focus();
      return;
    }
    setPending(true);
    setError(null);
    try {
      await auth.deleteUser(password);
      useSessionStore.getState().signedOut("deleted");
    } catch (failure) {
      setError(authErrorMessage(failure, "delete"));
      setPassword("");
      setPending(false);
      inputRef.current?.focus();
    }
  };

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogTrigger asChild>
        <Button variant="destructive" size="sm">
          Delete account
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <form noValidate onSubmit={(event) => void onSubmit(event)} className="grid gap-4">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete your account?</AlertDialogTitle>
            <AlertDialogDescription>
              Your account is removed for good and you're signed out everywhere. Translations are never stored, so
              nothing else remains. This can't be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <PasswordField
            ref={inputRef}
            label="Password"
            name="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            error={error}
          />
          <AlertDialogFooter>
            <AlertDialogCancel type="button" disabled={pending}>
              Cancel
            </AlertDialogCancel>
            <Button type="submit" variant="destructive" disabled={pending}>
              {pending ? "Deleting…" : "Delete account"}
            </Button>
          </AlertDialogFooter>
        </form>
      </AlertDialogContent>
    </AlertDialog>
  );
}
