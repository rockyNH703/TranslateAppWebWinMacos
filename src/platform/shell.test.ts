import { afterEach, describe, expect, it, vi } from "vitest";
import { compareVersions, MIN_DESKTOP_SHELL_VERSION, shellStatus } from "@/platform/shell";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

const asDesktop = () => Object.assign(window, { __TAURI_INTERNALS__: {} });

afterEach(() => {
  delete (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  invoke.mockReset();
});

describe("desktop shell compatibility", () => {
  it("compares dotted versions numerically", () => {
    expect(compareVersions("0.2.0", "0.2.0")).toBe(0);
    expect(compareVersions("0.10.0", "0.2.0")).toBeGreaterThan(0);
    expect(compareVersions("0.1.9", "0.2.0")).toBeLessThan(0);
    expect(compareVersions("1.0", "0.9.9")).toBeGreaterThan(0);
    expect(compareVersions("not-a-version", "0.2.0")).toBeLessThan(0);
  });

  it("is the web outside the desktop app, without asking any native code", async () => {
    expect(await shellStatus()).toBe("web");
    expect(invoke).not.toHaveBeenCalled();
  });

  it("accepts a shell at or above the minimum version", async () => {
    asDesktop();
    invoke.mockResolvedValue({ version: MIN_DESKTOP_SHELL_VERSION, platform: "windows" });
    expect(await shellStatus()).toBe("current");
    expect(invoke).toHaveBeenCalledWith("shell_info");
  });

  it.each([
    ["an older shell", async () => ({ version: "0.1.0", platform: "windows" })],
    ["a shell without shell_info", async () => Promise.reject("Command shell_info not found")],
    ["an answer of the wrong shape", async () => "0.2.0"],
  ])("asks for an update from %s", async (_name, answer) => {
    asDesktop();
    invoke.mockImplementation(answer);
    expect(await shellStatus()).toBe("outdated");
  });
});
