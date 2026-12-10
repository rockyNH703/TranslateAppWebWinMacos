import { create } from "zustand";
import type { AuthUser } from "@/services/auth/types";

export type SessionStatus = "loading" | "error" | "signed-in" | "signed-out";

/** Why the sign-in screen is showing, so it can say so. */
export type SessionNotice = "signed-out" | "expired" | "deleted" | "other-tab" | "password-reset" | "everywhere";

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
