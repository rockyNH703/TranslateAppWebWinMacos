import { afterEach, describe, expect, it, vi } from "vitest";
import { canUpdateShell, compareVersions, installShellUpdate, MIN_ANDROID_SHELL_VERSION, MIN_DESKTOP_SHELL_VERSION, readyShellUpdate, shellStatus } from "@/platform/shell";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

const asDesktop = () => Object.assign(window, { __TAURI_INTERNALS__: {} });

afterEach(() => {
  delete (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  delete (window as { Capacitor?: unknown }).Capacitor;
  invoke.mockReset();
});

describe("desktop shell compatibility", () => {
  it("compares dotted versions numerically", () => {
    expect(compareVersions("0.2.0", "0.2.0")).toBe(0);
    expect(compareVersions("0.10.0", "0.2.0")).toBeGreaterThan(0);
    expect(compareVersions("0.1.9", "0.2.0")).toBeLessThan(0);
    expect(compareVersions("1.0", "0.9.9")).toBeGreaterThan(0);
    expect(compareVersions("not-a-version", "0.2.0")).toBeLessThan(0);
    // The Android debug build reports "0.1.0-debug": a build label, not an older version.
    expect(compareVersions("0.1.0-debug", "0.1.0")).toBe(0);
    expect(compareVersions("0.0.9-debug", "0.1.0")).toBeLessThan(0);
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

describe("shell updates", () => {
  it("reads the downloaded, verified update the shell reports", async () => {
    asDesktop();
    invoke.mockResolvedValue({ ready: "0.3.1" });
    expect(await readyShellUpdate()).toBe("0.3.1");
    expect(invoke).toHaveBeenCalledWith("shell_update_status");
    invoke.mockResolvedValue({ ready: null });
    expect(await readyShellUpdate()).toBeNull();
  });

  it("treats a shell without update commands as unable to update itself", async () => {
    asDesktop();
    invoke.mockRejectedValue("Command shell_update_status not found");
    expect(await readyShellUpdate()).toBeNull();
    expect(await canUpdateShell()).toBe(false);
    invoke.mockResolvedValue({ ready: null });
    expect(await canUpdateShell()).toBe(true);
  });

  it("never asks native code in a browser", async () => {
    expect(await readyShellUpdate()).toBeNull();
    expect(await canUpdateShell()).toBe(false);
    expect(invoke).not.toHaveBeenCalled();
  });

  it("installs through the shell's own command, with no arguments", async () => {
    asDesktop();
    invoke.mockResolvedValue(false);
    expect(await installShellUpdate()).toBe(false);
    expect(invoke).toHaveBeenCalledWith("shell_update_install");
  });
});

describe("Android shell compatibility", () => {
  const asAndroidApp = (answer: () => Promise<unknown>) => {
    const nativePromise = vi.fn(answer);
    Object.assign(window, { Capacitor: { getPlatform: () => "android", nativePromise } });
    return nativePromise;
  };

  it("accepts a shell at or above the minimum Android version", async () => {
    const native = asAndroidApp(async () => ({ version: MIN_ANDROID_SHELL_VERSION, platform: "android" }));
    expect(await shellStatus()).toBe("current");
    expect(native).toHaveBeenCalledWith("VerbaShell", "info", {});
    expect(invoke).not.toHaveBeenCalled();
  });

  it.each([
    ["an older shell", async () => ({ version: "0.0.9", platform: "android" })],
    ["a shell without VerbaShell", async () => Promise.reject(Object.assign(new Error("not implemented"), { code: "UNIMPLEMENTED" }))],
    ["an answer of the wrong shape", async () => "0.1.0"],
  ])("asks for an update from %s", async (_name, answer) => {
    asAndroidApp(answer);
    expect(await shellStatus()).toBe("outdated");
  });

  it("never offers a self-update: Android shells update through app distribution", async () => {
    asAndroidApp(async () => ({ version: MIN_ANDROID_SHELL_VERSION, platform: "android" }));
    expect(await canUpdateShell()).toBe(false);
    expect(await readyShellUpdate()).toBeNull();
  });
});
