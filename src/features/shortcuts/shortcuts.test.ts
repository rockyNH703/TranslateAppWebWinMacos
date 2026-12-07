import { describe, expect, it } from "vitest";
import { comboKeys, findShortcut, type KeyLike, SHORTCUTS } from "@/features/shortcuts/shortcuts";

const key = (overrides: Partial<KeyLike>): KeyLike => ({
  key: "",
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  ...overrides,
});

describe("shortcuts", () => {
  it("uses Cmd on macOS and Ctrl elsewhere", () => {
    expect(findShortcut(key({ key: "Enter", metaKey: true }), "macos", "desktop")).toBe("translate-now");
    expect(findShortcut(key({ key: "Enter", ctrlKey: true }), "macos", "desktop")).toBeNull();
    expect(findShortcut(key({ key: "Enter", ctrlKey: true }), "windows", "web")).toBe("translate-now");
  });

  it("uses Alt variants on the web where browsers reserve Ctrl combos", () => {
    expect(findShortcut(key({ key: "1", code: "Digit1", ctrlKey: true }), "windows", "desktop")).toBe("go-translate");
    expect(findShortcut(key({ key: "1", code: "Digit1", ctrlKey: true }), "windows", "web")).toBeNull();
    expect(findShortcut(key({ key: "¡", code: "Digit1", altKey: true }), "macos", "web")).toBe("go-translate");
  });

  it("requires the exact modifiers", () => {
    expect(findShortcut(key({ key: "S", code: "KeyS", ctrlKey: true, shiftKey: true }), "windows", "web")).toBe("swap-languages");
    expect(findShortcut(key({ key: "s", code: "KeyS", ctrlKey: true }), "windows", "web")).toBeNull();
  });

  it("formats keys for display", () => {
    const swap = SHORTCUTS.find((s) => s.action === "swap-languages");
    expect(swap && comboKeys(swap.desktop, "macos")).toEqual(["⌘", "⇧", "S"]);
    expect(swap && comboKeys(swap.desktop, "windows")).toEqual(["Ctrl", "Shift", "S"]);
  });

  it("has no two shortcuts with the same keys on one platform", () => {
    for (const runtime of ["desktop", "web"] as const) {
      const combos = SHORTCUTS.map((s) => JSON.stringify(s[runtime]));
      expect(new Set(combos).size).toBe(combos.length);
    }
  });
});
