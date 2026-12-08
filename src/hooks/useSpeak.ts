import { useCallback, useEffect, useId } from "react";
import { toast } from "sonner";
import { useServices } from "@/app/services";
import { useSettingsStore } from "@/features/settings/settingsStore";
import { useSpeechVoices } from "@/hooks/useSpeechVoices";
import { isAbortError, userMessageFor } from "@/services/errors";
import { gatewayError, toApiCode } from "@/services/gateway/gateway";
import { findVoice, speak, stopSpeaking } from "@/services/speech/textToSpeech";

/** The one clip playing (or loading) app-wide: a second Listen never overlaps the first. */
let active: { key: string; owner: string; controller: AbortController; audio?: HTMLAudioElement } | null = null;

/** Recently spoken clips by language + text: a repeated Listen plays at once and costs no request. */
const MAX_CLIPS = 20;
/** A second click within this much playback is a double click, not a request to hear it again. */
const RESTART_AFTER_S = 0.5;
const clips = new Map<string, string>();

function rememberClip(key: string, url: string): void {
  clips.delete(key);
  clips.set(key, url);
  while (clips.size > MAX_CLIPS) {
    const [oldest, oldUrl] = clips.entries().next().value as [string, string];
    clips.delete(oldest);
    URL.revokeObjectURL(oldUrl);
  }
}

function stopGatewayAudio(): void {
  if (!active) return;
  active.controller.abort();
  active.audio?.pause();
  active = null;
}

/** Test hook: forget cached clips and the active clip. */
export function resetSpeechCache(): void {
  stopGatewayAudio();
  for (const url of clips.values()) URL.revokeObjectURL(url);
  clips.clear();
}

/**
 * Speaks text: the provider's voices through the gateway in live mode, falling back to the system's voices when
 * the gateway cannot speak it.
 */
export function useSpeak() {
  const { gateway } = useServices();
  const voices = useSpeechVoices();
  const rate = useSettingsStore((s) => s.speechRate);
  const owner = useId();

  // Leaving the screen that started a clip stops it.
  useEffect(
    () => () => {
      if (active?.owner === owner) stopGatewayAudio();
    },
    [owner],
  );

  const speakLocal = useCallback(
    (text: string, lang: string) => {
      const voice = findVoice(voices, lang);
      if (!voice) {
        toast.error("No voice is installed for this language.");
        return;
      }
      speak(text, lang, { voice, rate });
    },
    [voices, rate],
  );

  const speakText = useCallback(
    async (text: string, lang: string) => {
      const key = `${toApiCode(lang)}\n${text}`;
      // A double click (or a second Listen of the same text while it loads) must not start a second clip; a later
      // Listen while it plays starts it again from the beginning, without a new request.
      if (active?.key === key) {
        const playing = active.audio;
        if (playing && !playing.paused && playing.currentTime > RESTART_AFTER_S) playing.currentTime = 0;
        return;
      }
      stopGatewayAudio();
      stopSpeaking();
      if (!gateway) return speakLocal(text, lang);
      const entry: NonNullable<typeof active> = { key, owner, controller: new AbortController() };
      active = entry;
      try {
        let url = clips.get(key);
        if (url) rememberClip(key, url); // most recently used: never the next one evicted
        else {
          const response = await gateway.fetch("/v1/tts", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ text, language: toApiCode(lang) }),
            signal: entry.controller.signal,
          });
          if (!response.ok) throw await gatewayError(response);
          const blob = await response.blob();
          if (active !== entry) return; // superseded while loading: keep the cache (and the playing clip) as is
          url = URL.createObjectURL(blob);
          rememberClip(key, url);
        }
        if (active !== entry) return; // superseded while loading
        const audio = new Audio(url);
        audio.playbackRate = rate;
        const finish = () => {
          if (active === entry) active = null;
        };
        audio.onended = finish;
        audio.onerror = finish;
        audio.onpause = finish; // paused by the system (call, media key): the next Listen starts again
        entry.audio = audio;
        await audio.play();
      } catch (error) {
        if (active === entry) active = null;
        if (isAbortError(error)) return;
        if (findVoice(voices, lang)) speakLocal(text, lang);
        else toast.error(userMessageFor(error));
      }
    },
    [gateway, owner, rate, speakLocal, voices],
  );

  return {
    speak: speakText,
    stop: () => {
      stopGatewayAudio();
      stopSpeaking();
    },
    /** Live mode can always try the gateway; demo mode needs an installed system voice. */
    canSpeak: (lang: string) => Boolean(gateway) || Boolean(findVoice(voices, lang)),
  };
}
