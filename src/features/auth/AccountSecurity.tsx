import { useQuery, useQueryClient } from "@tanstack/react-query";
import { MonitorIcon, SmartphoneIcon } from "lucide-react";
import { useRef, useState } from "react";
import { useServices } from "@/app/services";
import { ConfirmButton } from "@/components/ConfirmButton";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { FormAlert, StatusNote } from "@/features/auth/AuthLayout";
import { authErrorMessage, validateNewPassword, validatePassword } from "@/features/auth/authMessages";
import { describeDevice, lastActiveText } from "@/features/auth/deviceLabel";
import { PasswordField } from "@/features/auth/fields";
import { useSessionStore } from "@/features/auth/sessionStore";
import { useAuthForm } from "@/features/auth/useAuthForm";
import { type AuthDevice, PASSWORD_MIN } from "@/services/auth/types";
import { toAppError } from "@/services/errors";

const DEVICES_KEY = ["auth", "devices"] as const;
/** Buttons in this area reach 44px on touch screens. */
const TOUCH = "pointer-coarse:h-11";
const SUBHEADING = "font-bold outline-none";

/** A 401 means this browser's session has already ended (e.g. signed out from another device): sign this tab out. */
function endIfSignedOut(error: unknown): boolean {
  if (toAppError(error).status !== 401) return false;
  useSessionStore.getState().signedOut("expired");
  return true;
}

/** Current and new password; on success the server signs every other device out, so the device list is refreshed. */
export function ChangePasswordForm() {
  const { auth } = useServices();
  const queryClient = useQueryClient();
  const { formRef, errors, formError, pending, submit } = useAuthForm<"current" | "next">();
  const [changed, setChanged] = useState(false);

  const onSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    const data = new FormData(event.currentTarget);
    const current = String(data.get("currentPassword") ?? "");
    const next = String(data.get("newPassword") ?? "");
    setChanged(false);
    void submit(event, {
      errors: { current: validatePassword(current, "Enter your current password."), next: validateNewPassword(next) },
      send: async () => {
        await auth.changePassword(current, next);
        formRef.current?.reset();
        setChanged(true);
        void queryClient.invalidateQueries({ queryKey: DEVICES_KEY });
      },
      describe: (error) => (endIfSignedOut(error) ? null : authErrorMessage(error)),
    });
  };

  return (
    <div className="flex flex-col gap-4 px-5 py-4">
      <div>
        <h3 className={SUBHEADING}>Change password</h3>
        <p className="text-sm text-muted-foreground">Other devices are signed out, and we email you that the password changed.</p>
      </div>
      <form ref={formRef} noValidate onSubmit={onSubmit} className="flex max-w-md flex-col gap-4">
        <PasswordField label="Current password" name="currentPassword" autoComplete="current-password" error={errors.current} />
        <PasswordField
          label="New password"
          name="newPassword"
          autoComplete="new-password"
          hint={`At least ${PASSWORD_MIN} characters.`}
          error={errors.next}
        />
        {formError && <FormAlert>{formError}</FormAlert>}
        <StatusNote>{changed ? "Password changed. Other devices were signed out." : null}</StatusNote>
        {/* aria-disabled, not disabled: the button keeps focus while the request runs (useAuthForm ignores repeats). */}
        <Button type="submit" aria-disabled={pending} className={`self-start ${TOUCH}`}>
          {pending ? "Changing password…" : "Change password"}
        </Button>
      </form>
    </div>
  );
}

function DeviceRow({ device, busy, onSignOut }: { device: AuthDevice; busy: boolean; onSignOut: (label: string) => void }) {
  const { label, mobile } = describeDevice(device.userAgent);
  const Icon = mobile ? SmartphoneIcon : MonitorIcon;
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-md bg-foreground text-background">
        <Icon aria-hidden="true" className="size-[18px]" strokeWidth={1.75} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-bold">
          <span className="break-words">{label}</span>
          {device.current && <span className="rounded-md bg-muted px-2 py-0.5 text-xs font-bold">This device</span>}
        </p>
        <p className="text-sm text-muted-foreground">{lastActiveText(device.lastActiveAt)}</p>
      </div>
      {!device.current && (
        // The name starts with the visible words (WCAG 2.5.3) and says which device.
        <Button variant="outline" size="sm" className={TOUCH} disabled={busy} aria-label={`Sign out ${label}`} onClick={() => onSignOut(label)}>
          Sign out
        </Button>
      )}
    </li>
  );
}

/** The account's signed-in devices, with sign-out per device, for all other devices, and everywhere. */
export function DevicesSection() {
  const { auth } = useServices();
  const queryClient = useQueryClient();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [note, setNote] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const devices = useQuery({
    queryKey: DEVICES_KEY,
    queryFn: async () => {
      try {
        return await auth.listDevices();
      } catch (error) {
        endIfSignedOut(error);
        throw error;
      }
    },
    retry: false,
  });
  const hasOthers = devices.data?.some((device) => !device.current) ?? false;

  /** Runs one sign-out action, says how it went, refreshes the list and puts focus on its heading (rows may be gone). */
  const run = async (action: () => Promise<void>, success: string) => {
    setBusy(true);
    setNote(null);
    setProblem(null);
    try {
      await action();
      setNote(success);
    } catch (error) {
      if (endIfSignedOut(error)) return;
      setProblem(authErrorMessage(error));
    } finally {
      setBusy(false);
    }
    await queryClient.invalidateQueries({ queryKey: DEVICES_KEY });
    headingRef.current?.focus();
  };

  const signOutEverywhere = async () => {
    setProblem(null);
    try {
      await auth.revokeSessions();
      useSessionStore.getState().signedOut("everywhere");
    } catch (error) {
      if (!endIfSignedOut(error)) setProblem("Couldn't sign out everywhere. Check your connection and try again.");
    }
  };

  const retry = (
    <Button variant="outline" size="sm" className={TOUCH} onClick={() => void devices.refetch()}>
      Retry
    </Button>
  );

  let content: React.ReactNode;
  if (devices.isPending) {
    content = (
      <div role="status" aria-busy="true" aria-label="Loading devices" className="flex flex-col gap-2">
        <Skeleton className="h-14 w-full rounded-md" />
        <Skeleton className="h-14 w-full rounded-md" />
      </div>
    );
  } else if (devices.isError) {
    content = (
      <div className="flex flex-col items-start gap-3">
        <FormAlert>Couldn't load your devices. Check your connection and try again.</FormAlert>
        {retry}
      </div>
    );
  } else if (devices.data.length === 0) {
    content = (
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-sm text-muted-foreground">No signed-in devices found.</p>
        {retry}
      </div>
    );
  } else {
    content = (
      <ul aria-label="Signed-in devices" className="divide-y divide-border">
        {devices.data.map((device) => (
          <DeviceRow
            key={device.id}
            device={device}
            busy={busy}
            onSignOut={(label) => void run(() => auth.revokeDevice(device.id), `${label} was signed out.`)}
          />
        ))}
      </ul>
    );
  }

  return (
    <div className="flex flex-col gap-3 px-5 py-4">
      <div>
        <h3 ref={headingRef} tabIndex={-1} className={SUBHEADING}>
          Your devices
        </h3>
        <p className="text-sm text-muted-foreground">Browsers and apps signed in to your account.</p>
      </div>
      {content}
      {problem && <FormAlert>{problem}</FormAlert>}
      <StatusNote>{note}</StatusNote>
      <div className="flex flex-wrap gap-3 border-t border-border pt-4">
        <Button
          variant="outline"
          size="sm"
          className={TOUCH}
          disabled={busy || (devices.data !== undefined && !hasOthers)}
          onClick={() => void run(() => auth.revokeOtherSessions(), "Other devices were signed out.")}
        >
          Sign out of other devices
        </Button>
        <ConfirmButton
          variant="destructive"
          size="sm"
          className={TOUCH}
          disabled={busy}
          title="Sign out everywhere?"
          description="Every device signed in to your account is signed out, this one included. You'll need to sign in again."
          confirmLabel="Sign out everywhere"
          onConfirm={() => void signOutEverywhere()}
        >
          Sign out everywhere
        </ConfirmButton>
      </div>
      {devices.data !== undefined && !hasOthers && <p className="text-sm text-muted-foreground">No other devices are signed in.</p>}
    </div>
  );
}
