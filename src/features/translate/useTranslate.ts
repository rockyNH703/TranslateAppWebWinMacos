import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useShallow } from "zustand/react/shallow";
import { useServices } from "@/app/services";
import { useSettingsStore } from "@/features/settings/settingsStore";
import { useTranslatorStore } from "@/features/translate/translatorStore";
import { AppError, toAppError } from "@/services/errors";
import type { TranslateResult } from "@/services/translation/types";

// Only a dropped connection is retried here: provider failures (502/503) are retried once inside the translation
// service for every screen, and a timed-out request is not retried (it already waited 15 s and may still be billed).
const RETRYABLE = new Set(["network"]);
const OFFLINE = new AppError("network", "You're offline.");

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
  const { source, target } = useSettingsStore(useShallow((s) => ({ source: s.sourceLanguage, target: s.targetLanguage })));

  // In memory only (cleared at sign-out); nothing about a translation is ever written to the device.
  const query = useQuery({
    queryKey: ["translate", translation.kind, source, target, requestText],
    queryFn: ({ signal }) => translation.translate({ text: requestText, source, target, signal }),
    enabled: requestText.length > 0,
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 10 * 60_000,
    placeholderData: keepPreviousData,
    retry: (count, error) => count < 1 && RETRYABLE.has(toAppError(error).kind),
  });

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
