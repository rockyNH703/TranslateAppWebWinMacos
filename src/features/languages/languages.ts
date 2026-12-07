import { AUTO_DETECT } from "@/services/translation/types";

export interface Language {
  /** BCP 47 code, e.g. "pt" or "zh-Hans". */
  code: string;
  name: string;
  nativeName: string;
  rtl?: boolean;
}

// [code, English name, native name, right-to-left]
const DATA: ReadonlyArray<readonly [string, string, string, boolean?]> = [
  ["af", "Afrikaans", "Afrikaans"],
  ["sq", "Albanian", "Shqip"],
  ["am", "Amharic", "አማርኛ"],
  ["ar", "Arabic", "العربية", true],
  ["hy", "Armenian", "Հայերեն"],
  ["as", "Assamese", "অসমীয়া"],
  ["az", "Azerbaijani", "Azərbaycan"],
  ["eu", "Basque", "Euskara"],
  ["be", "Belarusian", "Беларуская"],
  ["bn", "Bengali", "বাংলা"],
  ["bs", "Bosnian", "Bosanski"],
  ["bg", "Bulgarian", "Български"],
  ["my", "Burmese", "မြန်မာ"],
  ["ca", "Catalan", "Català"],
  ["ceb", "Cebuano", "Cebuano"],
  ["zh-Hans", "Chinese (Simplified)", "简体中文"],
  ["zh-Hant", "Chinese (Traditional)", "繁體中文"],
  ["hr", "Croatian", "Hrvatski"],
  ["cs", "Czech", "Čeština"],
  ["da", "Danish", "Dansk"],
  ["nl", "Dutch", "Nederlands"],
  ["en", "English", "English"],
  ["eo", "Esperanto", "Esperanto"],
  ["et", "Estonian", "Eesti"],
  ["fil", "Filipino", "Filipino"],
  ["fi", "Finnish", "Suomi"],
  ["fr", "French", "Français"],
  ["gl", "Galician", "Galego"],
  ["ka", "Georgian", "ქართული"],
  ["de", "German", "Deutsch"],
  ["el", "Greek", "Ελληνικά"],
  ["gu", "Gujarati", "ગુજરાતી"],
  ["ht", "Haitian Creole", "Kreyòl ayisyen"],
  ["ha", "Hausa", "Hausa"],
  ["he", "Hebrew", "עברית", true],
  ["hi", "Hindi", "हिन्दी"],
  ["hu", "Hungarian", "Magyar"],
  ["is", "Icelandic", "Íslenska"],
  ["ig", "Igbo", "Igbo"],
  ["id", "Indonesian", "Bahasa Indonesia"],
  ["ga", "Irish", "Gaeilge"],
  ["it", "Italian", "Italiano"],
  ["ja", "Japanese", "日本語"],
  ["jv", "Javanese", "Basa Jawa"],
  ["kn", "Kannada", "ಕನ್ನಡ"],
  ["kk", "Kazakh", "Қазақ тілі"],
  ["km", "Khmer", "ខ្មែរ"],
  ["ko", "Korean", "한국어"],
  ["ku", "Kurdish", "Kurdî"],
  ["ky", "Kyrgyz", "Кыргызча"],
  ["lo", "Lao", "ລາວ"],
  ["la", "Latin", "Latina"],
  ["lv", "Latvian", "Latviešu"],
  ["lt", "Lithuanian", "Lietuvių"],
  ["lb", "Luxembourgish", "Lëtzebuergesch"],
  ["mk", "Macedonian", "Македонски"],
  ["mg", "Malagasy", "Malagasy"],
  ["ms", "Malay", "Bahasa Melayu"],
  ["ml", "Malayalam", "മലയാളം"],
  ["mt", "Maltese", "Malti"],
  ["mi", "Maori", "Te Reo Māori"],
  ["mr", "Marathi", "मराठी"],
  ["mn", "Mongolian", "Монгол"],
  ["ne", "Nepali", "नेपाली"],
  ["nb", "Norwegian", "Norsk bokmål"],
  ["or", "Odia", "ଓଡ଼ିଆ"],
  ["ps", "Pashto", "پښتو", true],
  ["fa", "Persian", "فارسی", true],
  ["pl", "Polish", "Polski"],
  ["pt", "Portuguese", "Português"],
  ["pa", "Punjabi", "ਪੰਜਾਬੀ"],
  ["ro", "Romanian", "Română"],
  ["ru", "Russian", "Русский"],
  ["sm", "Samoan", "Gagana Sāmoa"],
  ["gd", "Scottish Gaelic", "Gàidhlig"],
  ["sr", "Serbian", "Српски"],
  ["sn", "Shona", "chiShona"],
  ["sd", "Sindhi", "سنڌي", true],
  ["si", "Sinhala", "සිංහල"],
  ["sk", "Slovak", "Slovenčina"],
  ["sl", "Slovenian", "Slovenščina"],
  ["so", "Somali", "Soomaali"],
  ["es", "Spanish", "Español"],
  ["su", "Sundanese", "Basa Sunda"],
  ["sw", "Swahili", "Kiswahili"],
  ["sv", "Swedish", "Svenska"],
  ["tg", "Tajik", "Тоҷикӣ"],
  ["ta", "Tamil", "தமிழ்"],
  ["tt", "Tatar", "Татар"],
  ["te", "Telugu", "తెలుగు"],
  ["th", "Thai", "ไทย"],
  ["tr", "Turkish", "Türkçe"],
  ["tk", "Turkmen", "Türkmen"],
  ["uk", "Ukrainian", "Українська"],
  ["ur", "Urdu", "اردو", true],
  ["ug", "Uyghur", "ئۇيغۇرچە", true],
  ["uz", "Uzbek", "Oʻzbek"],
  ["vi", "Vietnamese", "Tiếng Việt"],
  ["cy", "Welsh", "Cymraeg"],
  ["xh", "Xhosa", "isiXhosa"],
  ["yi", "Yiddish", "ייִדיש", true],
  ["yo", "Yoruba", "Yorùbá"],
  ["zu", "Zulu", "isiZulu"],
];

export const LANGUAGES: readonly Language[] = DATA.map(([code, name, nativeName, rtl]) => ({
  code,
  name,
  nativeName,
  ...(rtl ? { rtl } : {}),
}));

const BY_CODE = new Map(LANGUAGES.map((language) => [language.code, language]));

export const POPULAR_CODES: readonly string[] = ["en", "es", "fr", "de", "pt", "it", "zh-Hans", "ja", "ko", "ar", "hi", "ru"];

export function getLanguage(code: string): Language | undefined {
  return BY_CODE.get(code);
}

export function isKnownLanguage(code: unknown): code is string {
  return typeof code === "string" && BY_CODE.has(code);
}

export function languageName(code: string): string {
  if (code === AUTO_DETECT) return "Detect language";
  return BY_CODE.get(code)?.name ?? code;
}

/** Short tag shown in Glossa's mono chips: "EN", "PT", "ZH", "FIL". */
export function languageTag(code: string): string {
  if (code === AUTO_DETECT) return "AUTO";
  return code.split("-")[0].toUpperCase();
}

export function isRtl(code: string): boolean {
  return BY_CODE.get(code)?.rtl === true;
}

const fold = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();

/** Case- and accent-insensitive search over English name, native name and code. Name prefixes rank first. */
export function searchLanguages(query: string, list: readonly Language[] = LANGUAGES): Language[] {
  const q = fold(query);
  if (!q) return [...list];
  const scored: Array<{ language: Language; score: number }> = [];
  for (const language of list) {
    const name = fold(language.name);
    const native = fold(language.nativeName);
    const code = language.code.toLowerCase();
    let score = -1;
    if (code === q) score = 0;
    else if (name.startsWith(q)) score = 1;
    else if (native.startsWith(q)) score = 2;
    else if (name.includes(q) || native.includes(q)) score = 3;
    if (score >= 0) scored.push({ language, score });
  }
  return scored.sort((a, b) => a.score - b.score || a.language.name.localeCompare(b.language.name)).map((s) => s.language);
}
