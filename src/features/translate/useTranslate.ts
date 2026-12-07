import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { useShallow } from "zustand/react/shallow";
import { useServices } from "@/app/services";
import { useHistoryStore } from "@/features/history/historyStore";
import { useSettingsStore } from "@/features/settings/settingsStore";
import { useTranslatorStore } from "@/features/translate/translatorStore";
import { toAppError } from "@/services/errors";
import type { TranslateResult } from "@/services/translation/types";

/** A translation counts as "kept" (and goes to history) once the text has rested this long. */
export const HISTORY_SETTLE_MS = 1500;

const RETRYABLE = new Set(["network", "timeout", "server"]);

export interface TranslateView {
  requestText: string;
  result: TranslateResult | undefined;
  /** True while the shown result belongs to an older request. */
  isStale: boolean;
  isLoading: boolean;
  error: unknown;
  retry: () => void;
}

export function useTranslate(): TranslateView {
  const { translation } = useServices();
  const requestText = useTranslatorStore((s) => s.requestText);
  const { source, target, saveHistory } = useSettingsStore(
    useShallow((s) => ({ source: s.sourceLanguage, target: s.targetLanguage, saveHistory: s.saveHistory })),
  );
  const addHistory = useHistoryStore((s) => s.add);

  const query = useQuery({
    queryKey: ["translate", translation.kind, source, target, requestText],
    queryFn: ({ signal }) => translation.translate({ text: requestText, source, target, signal }),
    enabled: requestText.length > 0,
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 10 * 60_000,
    placeholderData: keepPreviousData,
    retry: (count, error) => count < 1 && RETRYABLE.has(toAppError(error).kind),
  });

  const settled = query.isSuccess && !query.isPlaceholderData ? query.data : undefined;

  useEffect(() => {
    if (!settled || !saveHistory) return;
    const timer = setTimeout(() => {
      addHistory({
        kind: "text",
        sourceText: requestText,
        translatedText: settled.text,
        source: settled.source,
        target: settled.target,
      });
    }, HISTORY_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [settled, saveHistory, addHistory, requestText]);

  const hasRequest = requestText.length > 0;
  return {
    requestText,
    result: hasRequest ? query.data : undefined,
    isStale: hasRequest && query.isPlaceholderData,
    isLoading: hasRequest && query.isPending,
    error: hasRequest && query.isError ? query.error : null,
    retry: () => void query.refetch(),
  };
}
