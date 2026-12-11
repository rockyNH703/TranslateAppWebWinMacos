import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@/app/App";
import { appNameFor, appNameForNext, desktopHandoffFrom, goToDesktopApp, isDesktopCallback } from "@/features/auth/desktopHandoff";
import { useSessionStore } from "@/features/auth/sessionStore";
import { waitForAndroidSignIn } from "@/platform/androidAuth";
import { waitForBrowserSignIn } from "@/platform/desktopAuth";
import { isAndroidApp, isIosApp, isMobileApp } from "@/platform/platform";
import { MIN_IOS_SHELL_VERSION, shellStatus } from "@/platform/shell";
import { createMockAuthService } from "@/services/auth/mockAuthService";
import type { AuthService } from "@/services/auth/types";
import { FakeBroadcastChannel, TEST_ACCOUNT, testAuth, testServices } from "@/test/render";

vi.mock("@/features/auth/desktopHandoff", async (original) => ({
  ...(await original<typeof import("@/features/auth/desktopHandoff")>()),
  goToDesktopApp: vi.fn(),
}));
vi.mock("@/platform/androidAuth", async (original) => ({
  ...(await original<typeof import("@/platform/androidAuth")>()),
  waitForAndroidSignIn: vi.fn(),
}));
vi.mock("@/platform/desktopAuth", async (original) => ({
  ...(await original<typeof import("@/platform/desktopAuth")>()),
  waitForBrowserSignIn: vi.fn(),
}));

const CHALLENGE = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
const STATE = "state_0123456789-abc";
const QUERY = `?target=ios&challenge=${CHALLENGE}&state=${STATE}`;

function renderAt(path: string, auth: AuthService = testAuth()) {
  window.history.replaceState(null, "", path);
  render(<App services={testServices({ auth })} />);
}

/** The bridge Capacitor injects into the hosted page in the iOS shell (mobile-shell/ios). */
function asIosApp(nativePromise = vi.fn()) {
  Object.assign(window, { Capacitor: { getPlatform: () => "ios", nativePromise } });
  return nativePromise;
}

beforeEach(() => vi.stubGlobal("BroadcastChannel", FakeBroadcastChannel));
afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
  delete (window as { Capacitor?: unknown }).Capacitor;
  window.history.replaceState(null, "", "/");
});

describe("iOS app detection and shell version", () => {
  it("is the iOS app only where the shell's bridge answers ios", () => {
    expect(isIosApp()).toBe(false);
    expect(isMobileApp()).toBe(false);
    asIosApp();
    expect(isIosApp()).toBe(true);
    expect(isAndroidApp()).toBe(false);
    expect(isMobileApp()).toBe(true);
  });

  it("accepts a shell at or above the minimum iOS version and asks older ones to update", async () => {
    const native = asIosApp(vi.fn(async () => ({ version: MIN_IOS_SHELL_VERSION, platform: "ios" })));
    expect(await shellStatus()).toBe("current");
    expect(native).toHaveBeenCalledWith("VerbaShell", "info", {});
    asIosApp(vi.fn(async () => ({ version: "0.0.9", platform: "ios" })));
    expect(await shellStatus()).toBe("outdated");
    asIosApp(vi.fn(async () => Promise.reject(Object.assign(new Error("x"), { code: "UNIMPLEMENTED" }))));
    expect(await shellStatus()).toBe("outdated");
  });

  it("is a browser for any other Capacitor platform name", async () => {
    Object.assign(window, { Capacitor: { getPlatform: () => "web", nativePromise: vi.fn() } });
    expect(await shellStatus()).toBe("web");
  });
});

describe("iOS sign-in link", () => {
  it("accepts target=ios with a challenge and state, never together with a port", () => {
    expect(desktopHandoffFrom(QUERY)).toEqual({ target: "ios", challenge: CHALLENGE, state: STATE });
    expect(desktopHandoffFrom(`${QUERY}&provider=google`)).toEqual({ target: "ios", challenge: CHALLENGE, state: STATE, provider: "google" });
    expect(desktopHandoffFrom(`${QUERY}&port=49152`)).toBeNull();
    expect(desktopHandoffFrom(`?target=ios&challenge=${CHALLENGE}&state=short`)).toBeNull();
  });

  it("follows only this site's /app/ios-callback for iOS (never the Android path)", () => {
    const ios = { target: "ios" as const, challenge: CHALLENGE, state: STATE };
    expect(isDesktopCallback(`${window.location.origin}/app/ios-callback?code=x&state=y`, ios)).toBe(true);
    expect(isDesktopCallback(`${window.location.origin}/app/android-callback?code=x&state=y`, ios)).toBe(false);
    expect(isDesktopCallback("https://evil.example/app/ios-callback?code=x", ios)).toBe(false);
    expect(isDesktopCallback(`${window.location.origin}/app/ios-callback/x?code=x`, ios)).toBe(false);
  });

  it("hands over to the app's callback after signing in here for this request", async () => {
    const auth = testAuth(false);
    const handoff = vi.spyOn(auth, "desktopHandoff");
    renderAt(`/desktop-sign-in${QUERY}`, auth);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Email"), TEST_ACCOUNT.email);
    await user.type(screen.getByLabelText("Password"), TEST_ACCOUNT.password);
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(handoff).toHaveBeenCalledWith({ target: "ios", challenge: CHALLENGE, state: STATE }));
    const address = `${window.location.origin}/app/ios-callback?`;
    await waitFor(() => expect(goToDesktopApp).toHaveBeenCalledWith(expect.stringContaining(address)));
    expect(vi.mocked(goToDesktopApp).mock.calls[0][0].startsWith(address)).toBe(true);
  });

  it("names the app from the link's target, not the browser (an iPad's Safari says Macintosh)", async () => {
    expect(appNameFor({ target: "ios", challenge: CHALLENGE, state: STATE })).toBe("Verba for iOS");
    expect(appNameFor({ target: "android", challenge: CHALLENGE, state: STATE })).toBe("Verba for Android");
    expect(appNameForNext(`/desktop-sign-in${QUERY}`)).toBe("Verba for iOS");
    expect(appNameForNext("/history")).toBeNull();
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15");
    renderAt(`/desktop-sign-in${QUERY}`, testAuth(false));
    expect(await screen.findByText("Sign in to continue to Verba for iOS.")).toBeInTheDocument();
  });

  it("says to finish in the app when a browser shows the callback itself", async () => {
    renderAt(`/app/ios-callback?code=x&state=${STATE}`, testAuth(false));
    expect(await screen.findByRole("heading", { name: "Finish in the Verba app", level: 1 })).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
  });
});

describe("Continue with Google in the iOS app", () => {
  it("signs in through the system browser sheet and trades the code here, same origin", async () => {
    asIosApp(vi.fn(async () => ({ version: MIN_IOS_SHELL_VERSION, platform: "ios" })));
    vi.mocked(waitForAndroidSignIn).mockResolvedValue("one-time-code");
    const auth = createMockAuthService({ latencyMs: 0, storage: null, account: { ...TEST_ACCOUNT, signedIn: false }, providers: { google: true, apple: false } });
    const exchangeDesktopCode = vi.fn(async () => {
      await auth.signIn(TEST_ACCOUNT);
    });
    Object.assign(auth, { exchangeDesktopCode });
    const social = vi.spyOn(auth, "signInSocial");
    renderAt("/sign-in", auth);
    await userEvent.setup().click(await screen.findByRole("button", { name: "Continue with Google" }));
    await waitFor(() => expect(useSessionStore.getState().status).toBe("signed-in"));
    const [pkce, , provider] = vi.mocked(waitForAndroidSignIn).mock.calls[0];
    expect(provider).toBe("google");
    expect(exchangeDesktopCode).toHaveBeenCalledWith("one-time-code", pkce.verifier);
    expect(waitForBrowserSignIn).not.toHaveBeenCalled();
    expect(social).not.toHaveBeenCalled();
  });
});
