import { useQuery } from "@tanstack/react-query";
import { useServices } from "@/app/services";
import workletUrl from "@/features/voice/pcm16-worklet.ts?worker&url";
import type { LiveAsrError } from "@/features/voice/useRealtimeAsr";
import { os, runtime } from "@/platform/platform";
import { languagesQuery } from "@/features/languages/useSupportedLanguages";
import { type Gateway, toApiCode } from "@/services/gateway/gateway";
import { AUTO_DETECT } from "@/services/translation/types";

/** User copy for every live speech error (Voice and Conversation). */
export const ASR_ERRORS: Record<LiveAsrError, { title: string; body: string }> = {
  denied: {
    title: "Microphone access is off",
    body:
      runtime === "desktop" && os === "windows"
        ? "Turn on microphone access for desktop apps in Windows Settings > Privacy & security > Microphone."
        : runtime === "desktop" && os === "macos"
          ? "Allow Verba in System Settings > Privacy & Security > Microphone."
          : "Allow microphone access for this site from the icon in the address bar.",
  },
  "no-device": { title: "No microphone found", body: "Connect a microphone or headset, then try again." },
  unsupported: { title: "Live speech isn't available here", body: "This browser can't stream audio. Type your text instead." },
  failed: { title: "The microphone couldn't start", body: "It may be in use by another app. Close it and try again." },
  busy: { title: "Speech recognition is busy", body: "All live sessions are in use right now. Try again in a moment." },
  network: { title: "Connection lost", body: "The speech service disconnected. Check your connection and try again." },
  unauthorized: { title: "Session problem", body: "Your session ended. Try again; Verba will start a new one." },
  service: { title: "Live speech stopped", body: "The speech service ran into a problem. Try again in a moment." },
};

/**
 * Whether live speech can listen in `language`. Shares the languages query (and its fetch and cache) with
 * useSupportedLanguages, so it adds no request. Auto-detect, demo mode and a not-yet-loaded list count as yes.
 */
export function useAsrSupports(language: string): boolean {
  const { gateway } = useServices();
  const { data } = useQuery(languagesQuery(gateway));
  if (!data || language === AUTO_DETECT) return true;
  const code = toApiCode(language);
  return data.some((row) => row.code === code && row.asr != null);
}

let workletFetched = false;

/**
 * On intent (hover, focus, press of a mic button): gets the session token (cached by the gateway client) and warms
 * the HTTP cache for the audio worklet, so the click does not wait on them. It never opens the speech socket: a
 * socket starts a paid provider session.
 */
export function prewarmLiveSpeech(gateway: Gateway): void {
  // A failure here comes back, explained to the user, when the click asks for the token again.
  gateway.token().catch(() => undefined);
  if (workletFetched) return;
  workletFetched = true;
  fetch(workletUrl).catch(() => {
    workletFetched = false;
  });
}
