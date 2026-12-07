import type { OsFamily, Runtime } from "@/platform/platform";

export type ShortcutAction =
  | "translate-now"
  | "swap-languages"
  | "copy-translation"
  | "clear-text"
  | "focus-text"
  | "go-translate"
  | "go-conversation"
  | "go-voice"
  | "go-history"
  | "go-saved"
  | "go-settings";

/** "Mod" is Cmd on macOS and Ctrl elsewhere. */
interface Combo {
  key: string;
  mod?: boolean;
  shift?: boolean;
  alt?: boolean;
}

export interface ShortcutDef {
  action: ShortcutAction;
  label: string;
  /** Browsers reserve Ctrl+1-9, Ctrl+L and Ctrl+Shift+C, so the web build uses Alt variants for those. */
  desktop: Combo;
  web: Combo;
}

const same = (combo: Combo) => ({ desktop: combo, web: combo });

export const SHORTCUTS: readonly ShortcutDef[] = [
  { action: "translate-now", label: "Translate now", ...same({ key: "Enter", mod: true }) },
  { action: "swap-languages", label: "Swap languages", ...same({ key: "s", mod: true, shift: true }) },
  { action: "copy-translation", label: "Copy translation", desktop: { key: "c", mod: true, shift: true }, web: { key: "c", alt: true, shift: true } },
  { action: "clear-text", label: "Clear text", ...same({ key: "Backspace", mod: true, shift: true }) },
  { action: "focus-text", label: "Focus the text box", desktop: { key: "l", mod: true }, web: { key: "l", alt: true } },
  { action: "go-translate", label: "Go to Translate", desktop: { key: "1", mod: true }, web: { key: "1", alt: true } },
  { action: "go-conversation", label: "Go to Conversation", desktop: { key: "2", mod: true }, web: { key: "2", alt: true } },
  { action: "go-voice", label: "Go to Voice", desktop: { key: "3", mod: true }, web: { key: "3", alt: true } },
  { action: "go-history", label: "Go to History", desktop: { key: "4", mod: true }, web: { key: "4", alt: true } },
  { action: "go-saved", label: "Go to Saved", desktop: { key: "5", mod: true }, web: { key: "5", alt: true } },
  { action: "go-settings", label: "Open Settings", ...same({ key: ",", mod: true }) },
];

export interface KeyLike {
  key: string;
  code?: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

/** Digits and letters compare on the physical key so Shift/Alt layouts (e.g. Option+1 = "¡") still match. */
function keyOf(event: KeyLike): string {
  if (event.code?.startsWith("Digit")) return event.code.slice(5);
  if (event.code?.startsWith("Key")) return event.code.slice(3).toLowerCase();
  return event.key.length === 1 ? event.key.toLowerCase() : event.key;
}

export function matches(combo: Combo, event: KeyLike, os: OsFamily): boolean {
  const mod = os === "macos" ? event.metaKey : event.ctrlKey;
  const otherMod = os === "macos" ? event.ctrlKey : event.metaKey;
  return (
    keyOf(event) === combo.key &&
    mod === Boolean(combo.mod) &&
    !otherMod &&
    event.shiftKey === Boolean(combo.shift) &&
    event.altKey === Boolean(combo.alt)
  );
}

export function findShortcut(event: KeyLike, os: OsFamily, runtime: Runtime): ShortcutAction | null {
  for (const def of SHORTCUTS) {
    if (matches(runtime === "desktop" ? def.desktop : def.web, event, os)) return def.action;
  }
  return null;
}

const KEY_LABELS: Record<string, string> = { Enter: "Enter", Backspace: "Backspace", ",": "," };

/** Display form, e.g. ["⌘", "Shift", "S"] on macOS or ["Ctrl", "Shift", "S"] elsewhere. */
export function comboKeys(combo: Combo, os: OsFamily): string[] {
  const keys: string[] = [];
  if (combo.mod) keys.push(os === "macos" ? "⌘" : "Ctrl");
  if (combo.alt) keys.push(os === "macos" ? "⌥" : "Alt");
  if (combo.shift) keys.push(os === "macos" ? "⇧" : "Shift");
  keys.push(KEY_LABELS[combo.key] ?? combo.key.toUpperCase());
  return keys;
}
