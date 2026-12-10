import { create } from "zustand";
import type { AuthUser } from "@/services/auth/types";
import { toAppError } from "@/services/errors";

export type SessionStatus = "loading" | "error" | "signed-in" | "signed-out";

/** Why the sign-in screen is showing, so it can say so. */
export type SessionNotice = "signed-out" | "expired" | "deleted" | "other-tab" | "password-reset" | "everywhere" | "two-factor-expired";

interface SessionState {
  status: SessionStatus;
  user: AuthUser | null;
  notice: SessionNotice | null;
  /** The address a confirmation link was (or must be) sent to; memory only. */
  pendingEmail: string | null;
  /** True when the user tried to sign in before confirming that address. */
  pendingUnverified: boolean;
  checking: () => void;
  failed: () => void;
  signedIn: (user: AuthUser) => void;
  /** Ends the session in this tab. Leaving "signed-in" clears all content (see useSessionLifecycle). */
  signedOut: (notice?: SessionNotice) => void;
  setNotice: (notice: SessionNotice | null) => void;
  awaitConfirmation: (email: string, unverified?: boolean) => void;
}

export const useSessionStore = create<SessionState>()((set) => ({
  status: "loading",
  user: null,
  notice: null,
  pendingEmail: null,
  pendingUnverified: false,
  checking: () => set({ status: "loading" }),
  failed: () => set({ status: "error", user: null }),
  signedIn: (user) => set({ status: "signed-in", user, notice: null, pendingEmail: null, pendingUnverified: false }),
  // The reason the session ended first is the one shown: a late 401 after a sign-out does not turn it into "expired".
  signedOut: (notice) =>
    set((s) => ({ status: "signed-out", user: null, notice: s.status === "signed-in" ? (notice ?? "signed-out") : (s.notice ?? notice ?? null) })),
  setNotice: (notice) => set({ notice }),
  awaitConfirmation: (email, unverified = false) => set({ pendingEmail: email, pendingUnverified: unverified }),
}));

/** 401s that refuse a code, not the session. */
const CODE_REFUSALS = new Set(["INVALID_CODE", "INVALID_BACKUP_CODE", "INVALID_TWO_FACTOR_COOKIE"]);

/** A 401 means this browser's session has already ended (e.g. signed out from another device): sign this tab out. */
export function endIfSignedOut(error: unknown): boolean {
  const { status, code } = toAppError(error);
  if (status !== 401 || (code && CODE_REFUSALS.has(code))) return false;
  useSessionStore.getState().signedOut("expired");
  return true;
}
