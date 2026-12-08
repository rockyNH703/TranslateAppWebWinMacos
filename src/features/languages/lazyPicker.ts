import { preloadable } from "@/lib/preloadable";

/** The language picker, split from the main bundle and prefetched while the app is idle (see App). */
export const LazyLanguagePicker = preloadable(() => import("@/features/languages/LanguagePicker").then((m) => ({ default: m.LanguagePicker })));
