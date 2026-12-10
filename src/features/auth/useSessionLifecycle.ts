import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { useLocation } from "wouter";
import { useServices } from "@/app/services";
import { clearContent } from "@/features/auth/clearContent";
import { SIGN_IN_PATH } from "@/features/auth/routes";
import { useSessionStore } from "@/features/auth/sessionStore";

/** Tabs of this app tell each other about a sign-out (same origin only). */
export const AUTH_CHANNEL = "verba.auth";
const SIGNED_OUT = "signed-out";
/** A tab coming back re-checks its session at most this often (another device may have signed it out). */
const RECHECK_INTERVAL_MS = 60_000;

/**
 * Wired once at the root: restores the session on load (and on "Try again"), and when the session ends for any reason
 * (sign-out, expiry, account deletion, another tab) clears all content, tells the other tabs, and replaces the
 * current history entry with Sign in so Back cannot bring the old screen back.
 */
export function useSessionLifecycle(): void {
  const { auth, gateway } = useServices();
  const queryClient = useQueryClient();
  const [, navigate] = useLocation();
  const status = useSessionStore((s) => s.status);

  useEffect(() => {
    if (status !== "loading") return;
    let cancelled = false;
    const session = useSessionStore.getState();
    auth.getSession().then(
      (user) => {
        if (cancelled) return;
        if (user) session.signedIn(user);
        else session.signedOut();
      },
      () => !cancelled && session.failed(),
    );
    return () => {
      cancelled = true;
    };
  }, [auth, status]);

  useEffect(() => {
    const channel = typeof BroadcastChannel === "function" ? new BroadcastChannel(AUTH_CHANNEL) : null;
    if (channel) {
      channel.onmessage = (event: MessageEvent) => {
        if (event.data === SIGNED_OUT) useSessionStore.getState().signedOut("other-tab");
      };
    }
    const unsubscribe = useSessionStore.subscribe((state, previous) => {
      if (previous.status !== "signed-in" || state.status !== "signed-out") return;
      clearContent(queryClient, gateway);
      if (state.notice !== "other-tab") channel?.postMessage(SIGNED_OUT);
      navigate(SIGN_IN_PATH, { replace: true });
    });
    // A page restored from the back-forward cache missed any sign-out broadcast while frozen: ask the server again.
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) useSessionStore.getState().checking();
    };
    window.addEventListener("pageshow", onPageShow);
    return () => {
      unsubscribe();
      channel?.close();
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [gateway, navigate, queryClient]);

  // A tab coming back to the front asks the server quietly (no loading screen): if this device was signed out from
  // another one (Your devices, Sign out everywhere, a password change), it signs out here too. A failed check (offline)
  // changes nothing; the gateway's 401 still catches an ended session on the next request.
  useEffect(() => {
    if (status !== "signed-in") return;
    let lastCheck = Date.now();
    let cancelled = false;
    const onVisibilityChange = () => {
      if (document.visibilityState !== "visible" || Date.now() - lastCheck < RECHECK_INTERVAL_MS) return;
      lastCheck = Date.now();
      auth.getSession().then(
        (user) => {
          if (!cancelled && !user) useSessionStore.getState().signedOut("expired");
        },
        () => undefined,
      );
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [auth, status]);
}
