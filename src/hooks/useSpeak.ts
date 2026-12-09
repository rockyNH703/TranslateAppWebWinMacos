import { useCallback, useEffect, useId } from "react";
import { toast } from "sonner";
import { useServices } from "@/app/services";
import { useSettingsStore } from "@/features/settings/settingsStore";
import { useSpeechVoices } from "@/hooks/useSpeechVoices";
import { AppError, isAbortError, userMessageFor } from "@/services/errors";
import { gatewayError, toApiCode } from "@/services/gateway/gateway";
import { mp3MediaSource, releaseAudio, STALL_MS, streamMp3 } from "@/services/speech/mp3Stream";
import { findVoice, speak, stopSpeaking } from "@/services/speech/textToSpeech";

/** The one clip playing (or loading) app-wide: a second Listen never overlaps the first. */
let active: { key: string; owner: string; controller: AbortController; startedAt: number; audio?: HTMLAudioElement } | null = null;

/** Recently spoken clips by language + text: a repeated Listen plays at once and costs no request. */
const MAX_CLIPS = 20;
/** A second click within this much playback is a double click, not a request to hear it again. */
const RESTART_AFTER_S = 0.5;
/** A second click this soon after the first, while the clip still loads, is a double click; later it starts over. */
const DOUBLE_CLICK_MS = 1500;
const clips = new Map<string, string>();

function rememberClip(key: string, url: string): void {
  const previous = clips.get(key);
  if (previous && previous !== url) URL.revokeObjectURL(previous);
  clips.delete(key);
  clips.set(key, url);
  while (clips.size > MAX_CLIPS) {
    const [oldest, oldUrl] = clips.entries().next().value as [string, string];
    clips.delete(oldest);
    URL.revokeObjectURL(oldUrl);
  }
}

function stopGatewayAudio(): void {
  const current = active;
  if (!current) return;
  active = null;
  current.controller.abort(); // also stops a streaming clip's download and detaches its MediaSource
  current.audio?.pause();
}

/** Makes `audio` the entry's clip; it frees the app-wide slot when it ends, fails or is paused by the system. */
function attachAudio(entry: NonNullable<typeof active>, audio: HTMLAudioElement, rate: number): HTMLAudioElement {
  audio.defaultPlaybackRate = rate; // kept across a later `src` change, unlike playbackRate
  audio.playbackRate = rate;
  const finish = () => {
    if (active === entry && entry.audio === audio) active = null;
  };
  audio.onended = finish;
  audio.onerror = finish;
  audio.onpause = () => {
    // Paused by the system (call, media key): stop its download too, so the next Listen starts cleanly.
    if (active === entry && entry.audio === audio && !audio.ended) entry.controller.abort();
    finish();
  };
  entry.audio = audio;
  return audio;
}

/** The whole-clip download must not hang forever either (the gateway's timeout covers the headers only). */
function withStallLimit<T>(pending: Promise<T>, controller: AbortController): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stalled = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new AppError("timeout", "The voice stopped arriving."));
    }, STALL_MS);
  });
  return Promise.race([pending, stalled]).finally(() => clearTimeout(timer));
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
        if (playing && !playing.paused) {
          if (playing.currentTime > RESTART_AFTER_S) playing.currentTime = 0;
          return;
        }
        if (performance.now() - active.startedAt < DOUBLE_CLICK_MS) return;
        // Still no sound well after the first click (slow or stuck): this click starts it over.
      }
      stopGatewayAudio();
      stopSpeaking();
      if (!gateway) return speakLocal(text, lang);
      const entry: NonNullable<typeof active> = { key, owner, controller: new AbortController(), startedAt: performance.now() };
      active = entry;
      const playUrl = (url: string, at = 0) => {
        const audio = attachAudio(entry, new Audio(url), rate);
        if (at > 0) audio.currentTime = at;
        return audio.play();
      };
      try {
        const cached = clips.get(key);
        if (cached) {
          rememberClip(key, cached); // most recently used: never the next one evicted
          return await playUrl(cached);
        }
        const response = await gateway.fetch("/v1/tts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text, language: toApiCode(lang) }),
          signal: entry.controller.signal,
        });
        if (!response.ok) throw await gatewayError(response);
        if (active !== entry) return; // superseded while loading: keep the cache (and the playing clip) as is
        const Source = mp3MediaSource();
        if (!Source || !response.body) {
          // No progressive MP3 playback here: play the clip once it has all arrived.
          const blob = await withStallLimit(response.blob(), entry.controller);
          if (active !== entry) return;
          const url = URL.createObjectURL(blob);
          rememberClip(key, url);
          return await playUrl(url);
        }
        const audio = attachAudio(entry, new Audio(), rate);
        const { clip, streamed } = await streamMp3(audio, response.body, entry.controller.signal, Source);
        if (!clip) return; // the network broke mid-stream: what arrived plays on, nothing is cached
        const url = URL.createObjectURL(clip);
        rememberClip(key, url);
        if (streamed) return;
        // The MediaSource refused the data (or never opened): play the collected clip from where it got to.
        const resume = active === entry || (active === null && audio.error !== null);
        const at = audio.currentTime;
        releaseAudio(audio);
        if (!resume) return; // paused by the system meanwhile
        active = entry;
        await playUrl(url, at);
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
