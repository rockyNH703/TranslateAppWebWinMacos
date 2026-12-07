import { AppError } from "@/services/errors";
import {
  AUTO_DETECT,
  type TranslateRequest,
  type TranslateResult,
  type TranslationService,
} from "@/services/translation/types";

/**
 * Demo adapter used until the real API is connected. It never touches the network.
 * - A small phrasebook of real translations makes the demo feel right for common phrases.
 * - Anything else comes back clearly marked, e.g. "[PT] your text", so no one mistakes it for a translation.
 */
const PHRASEBOOK: Record<string, Record<string, string>> = {
  hello: { es: "Hola", fr: "Bonjour", de: "Hallo", pt: "Olá", it: "Ciao", ja: "こんにちは" },
  "thank you": { es: "Gracias", fr: "Merci", de: "Danke", pt: "Obrigado", it: "Grazie", ja: "ありがとうございます" },
  "good morning": { es: "Buenos días", fr: "Bonjour", de: "Guten Morgen", pt: "Bom dia", it: "Buongiorno", ja: "おはようございます" },
  "where is the nearest pharmacy?": {
    es: "¿Dónde está la farmacia más cercana?",
    fr: "Où est la pharmacie la plus proche ?",
    de: "Wo ist die nächste Apotheke?",
    pt: "Onde fica a farmácia mais próxima?",
    it: "Dov'è la farmacia più vicina?",
    ja: "一番近い薬局はどこですか？",
  },
  "how much does this cost?": {
    es: "¿Cuánto cuesta esto?",
    fr: "Combien ça coûte ?",
    de: "Wie viel kostet das?",
    pt: "Quanto custa isto?",
    it: "Quanto costa questo?",
    ja: "これはいくらですか？",
  },
  "the bill, please": {
    es: "La cuenta, por favor",
    fr: "L'addition, s'il vous plaît",
    de: "Die Rechnung, bitte",
    pt: "A conta, por favor",
    it: "Il conto, per favore",
    ja: "お会計をお願いします",
  },
  "do you speak english?": {
    es: "¿Habla inglés?",
    fr: "Parlez-vous anglais ?",
    de: "Sprechen Sie Englisch?",
    pt: "Fala inglês?",
    it: "Parla inglese?",
    ja: "英語を話せますか？",
  },
};

const normalise = (text: string) => text.trim().toLowerCase().replace(/\s+/g, " ");

/** Phrase in any language -> { english key, language }. */
const REVERSE = new Map<string, { key: string; lang: string }>();
for (const [key, translations] of Object.entries(PHRASEBOOK)) {
  REVERSE.set(key, { key, lang: "en" });
  for (const [lang, phrase] of Object.entries(translations)) {
    if (!REVERSE.has(normalise(phrase))) REVERSE.set(normalise(phrase), { key, lang });
  }
}

/** Script-based guess for the demo; the real service does proper detection. */
export function guessLanguage(text: string): string {
  const known = REVERSE.get(normalise(text));
  if (known) return known.lang;
  if (/[぀-ヿ]/.test(text)) return "ja";
  if (/[가-힯]/.test(text)) return "ko";
  if (/[一-鿿]/.test(text)) return "zh-Hans";
  if (/[Ѐ-ӿ]/.test(text)) return "ru";
  if (/[؀-ۿ]/.test(text)) return "ar";
  if (/[֐-׿]/.test(text)) return "he";
  if (/[Ͱ-Ͽ]/.test(text)) return "el";
  if (/[฀-๿]/.test(text)) return "th";
  if (/[ऀ-ॿ]/.test(text)) return "hi";
  return "en";
}

function tag(code: string): string {
  return code.split("-")[0].toUpperCase();
}

function translateText(text: string, source: string, target: string): string {
  if (source === target) return text;
  const known = REVERSE.get(normalise(text));
  if (known) {
    if (target === "en") return known.key.charAt(0).toUpperCase() + known.key.slice(1);
    const phrase = PHRASEBOOK[known.key][target];
    if (phrase) return phrase;
  }
  return `[${tag(target)}] ${text.trim()}`;
}

function wait(ms: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new AppError("aborted", "The request was cancelled."));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new AppError("aborted", "The request was cancelled."));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export interface MockTranslationOptions {
  /** Simulated network latency. */
  latencyMs?: number;
  /** Lets tests force a failure for a given request. */
  failWith?: (request: TranslateRequest) => AppError | null;
}

export function createMockTranslationService(options: MockTranslationOptions = {}): TranslationService {
  const latencyMs = options.latencyMs ?? 350;
  return {
    kind: "mock",
    async translate(request: TranslateRequest): Promise<TranslateResult> {
      await wait(latencyMs, request.signal);
      const failure = options.failWith?.(request);
      if (failure) throw failure;
      const text = request.text.trim();
      if (!text) throw new AppError("invalid-request", "Nothing to translate.");
      const detected = request.source === AUTO_DETECT;
      const source = detected ? guessLanguage(text) : request.source;
      return { text: translateText(text, source, request.target), source, target: request.target, detected };
    },
  };
}
