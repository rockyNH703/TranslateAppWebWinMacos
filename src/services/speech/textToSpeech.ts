/** Local text-to-speech through the Web Speech API (available in WebView2, WKWebView and modern browsers). */
export function isSpeechSynthesisSupported(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;
}

/** Best installed voice for a language code such as "pt" or "zh-Hans". */
export function findVoice(voices: readonly SpeechSynthesisVoice[], code: string): SpeechSynthesisVoice | undefined {
  const base = code.split("-")[0].toLowerCase();
  const matches = voices.filter((voice) => voice.lang.toLowerCase().split(/[-_]/)[0] === base);
  return matches.find((voice) => voice.localService) ?? matches[0];
}

export interface SpeakOptions {
  voice?: SpeechSynthesisVoice;
  rate?: number;
  onEnd?: () => void;
}

/** Speaks `text`, interrupting anything already playing. */
export function speak(text: string, lang: string, options: SpeakOptions = {}): void {
  if (!isSpeechSynthesisSupported()) return;
  const synth = window.speechSynthesis;
  synth.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = options.voice?.lang ?? lang;
  if (options.voice) utterance.voice = options.voice;
  utterance.rate = options.rate ?? 1;
  utterance.onend = () => options.onEnd?.();
  utterance.onerror = () => options.onEnd?.();
  synth.speak(utterance);
}

export function stopSpeaking(): void {
  if (isSpeechSynthesisSupported()) window.speechSynthesis.cancel();
}
