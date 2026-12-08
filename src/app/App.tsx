import { QueryClientProvider } from "@tanstack/react-query";
import { lazy, Suspense, useEffect, useState } from "react";
import { Link, Route, Switch, useLocation } from "wouter";
import { type AppServices, createDefaultServices, createQueryClient, ServicesContext } from "@/app/services";
import { useApplyTheme } from "@/app/useApplyTheme";
import { AppShell } from "@/components/AppShell";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import TranslatePage from "@/features/translate/TranslatePage";

// The translate screen ships in the main bundle; the rest is split out and fetched while the browser is idle after
// the first paint, so moving between screens never waits on the network (and an open tab survives a deploy).
const PAGE_LOADERS = {
  conversation: () => import("@/features/conversation/ConversationPage"),
  voice: () => import("@/features/voice/VoicePage"),
  history: () => import("@/features/history/HistoryPage"),
  saved: () => import("@/features/saved/SavedPage"),
  settings: () => import("@/features/settings/SettingsPage"),
  picker: () => import("@/features/languages/LanguagePicker"),
};
const ConversationPage = lazy(PAGE_LOADERS.conversation);
const VoicePage = lazy(PAGE_LOADERS.voice);
const HistoryPage = lazy(PAGE_LOADERS.history);
const SavedPage = lazy(PAGE_LOADERS.saved);
const SettingsPage = lazy(PAGE_LOADERS.settings);

const IDLE_PREFETCH_TIMEOUT_MS = 2000;

function usePrefetchScreens() {
  useEffect(() => {
    const run = () => Object.values(PAGE_LOADERS).forEach((load) => void load().catch(() => undefined));
    if (typeof window.requestIdleCallback === "function") {
      const id = window.requestIdleCallback(run, { timeout: IDLE_PREFETCH_TIMEOUT_MS });
      return () => window.cancelIdleCallback(id);
    }
    const timer = setTimeout(run, IDLE_PREFETCH_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, []);
}

function PageFallback() {
  return (
    <div aria-busy="true" aria-label="Loading" className="flex flex-col gap-4">
      <Skeleton className="h-10 w-48" />
      <Skeleton className="h-40 w-full rounded-card" />
    </div>
  );
}

function NotFound() {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>Page not found</EmptyTitle>
        <EmptyDescription>That address doesn't match anything in Verba.</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button asChild>
          <Link href="/">Back to Translate</Link>
        </Button>
      </EmptyContent>
    </Empty>
  );
}

function ThemeSync() {
  useApplyTheme();
  return null;
}

export function AppRoutes() {
  const [location] = useLocation();
  usePrefetchScreens();
  return (
    <AppShell>
      {/* Keyed by path: moving to another screen clears a crashed one. */}
      <ErrorBoundary key={location}>
        <Suspense fallback={<PageFallback />}>
          <Switch>
            <Route path="/" component={TranslatePage} />
            <Route path="/conversation" component={ConversationPage} />
            <Route path="/voice" component={VoicePage} />
            <Route path="/history" component={HistoryPage} />
            <Route path="/saved" component={SavedPage} />
            <Route path="/settings" component={SettingsPage} />
            <Route component={NotFound} />
          </Switch>
        </Suspense>
      </ErrorBoundary>
    </AppShell>
  );
}

interface AppProps {
  services?: AppServices;
}

export function App({ services }: AppProps) {
  const [queryClient] = useState(createQueryClient);
  const [appServices] = useState(() => services ?? createDefaultServices());
  return (
    <QueryClientProvider client={queryClient}>
      <ServicesContext.Provider value={appServices}>
        <TooltipProvider delayDuration={400}>
          <ThemeSync />
          <AppRoutes />
          <Toaster position="bottom-center" />
        </TooltipProvider>
      </ServicesContext.Provider>
    </QueryClientProvider>
  );
}
