import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type RefObject, useEffect, useRef, useState } from "react";
import { useServices } from "@/app/services";

/** Shown by CaptchaSlot (fields.tsx) and returned by check(), so both say the same thing. */
export const CAPTCHA_LOAD_FAILED = "The security check couldn't load. Check your connection, then reload the page.";

/**
 * Loaded only by the screens that send a protected request (sign-in, sign-up, check email's resend, forgot password);
 * the server's CSP allows this origin.
 */
const TURNSTILE_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
/** Turnstile's normal widget is 300px wide; narrower cards get the compact one. */
const NORMAL_WIDGET_MIN_PX = 300;

interface TurnstileOptions {
  sitekey: string;
  theme: "light" | "dark";
  size: "flexible" | "compact";
  callback: (token: string) => void;
  "expired-callback": () => void;
  "timeout-callback": () => void;
  "error-callback": () => void;
}

interface TurnstileApi {
  render(container: HTMLElement, options: TurnstileOptions): string;
  reset(widgetId: string): void;
  remove(widgetId: string): void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let loading: Promise<TurnstileApi> | null = null;

function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  loading ??= new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = TURNSTILE_SRC;
    script.async = true;
    script.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error("Turnstile did not start")));
    script.onerror = () => {
      script.remove();
      loading = null; // a later screen may try again
      reject(new Error("Turnstile did not load"));
    };
    document.head.append(script);
  });
  return loading;
}

export interface Captcha {
  containerRef: RefObject<HTMLDivElement | null>;
  /** Empty when the server needs no check (demo mode): then nothing is loaded or shown. */
  siteKey: string;
  failed: boolean;
  /** Why the form can't be sent yet, or null. Waits for the site key if it is still on its way. */
  check: () => Promise<string | null>;
  token: () => string;
  /** A Turnstile token works once: call after every attempt. */
  reset: () => void;
}

/** Cloudflare Turnstile, rendered explicitly with the site key from GET /v1/auth/client-config. */
export function useCaptcha(): Captcha {
  const { auth } = useServices();
  const queryClient = useQueryClient();
  const configQuery = { queryKey: ["auth", "client-config"], queryFn: () => auth.clientConfig(), staleTime: Number.POSITIVE_INFINITY };
  const config = useQuery(configQuery);
  const siteKey = config.data?.turnstileSiteKey ?? "";
  const containerRef = useRef<HTMLDivElement>(null);
  const widgetRef = useRef<string | null>(null);
  const tokenRef = useRef("");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!siteKey || !container) return;
    let cancelled = false;
    loadTurnstile().then(
      (api) => {
        if (cancelled) return;
        widgetRef.current = api.render(container, {
          sitekey: siteKey,
          theme: document.documentElement.classList.contains("dark") ? "dark" : "light",
          size: container.clientWidth > 0 && container.clientWidth < NORMAL_WIDGET_MIN_PX ? "compact" : "flexible",
          callback: (token) => {
            tokenRef.current = token;
            setFailed(false);
          },
          "expired-callback": () => (tokenRef.current = ""),
          "timeout-callback": () => (tokenRef.current = ""),
          "error-callback": () => {
            tokenRef.current = "";
            setFailed(true);
          },
        });
      },
      () => !cancelled && setFailed(true),
    );
    return () => {
      cancelled = true;
      if (widgetRef.current) window.turnstile?.remove(widgetRef.current);
      widgetRef.current = null;
      tokenRef.current = "";
    };
  }, [siteKey]);

  return {
    containerRef,
    siteKey,
    failed,
    check: async () => {
      let key: string;
      try {
        // The cached answer, the one on its way, or a new request after a failure.
        key = (await queryClient.ensureQueryData(configQuery)).turnstileSiteKey;
      } catch {
        return "Can't reach Verba. Check your connection and try again.";
      }
      if (!key) return null;
      if (failed) return CAPTCHA_LOAD_FAILED;
      return tokenRef.current ? null : "Complete the security check, then try again.";
    },
    token: () => tokenRef.current,
    reset: () => {
      tokenRef.current = "";
      if (widgetRef.current) window.turnstile?.reset(widgetRef.current);
    },
  };
}
