import { queryOptions, useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { useServices } from "@/app/services";
import { fromApiCode, type Gateway, gatewayError } from "@/services/gateway/gateway";

export interface LanguageRow {
  code: string;
  translate: boolean;
  tts?: unknown;
  asr?: unknown;
}

const CACHE_KEY = "verba.languages";
const STALE_MS = 10 * 60_000;

function isLanguageRows(value: unknown): value is LanguageRow[] {
  return Array.isArray(value) && value.every((row) => typeof row?.code === "string" && typeof row?.translate === "boolean");
}

/** The last list the gateway sent, so the next visit shows the right languages at once (refreshed in the background). */
function cachedRows(): { rows: LanguageRow[]; at: number } | undefined {
  try {
    const value = JSON.parse(localStorage.getItem(CACHE_KEY) ?? "null") as { rows?: unknown; at?: unknown } | null;
    if (value && isLanguageRows(value.rows) && typeof value.at === "number") return { rows: value.rows, at: value.at };
  } catch {
    // unreadable cache: fetch fresh
  }
  return undefined;
}

/** The one definition of the languages query: every hook that reads the list shares its fetch, validation and cache. */
export function languagesQuery(gateway: Gateway | null) {
  return queryOptions({
    queryKey: ["gateway", "languages"],
    queryFn: async (): Promise<LanguageRow[]> => {
      const response = await gateway!.fetch("/v1/languages");
      if (!response.ok) throw await gatewayError(response);
      const data: unknown = ((await response.json()) as { data?: unknown }).data;
      if (!isLanguageRows(data)) throw new Error("The gateway sent an unexpected language list.");
      try {
        localStorage.setItem(CACHE_KEY, JSON.stringify({ rows: data, at: Date.now() }));
      } catch {
        // storage full or blocked: the in-memory copy still works
      }
      return data;
    },
    enabled: Boolean(gateway),
    staleTime: STALE_MS,
    initialData: () => (gateway ? cachedRows()?.rows : undefined),
    initialDataUpdatedAt: () => cachedRows()?.at,
  });
}

/** In live mode, the app codes the gateway can translate (null in demo mode = everything is offered). */
export function useSupportedLanguages(): Set<string> | null {
  const { gateway } = useServices();
  const query = useQuery(languagesQuery(gateway));
  return useMemo(
    () => (query.data ? new Set(query.data.filter((l) => l.translate).map((l) => fromApiCode(l.code))) : null),
    [query.data],
  );
}
