import { QueryClientProvider } from "@tanstack/react-query";
import { lazy, Suspense, useState } from "react";
import { Link, Route, Switch } from "wouter";
import { type AppServices, createDefaultServices, createQueryClient, ServicesContext } from "@/app/services";
import { useApplyTheme } from "@/app/useApplyTheme";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import TranslatePage from "@/features/translate/TranslatePage";

// The translate screen ships in the main bundle; everything else loads on first visit.
const ConversationPage = lazy(() => import("@/features/conversation/ConversationPage"));
const VoicePage = lazy(() => import("@/features/voice/VoicePage"));
const HistoryPage = lazy(() => import("@/features/history/HistoryPage"));
const SavedPage = lazy(() => import("@/features/saved/SavedPage"));
const SettingsPage = lazy(() => import("@/features/settings/SettingsPage"));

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
  return (
    <AppShell>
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
