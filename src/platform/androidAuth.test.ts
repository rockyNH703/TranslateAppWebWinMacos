import { afterEach, describe, expect, it, vi } from "vitest";
import { waitForAndroidSignIn } from "@/platform/androidAuth";
import { detectOs, isAndroidApp, isDesktop } from "@/platform/platform";

const PKCE = { verifier: "v".repeat(64), challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM", state: "state_0123456789-abc" };
const CODE = "c".repeat(43);

/** The bridge Capacitor injects into the hosted page in the Android shell (mobile-shell/). */
function asAndroidApp(nativePromise = vi.fn()) {
  Object.assign(window, { Capacitor: { getPlatform: () => "android", nativePromise } });
  return nativePromise;
}

afterEach(() => {
  delete (window as { Capacitor?: unknown }).Capacitor;
});

describe("Android app detection", () => {
  it("is the Android app only where the shell's bridge answers android", () => {
    expect(isAndroidApp()).toBe(false);
    Object.assign(window, { Capacitor: { getPlatform: () => "web" } });
    expect(isAndroidApp()).toBe(false);
    asAndroidApp();
    expect(isAndroidApp()).toBe(true);
    expect(isDesktop()).toBe(false);
  });

  it("names Android phones (the browser that hands the app a sign-in) apart from Linux", () => {
    expect(detectOs("Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 Chrome/143.0 Mobile Safari/537.36")).toBe("android");
    expect(detectOs("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/143.0 Safari/537.36")).toBe("linux");
    expect(detectOs("Mozilla/5.0 (Windows NT 10.0; Win64; x64)")).toBe("windows");
  });
});

describe("sign-in through the browser from the Android app", () => {
  it("asks the shell for this attempt (challenge, state, provider) and returns its code", async () => {
    const native = asAndroidApp(vi.fn().mockResolvedValue({ code: CODE, state: PKCE.state }));
    expect(await waitForAndroidSignIn(PKCE, new AbortController().signal, "google")).toBe(CODE);
    expect(native).toHaveBeenCalledWith("VerbaShell", "signIn", { challenge: PKCE.challenge, state: PKCE.state, provider: "google" });
    expect(JSON.stringify(native.mock.calls)).not.toContain(PKCE.verifier);
  });

  it("sends no provider when none was picked", async () => {
    const native = asAndroidApp(vi.fn().mockResolvedValue({ code: CODE, state: PKCE.state }));
    await waitForAndroidSignIn(PKCE, new AbortController().signal);
    expect(native).toHaveBeenCalledWith("VerbaShell", "signIn", { challenge: PKCE.challenge, state: PKCE.state });
  });

  it.each([
    ["another attempt's state", { code: CODE, state: "another_state_00000" }],
    ["a malformed code", { code: "not a code", state: PKCE.state }],
    ["no answer", null],
  ])("refuses %s", async (_name, answer) => {
    asAndroidApp(vi.fn().mockResolvedValue(answer));
    await expect(waitForAndroidSignIn(PKCE, new AbortController().signal)).rejects.toMatchObject({ code: "BROWSER_SIGN_IN_FAILED" });
  });

  it.each([
    [{ code: "cancelled" }, { kind: "aborted" }],
    [{ code: "BROWSER_UNAVAILABLE" }, { code: "BROWSER_UNAVAILABLE" }],
    [{ code: "UNIMPLEMENTED" }, { code: "SHELL_OUTDATED" }],
    [{ code: "something else" }, { code: "BROWSER_SIGN_IN_FAILED" }],
  ])("maps the shell's refusal %o", async (refusal, expected) => {
    asAndroidApp(vi.fn().mockRejectedValue(Object.assign(new Error("x"), refusal)));
    await expect(waitForAndroidSignIn(PKCE, new AbortController().signal)).rejects.toMatchObject(expected);
  });

  it("is an outdated shell when the bridge is missing", async () => {
    await expect(waitForAndroidSignIn(PKCE, new AbortController().signal)).rejects.toMatchObject({ code: "SHELL_OUTDATED" });
  });

  it("stops waiting when the user cancels in the app", async () => {
    asAndroidApp(vi.fn().mockReturnValue(new Promise(() => undefined)));
    const controller = new AbortController();
    const pending = waitForAndroidSignIn(PKCE, controller.signal);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ kind: "aborted" });
  });
});
