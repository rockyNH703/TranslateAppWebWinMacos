import { useCallback } from "react";
import { toast } from "sonner";
import { useServices } from "@/app/services";
import { useSettingsStore } from "@/features/settings/settingsStore";
import { useSpeechVoices } from "@/hooks/useSpeechVoices";
import { isAbortError, userMessageFor } from "@/services/errors";
import { gatewayError, toApiCode } from "@/services/gateway/gateway";
import { findVoice, speak, stopSpeaking } from "@/services/speech/textToSpeech";

let current: { audio: HTMLAudioElement; url: string; controller: AbortController } | null = null;

function stopGatewayAudio(): void {
  if (!current) return;
  current.controller.abort();
  current.audio.pause();
  URL.revokeObjectURL(current.url);
  current = null;
}

/**
 * Speaks text: OllaLink voices through the gateway in live mode (Gradium Phonon, Paradee, Maya, VoxCPM2 by
 * language), falling back to the system's voices when the gateway cannot speak it.
 */
export function useSpeak() {
  const { gateway } = useServices();
  const voices = useSpeechVoices();
  const rate = useSettingsStore((s) => s.speechRate);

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
      stopGatewayAudio();
      stopSpeaking();
      if (!gateway) return speakLocal(text, lang);
      const controller = new AbortController();
      try {
        const response = await gateway.fetch("/v1/tts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text, language: toApiCode(lang) }),
          signal: controller.signal,
        });
        if (!response.ok) throw await gatewayError(response);
        const url = URL.createObjectURL(await response.blob());
        const audio = new Audio(url);
        audio.playbackRate = rate;
        audio.onended = () => stopGatewayAudio();
        current = { audio, url, controller };
        await audio.play();
      } catch (error) {
        if (isAbortError(error)) return;
        if (findVoice(voices, lang)) speakLocal(text, lang);
        else toast.error(userMessageFor(error));
      }
    },
    [gateway, rate, speakLocal, voices],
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
