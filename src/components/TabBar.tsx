import { HistoryIcon, LanguagesIcon, MicIcon, SettingsIcon, StarIcon } from "lucide-react";
import { Link, useLocation } from "wouter";
import { cn } from "@/lib/utils";

const TABS = [
  { path: "/", label: "Translate", icon: LanguagesIcon },
  { path: "/saved", label: "Saved", icon: StarIcon },
  { path: "/history", label: "History", icon: HistoryIcon },
  { path: "/settings", label: "Settings", icon: SettingsIcon },
] as const;

function Tab({ path, label, icon: Icon }: (typeof TABS)[number]) {
  const [location] = useLocation();
  const active = path === "/" ? location === "/" : location.startsWith(path);
  return (
    <Link
      href={path}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex min-w-0 flex-1 flex-col items-center gap-1 py-2 text-[0.6875rem] font-bold text-muted-foreground",
        active && "text-select-text",
      )}
    >
      <Icon aria-hidden="true" className="size-[22px]" strokeWidth={1.75} />
      <span>{label}</span>
      <span aria-hidden="true" className={cn("size-1 rounded-full", active ? "bg-select-text" : "bg-transparent")} />
    </Link>
  );
}

/** Small screens: Glossa's tab bar with the raised ink microphone in the middle. */
export function TabBar() {
  const [location] = useLocation();
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-40 border-t-2 border-outline bg-card pb-[env(safe-area-inset-bottom)]"
    >
      <div className="mx-auto flex max-w-lg items-end px-2">
        <Tab {...TABS[0]} />
        <Tab {...TABS[1]} />
        <div className="flex flex-1 justify-center">
          <Link
            href="/voice"
            aria-label="Voice"
            aria-current={location === "/voice" ? "page" : undefined}
            className="-mt-6 mb-2 flex size-14 items-center justify-center tactile rounded-full bg-primary text-primary-foreground focus-visible:ring-3 focus-visible:ring-ring"
          >
            <MicIcon aria-hidden="true" className="size-6" strokeWidth={1.75} />
          </Link>
        </div>
        <Tab {...TABS[2]} />
        <Tab {...TABS[3]} />
      </div>
    </nav>
  );
}
