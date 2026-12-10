import { type ReactNode, useRef, useState } from "react";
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
import { FormAlert } from "@/features/auth/AuthLayout";
import { authErrorMessage, validatePassword } from "@/features/auth/authMessages";
import { PasswordField } from "@/features/auth/fields";

interface PasswordConfirmDialogProps {
  /** The trigger button's label (also the confirm button's). */
  label: string;
  pendingLabel: string;
  title: string;
  description: ReactNode;
  /** False for accounts without a password (Google / Apple only): the dialog then only confirms. */
  askPassword: boolean;
  /** Runs the action; the dialog closes when it resolves and shows the problem when it throws. */
  onConfirm: (password: string | undefined) => Promise<void>;
  /** Something to offer under a failure, e.g. "Sign out & sign in" when the session is too old. */
  recovery?: (error: unknown) => ReactNode;
}

/** A destructive account action behind an AlertDialog, confirmed with the password when the account has one. */
export function PasswordConfirmDialog({ label, pendingLabel, title, description, askPassword, onConfirm, recovery }: PasswordConfirmDialogProps) {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [failure, setFailure] = useState<{ error: unknown; message: string } | null>(null);
  const [pending, setPending] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const onOpenChange = (next: boolean) => {
    if (pending) return; // the action is under way: keep the dialog until it answers
    setOpen(next);
    setPassword("");
    setFailure(null);
  };

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const problem = askPassword ? validatePassword(password) : null;
    if (problem) {
      setFailure({ error: null, message: problem });
      inputRef.current?.focus();
      return;
    }
    setPending(true);
    setFailure(null);
    try {
      await onConfirm(askPassword ? password : undefined);
      setPending(false);
      setOpen(false);
      setPassword("");
    } catch (error) {
      setFailure({ error, message: authErrorMessage(error) });
      setPassword("");
      setPending(false);
      inputRef.current?.focus();
    }
  };

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogTrigger asChild>
        <Button variant="destructive" size="sm" className="pointer-coarse:h-11">
          {label}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <form noValidate onSubmit={(event) => void onSubmit(event)} className="grid gap-4">
          <AlertDialogHeader>
            <AlertDialogTitle>{title}</AlertDialogTitle>
            <AlertDialogDescription>{description}</AlertDialogDescription>
          </AlertDialogHeader>
          {askPassword ? (
            <PasswordField
              ref={inputRef}
              label="Password"
              name="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              error={failure?.message}
            />
          ) : (
            failure && <FormAlert>{failure.message}</FormAlert>
          )}
          {failure && recovery?.(failure.error)}
          <AlertDialogFooter>
            <AlertDialogCancel type="button" disabled={pending}>
              Cancel
            </AlertDialogCancel>
            <Button type="submit" variant="destructive" disabled={pending}>
              {pending ? pendingLabel : label}
            </Button>
          </AlertDialogFooter>
        </form>
      </AlertDialogContent>
    </AlertDialog>
  );
}
