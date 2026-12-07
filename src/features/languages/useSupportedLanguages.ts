import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { useServices } from "@/app/services";
import { fromApiCode, gatewayError } from "@/services/gateway/gateway";

interface LanguageRow {
  code: string;
  translate: boolean;
  tts: unknown;
}

/** In live mode, the app codes the gateway can translate (null in demo mode = everything is offered). */
export function useSupportedLanguages(): Set<string> | null {
  const { gateway } = useServices();
  const query = useQuery({
    queryKey: ["gateway", "languages"],
    queryFn: async () => {
      const response = await gateway!.fetch("/v1/languages");
      if (!response.ok) throw await gatewayError(response);
      return ((await response.json()) as { data: LanguageRow[] }).data;
    },
    enabled: Boolean(gateway),
    staleTime: 10 * 60_000,
  });
  return useMemo(
    () => (query.data ? new Set(query.data.filter((l) => l.translate).map((l) => fromApiCode(l.code))) : null),
    [query.data],
  );
}
