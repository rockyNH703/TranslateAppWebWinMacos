import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, type RenderResult } from "@testing-library/react";
import type { ReactElement } from "react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { type AppServices, ServicesContext } from "@/app/services";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { unavailableSpeechService } from "@/services/speech/speechToText";
import { createMockTranslationService } from "@/services/translation/mockTranslationService";

export function testServices(overrides: Partial<AppServices> = {}): AppServices {
  return {
    translation: overrides.translation ?? createMockTranslationService({ latencyMs: 0 }),
    speechToText: overrides.speechToText ?? unavailableSpeechService,
    gateway: overrides.gateway ?? null,
  };
}

interface Options {
  path?: string;
  services?: AppServices;
}

export function renderWithProviders(ui: ReactElement, { path = "/", services = testServices() }: Options = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const location = memoryLocation({ path, record: true });
  const result: RenderResult = render(
    <QueryClientProvider client={queryClient}>
      <ServicesContext.Provider value={services}>
        <TooltipProvider>
          <Router hook={location.hook}>{ui}</Router>
          <Toaster />
        </TooltipProvider>
      </ServicesContext.Provider>
    </QueryClientProvider>,
  );
  return { ...result, location };
}

/** Makes media queries match, e.g. `mockMatchMedia((q) => q.includes("min-width"))` for a desktop layout. */
export function mockMatchMedia(matches: (query: string) => boolean): void {
  window.matchMedia = (query: string) =>
    ({
      matches: matches(query),
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }) as MediaQueryList;
}
