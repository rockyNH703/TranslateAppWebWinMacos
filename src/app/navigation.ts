import {
  HistoryIcon,
  LanguagesIcon,
  type LucideIcon,
  MessagesSquareIcon,
  MicIcon,
  SettingsIcon,
  StarIcon,
} from "lucide-react";
import type { ShortcutAction } from "@/features/shortcuts/shortcuts";

export interface NavItem {
  path: string;
  label: string;
  icon: LucideIcon;
  shortcut: ShortcutAction;
}

export const PRIMARY_NAV: readonly NavItem[] = [
  { path: "/", label: "Translate", icon: LanguagesIcon, shortcut: "go-translate" },
  { path: "/conversation", label: "Conversation", icon: MessagesSquareIcon, shortcut: "go-conversation" },
  { path: "/voice", label: "Voice", icon: MicIcon, shortcut: "go-voice" },
  { path: "/history", label: "History", icon: HistoryIcon, shortcut: "go-history" },
  { path: "/saved", label: "Saved", icon: StarIcon, shortcut: "go-saved" },
];

export const SETTINGS_NAV: NavItem = { path: "/settings", label: "Settings", icon: SettingsIcon, shortcut: "go-settings" };

export const PATH_FOR_ACTION: Partial<Record<ShortcutAction, string>> = Object.fromEntries(
  [...PRIMARY_NAV, SETTINGS_NAV].map((item) => [item.shortcut, item.path]),
);
