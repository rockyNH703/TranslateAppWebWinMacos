import type { ReactNode } from "react";
import { WifiOffIcon } from "lucide-react";
import { Link, useLocation } from "wouter";
import { SETTINGS_NAV } from "@/app/navigation";
import { BrandMark } from "@/components/BrandMark";
import { DemoNotice } from "@/components/DemoNotice";
import { Sidebar } from "@/components/Sidebar";
import { TabBar } from "@/components/TabBar";
import { Button } from "@/components/ui/button";
import { UpdateNotice } from "@/components/UpdateNotice";
import { useGlobalShortcuts } from "@/features/shortcuts/useGlobalShortcuts";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";

export function AppShell({ children }: { children: ReactNode }) {
  useGlobalShortcuts();
  const [location] = useLocation();
  const isTablet = useMediaQuery("(min-width: 768px)");
  const isDesktop = useMediaQuery("(min-width: 1024px)");
  const online = useOnlineStatus();

  return (
    <div className="flex min-h-dvh">
      <a
        href="#main"
        className="sr-only z-50 rounded-control bg-primary px-4 py-2 text-primary-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to content
      </a>
      {isTablet && <Sidebar compact={!isDesktop} />}
      <div className="flex min-w-0 flex-1 flex-col">
        {!isTablet && (
          <header className="flex items-center justify-between gap-3 px-5 pt-4">
            <BrandMark />
            <div className="flex items-center gap-2">
              <DemoNotice />
              <Button asChild variant="ghost" size="icon" className="size-11">
                <Link href={SETTINGS_NAV.path} aria-label={SETTINGS_NAV.label} aria-current={location === SETTINGS_NAV.path ? "page" : undefined}>
                  <SETTINGS_NAV.icon aria-hidden="true" strokeWidth={1.75} />
                </Link>
              </Button>
            </div>
          </header>
        )}
        {!online && (
          <p role="status" className="mx-5 mt-4 flex items-center gap-2 rounded-md bg-muted px-4 py-2 text-sm md:mx-8">
            <WifiOffIcon aria-hidden="true" className="size-4" />
            You're offline. Translating needs a connection; Verba carries on when you're back online.
          </p>
        )}
        <UpdateNotice className="mx-5 mt-4 md:mx-8" />
        <main id="main" tabIndex={-1} className="mx-auto w-full max-w-[1120px] flex-1 px-5 pt-5 pb-28 outline-none md:px-8 md:pt-8 md:pb-10">
          {children}
        </main>
      </div>
      {!isTablet && <TabBar />}
    </div>
  );
}
