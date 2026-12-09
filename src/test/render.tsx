import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, type RenderResult } from "@testing-library/react";
import type { ReactElement } from "react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { type AppServices, ServicesContext } from "@/app/services";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { createMockAuthService } from "@/services/auth/mockAuthService";
import { unavailableSpeechService } from "@/services/speech/speechToText";
import { createMockTranslationService } from "@/services/translation/mockTranslationService";

export const TEST_ACCOUNT = { name: "Ada Lovelace", email: "ada@example.com", password: "analytical-engine" } as const;

/** A demo auth service with one verified account, signed in unless `signedIn` is false. Nothing touches tab storage. */
export function testAuth(signedIn = true) {
  return createMockAuthService({ latencyMs: 0, storage: null, account: { ...TEST_ACCOUNT, signedIn } });
}

export function testServices(overrides: Partial<AppServices> = {}): AppServices {
  return {
    translation: overrides.translation ?? createMockTranslationService({ latencyMs: 0 }),
    speechToText: overrides.speechToText ?? unavailableSpeechService,
    gateway: overrides.gateway ?? null,
    auth: overrides.auth ?? testAuth(),
  };
}

interface Options {
  path?: string;
  services?: AppServices;
}

export function renderWithProviders(ui: ReactElement, { path = "/", services = testServices() }: Options = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const [pathname, search = ""] = path.split("?");
  const location = memoryLocation({ path: pathname, searchPath: search, record: true });
  const result: RenderResult = render(
    <QueryClientProvider client={queryClient}>
      <ServicesContext.Provider value={services}>
        <TooltipProvider>
          <Router hook={location.hook} searchHook={location.searchHook}>
            {ui}
          </Router>
          <Toaster />
        </TooltipProvider>
      </ServicesContext.Provider>
    </QueryClientProvider>,
  );
  return { ...result, location, queryClient };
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

/** Records BroadcastChannel traffic and lets a test deliver a message from "another tab". */
export class FakeBroadcastChannel {
  static instances: FakeBroadcastChannel[] = [];
  readonly posted: unknown[] = [];
  onmessage: ((event: MessageEvent) => void) | null = null;
  closed = false;
  readonly name: string;
  constructor(name: string) {
    this.name = name;
    FakeBroadcastChannel.instances.push(this);
  }
  postMessage(message: unknown): void {
    this.posted.push(message);
  }
  close(): void {
    this.closed = true;
  }
  /** Delivers `data` as if another tab had posted it. */
  receive(data: unknown): void {
    this.onmessage?.(new MessageEvent("message", { data }));
  }
}
