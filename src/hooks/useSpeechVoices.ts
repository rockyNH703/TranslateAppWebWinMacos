import { useSyncExternalStore } from "react";
import { isSpeechSynthesisSupported } from "@/services/speech/textToSpeech";

const EMPTY: SpeechSynthesisVoice[] = [];
let cached: SpeechSynthesisVoice[] = EMPTY;

function subscribe(onChange: () => void): () => void {
  if (!isSpeechSynthesisSupported()) return () => {};
  const synth = window.speechSynthesis;
  const update = () => {
    cached = synth.getVoices();
    onChange();
  };
  synth.addEventListener("voiceschanged", update);
  update();
  return () => synth.removeEventListener("voiceschanged", update);
}

/** The installed text-to-speech voices; voices load asynchronously in most engines. */
export function useSpeechVoices(): SpeechSynthesisVoice[] {
  return useSyncExternalStore(subscribe, () => cached, () => EMPTY);
}
