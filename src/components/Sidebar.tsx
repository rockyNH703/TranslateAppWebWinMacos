import { Link, useLocation } from "wouter";
import { type NavItem, PRIMARY_NAV, SETTINGS_NAV } from "@/app/navigation";
import { BrandMark } from "@/components/BrandMark";
import { DemoNotice } from "@/components/DemoNotice";
import { Kbd } from "@/components/ui/kbd";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { comboKeys, SHORTCUTS } from "@/features/shortcuts/shortcuts";
import { cn } from "@/lib/utils";
import { os, runtime } from "@/platform/platform";

function shortcutHint(item: NavItem): string {
  const def = SHORTCUTS.find((s) => s.action === item.shortcut);
  return def ? comboKeys(runtime === "desktop" ? def.desktop : def.web, os).join(" ") : "";
}

function NavLink({ item, compact }: { item: NavItem; compact: boolean }) {
  const [location] = useLocation();
  const active = item.path === "/" ? location === "/" : location.startsWith(item.path);
  const Icon = item.icon;
  const link = (
    <Link
      href={item.path}
      aria-current={active ? "page" : undefined}
      className={cn(
        "group relative flex h-11 items-center gap-3 rounded-md px-3.5 text-[0.9375rem] font-bold text-foreground transition-colors hover:bg-muted hover:text-select-text",
        active && "bg-select text-select-foreground hover:bg-select hover:text-select-foreground",
        compact && "justify-center px-0",
      )}
    >
      <Icon aria-hidden="true" className="size-5 shrink-0" strokeWidth={1.75} />
      <span className={cn(compact && "sr-only")}>{item.label}</span>
      {active && !compact && <span aria-hidden="true" className="ml-auto size-1.5 rounded-full bg-highlight" />}
    </Link>
  );
  if (!compact) return link;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{link}</TooltipTrigger>
      <TooltipContent side="right">
        {item.label} <Kbd className="ml-1">{shortcutHint(item)}</Kbd>
      </TooltipContent>
    </Tooltip>
  );
}

/** Desktop and tablet navigation: a labelled rail from 1024px, an icon rail between 768px and 1024px. */
export function Sidebar({ compact }: { compact: boolean }) {
  return (
    <nav
      aria-label="Main"
      className={cn(
        "sticky top-0 flex h-dvh shrink-0 flex-col gap-6 border-r border-border bg-background py-5",
        compact ? "w-[76px] items-stretch px-3" : "w-[248px] px-4",
      )}
    >
      <div className={cn("flex h-10 items-center", compact ? "justify-center" : "px-2")}>
        <BrandMark withName={!compact} />
      </div>
      <ul className="flex flex-col gap-1">
        {PRIMARY_NAV.map((item) => (
          <li key={item.path}>
            <NavLink item={item} compact={compact} />
          </li>
        ))}
      </ul>
      <div className="mt-auto flex flex-col gap-3">
        {!compact && <DemoNotice className="self-start" />}
        <NavLink item={SETTINGS_NAV} compact={compact} />
      </div>
    </nav>
  );
}
