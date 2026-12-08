import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { useShallow } from "zustand/react/shallow";
import { useServices } from "@/app/services";
import { type NewHistoryEntry, useHistoryStore } from "@/features/history/historyStore";
import { useSettingsStore } from "@/features/settings/settingsStore";
import { useTranslatorStore } from "@/features/translate/translatorStore";
import { AppError, toAppError } from "@/services/errors";
import type { TranslateResult } from "@/services/translation/types";

/** A translation counts as "kept" (and goes to history) once the text has rested this long. */
export const HISTORY_SETTLE_MS = 1500;

// A timed-out request is not retried automatically: it already waited 15 s and may still be billed upstream.
const RETRYABLE = new Set(["network", "server"]);
const OFFLINE = new AppError("network", "You're offline.");
const BUSY_RETRY_MS = 1000;

/** Network and server failures, and the provider's brief "busy" (503), get one more try; our own 429s do not. */
function isRetryable(error: AppError): boolean {
  return RETRYABLE.has(error.kind) || (error.kind === "rate-limited" && error.status === 503);
}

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
    retry: (count, error) => count < 1 && isRetryable(toAppError(error)),
    retryDelay: (_count, error) => (toAppError(error).status === 503 ? BUSY_RETRY_MS : 0),
  });

  const settled = query.isSuccess && !query.isPlaceholderData ? query.data : undefined;

  // A translation the user has seen is recorded once the text rests, or right away when they leave the screen.
  const pending = useRef<NewHistoryEntry | null>(null);
  useEffect(() => {
    if (!settled || !saveHistory) return;
    const entry: NewHistoryEntry = {
      kind: "text",
      sourceText: requestText,
      translatedText: settled.text,
      source: settled.source,
      target: settled.target,
    };
    pending.current = entry;
    const timer = setTimeout(() => {
      addHistory(entry);
      pending.current = null;
    }, HISTORY_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [settled, saveHistory, addHistory, requestText]);
  useEffect(
    () => () => {
      if (pending.current) addHistory(pending.current);
      pending.current = null;
    },
    [addHistory],
  );

  const hasRequest = requestText.length > 0;
  // Offline, TanStack Query parks the request (and resumes it when the connection returns): say so instead of
  // showing an endless "Translating…".
  const waitingForNetwork = hasRequest && query.fetchStatus === "paused" && (query.isPending || query.isPlaceholderData);
  return {
    requestText,
    result: hasRequest ? query.data : undefined,
    isStale: hasRequest && query.isPlaceholderData && !waitingForNetwork,
    isLoading: hasRequest && query.isPending && !waitingForNetwork,
    error: waitingForNetwork ? OFFLINE : hasRequest && query.isError ? query.error : null,
    retry: () => void query.refetch(),
  };
}
