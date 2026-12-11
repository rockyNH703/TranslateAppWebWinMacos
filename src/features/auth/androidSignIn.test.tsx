import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@/app/App";
import { desktopHandoffFrom, goToDesktopApp, isDesktopCallback } from "@/features/auth/desktopHandoff";
import { useSessionStore } from "@/features/auth/sessionStore";
import { waitForAndroidSignIn } from "@/platform/androidAuth";
import { waitForBrowserSignIn } from "@/platform/desktopAuth";
import { shellStatus } from "@/platform/shell";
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
vi.mock("@/platform/shell", async (original) => ({
  ...(await original<typeof import("@/platform/shell")>()),
  shellStatus: vi.fn(),
}));

const CHALLENGE = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
const STATE = "state_0123456789-abc";
const CODE = "C0de_0123456789-abcdefghijklmnopqrstuvwxyzA"; // 43 characters, like the auth service's codes
const QUERY = `?target=android&challenge=${CHALLENGE}&state=${STATE}`;

function renderAt(path: string, auth: AuthService = testAuth()) {
  window.history.replaceState(null, "", path);
  render(<App services={testServices({ auth })} />);
}

const asAndroidApp = () => Object.assign(window, { Capacitor: { getPlatform: () => "android", nativePromise: vi.fn() } });

beforeEach(() => {
  vi.stubGlobal("BroadcastChannel", FakeBroadcastChannel);
  vi.mocked(shellStatus).mockResolvedValue("web");
});
afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
  delete (window as { Capacitor?: unknown }).Capacitor;
  window.history.replaceState(null, "", "/");
});

describe("Android sign-in link", () => {
  it("accepts target=android with a challenge and state, never together with a port", () => {
    expect(desktopHandoffFrom(QUERY)).toEqual({ target: "android", challenge: CHALLENGE, state: STATE });
    expect(desktopHandoffFrom(`${QUERY}&provider=google`)).toEqual({ target: "android", challenge: CHALLENGE, state: STATE, provider: "google" });
    expect(desktopHandoffFrom(`${QUERY}&port=49152`)).toBeNull();
    expect(desktopHandoffFrom(`?target=windows&challenge=${CHALLENGE}&state=${STATE}`)).toBeNull();
    expect(desktopHandoffFrom(`?target=android&challenge=${CHALLENGE.slice(1)}&state=${STATE}`)).toBeNull();
  });

  it("follows only this site's App Link path for Android, and only the loopback port for the desktop", () => {
    const android = { target: "android" as const, challenge: CHALLENGE, state: STATE };
    expect(isDesktopCallback(`${window.location.origin}/app/android-callback?code=x&state=y`, android)).toBe(true);
    expect(isDesktopCallback("https://evil.example/app/android-callback?code=x", android)).toBe(false);
    expect(isDesktopCallback(`${window.location.origin}/app/android-callback/x?code=x`, android)).toBe(false);
    expect(isDesktopCallback("http://127.0.0.1:49152/callback?code=x", android)).toBe(false);
    expect(isDesktopCallback(`${window.location.origin}/app/android-callback?code=x`, { port: 49152, challenge: CHALLENGE, state: STATE })).toBe(false);
  });
});

describe("/desktop-sign-in for the Android app (in the phone's browser)", () => {
  it("hands over to the app's App Link without a click after signing in here for this request", async () => {
    const auth = testAuth(false);
    const handoff = vi.spyOn(auth, "desktopHandoff");
    renderAt(`/desktop-sign-in${QUERY}`, auth);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Email"), TEST_ACCOUNT.email);
    await user.type(screen.getByLabelText("Password"), TEST_ACCOUNT.password);
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(handoff).toHaveBeenCalledWith({ target: "android", challenge: CHALLENGE, state: STATE }));
    const address = `${window.location.origin}/app/android-callback?`;
    await waitFor(() => expect(goToDesktopApp).toHaveBeenCalledWith(expect.stringContaining(address)));
    expect(vi.mocked(goToDesktopApp).mock.calls[0][0].startsWith(address)).toBe(true);
  });
});

describe("/app/android-callback (the browser kept the App Link)", () => {
  it("offers to open the Verba app with this code, for that app only", async () => {
    renderAt(`/app/android-callback?code=${CODE}&state=${STATE}`, testAuth(false));
    expect(await screen.findByRole("heading", { name: "Return to the Verba app", level: 1 })).toBeInTheDocument();
    const link = screen.getByRole("link", { name: "Open Verba" });
    const host = window.location.host;
    expect(link).toHaveAttribute(
      "href",
      `intent://${host}/app/android-callback?code=${CODE}&state=${STATE}#Intent;scheme=https;package=com.verba.translator;end`,
    );
  });

  it.each([
    ["a malformed code", `?code=bad%20code&state=${STATE}`],
    ["an injected intent extra", `?code=${CODE}%23Intent;S.x=y;end&state=${STATE}`],
    ["no state", `?code=${CODE}`],
  ])("offers nothing for %s", async (_name, query) => {
    renderAt(`/app/android-callback${query}`, testAuth(false));
    expect(await screen.findByRole("heading", { name: "This sign-in link isn't valid", level: 1 })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Open Verba" })).toBeNull();
  });
});

describe("Continue with Google in the Android app", () => {
  function androidAuth() {
    const auth = createMockAuthService({ latencyMs: 0, storage: null, account: { ...TEST_ACCOUNT, signedIn: false }, providers: { google: true, apple: false } });
    const exchangeDesktopCode = vi.fn(async () => {
      await auth.signIn(TEST_ACCOUNT);
    });
    return Object.assign(auth, { exchangeDesktopCode });
  }

  beforeEach(() => {
    asAndroidApp();
    vi.mocked(shellStatus).mockResolvedValue("current");
  });

  it("signs in through the browser and trades the code here, same origin", async () => {
    vi.mocked(waitForAndroidSignIn).mockResolvedValue("one-time-code");
    const auth = androidAuth();
    const social = vi.spyOn(auth, "signInSocial");
    renderAt("/sign-in", auth);
    await userEvent.setup().click(await screen.findByRole("button", { name: "Continue with Google" }));
    await waitFor(() => expect(useSessionStore.getState().status).toBe("signed-in"));
    const [pkce, , provider] = vi.mocked(waitForAndroidSignIn).mock.calls[0];
    expect(provider).toBe("google");
    expect(auth.exchangeDesktopCode).toHaveBeenCalledWith("one-time-code", pkce.verifier);
    expect(waitForBrowserSignIn).not.toHaveBeenCalled();
    expect(social).not.toHaveBeenCalled();
  });

  it("says email links open in the browser, as on the desktop", async () => {
    useSessionStore.setState({ pendingEmail: TEST_ACCOUNT.email });
    renderAt("/check-email", testAuth(false));
    expect(await screen.findByText(/After you confirm, come back and sign in here\./)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/sign-in");
  });
});
