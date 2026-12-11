import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@/app/App";
import { desktopHandoffFrom, goToDesktopApp, rememberDesktopSignIn } from "@/features/auth/desktopHandoff";
import { startSocialRedirect } from "@/features/auth/socialRedirect";
import { useSessionStore } from "@/features/auth/sessionStore";
import { waitForBrowserSignIn } from "@/platform/desktopAuth";
import { shellStatus } from "@/platform/shell";
import { createMockAuthService } from "@/services/auth/mockAuthService";
import type { AuthService } from "@/services/auth/types";
import { AppError } from "@/services/errors";
import { FakeBroadcastChannel, TEST_ACCOUNT, testAuth, testServices } from "@/test/render";

vi.mock("@/features/auth/desktopHandoff", async (original) => ({
  ...(await original<typeof import("@/features/auth/desktopHandoff")>()),
  goToDesktopApp: vi.fn(),
}));
vi.mock("@/features/auth/socialRedirect", async (original) => ({
  ...(await original<typeof import("@/features/auth/socialRedirect")>()),
  startSocialRedirect: vi.fn(),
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
const QUERY = `?port=49152&challenge=${CHALLENGE}&state=${STATE}`;

function at(path: string) {
  window.history.replaceState(null, "", path);
}

function renderAt(path: string, auth: AuthService = testAuth()) {
  at(path);
  render(<App services={testServices({ auth })} />);
}

const asDesktop = () => Object.assign(window, { __TAURI_INTERNALS__: {} });

beforeEach(() => {
  vi.stubGlobal("BroadcastChannel", FakeBroadcastChannel);
  vi.mocked(shellStatus).mockResolvedValue("web");
});
afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
  delete (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  at("/");
});

describe("desktop sign-in link", () => {
  it("accepts exactly the port, challenge and state the server accepts", () => {
    expect(desktopHandoffFrom(QUERY)).toEqual({ port: 49152, challenge: CHALLENGE, state: STATE });
    const variants: Array<[string, boolean]> = [
      ["port=1024", true],
      ["port=65535", true],
      ["port=1023", false],
      ["port=65536", false],
      ["port=08080", false],
      ["port=80a", false],
      [`challenge=${CHALLENGE.slice(1)}`, false],
      [`challenge=${CHALLENGE}A`, false],
      [`challenge=${CHALLENGE.slice(1)}+`, false],
      ["state=a".padEnd(6 + 16, "b"), true],
      ["state=a".padEnd(6 + 15, "b"), false],
      [`state=${"s".repeat(128)}`, true],
      [`state=${"s".repeat(129)}`, false],
      ["state=has.dot.inside.it", false],
    ];
    for (const [change, valid] of variants) {
      const params = new URLSearchParams(QUERY);
      const [name, value] = change.split("=");
      params.set(name, value);
      expect(desktopHandoffFrom(`?${params}`) !== null, change).toBe(valid);
    }
    expect(desktopHandoffFrom("?port=49152")).toBeNull();
    expect(desktopHandoffFrom(`${QUERY}&provider=google`)).toEqual({ port: 49152, challenge: CHALLENGE, state: STATE, provider: "google" });
    expect(desktopHandoffFrom(`${QUERY}&provider=evil`)).toEqual({ port: 49152, challenge: CHALLENGE, state: STATE });
  });
});

describe("/desktop-sign-in (web page)", () => {
  it("explains an invalid link", async () => {
    renderAt("/desktop-sign-in?port=1&challenge=x&state=y");
    expect(await screen.findByRole("heading", { name: "This sign-in link isn't valid", level: 1 })).toBeInTheDocument();
    expect(screen.getByText("Start again from the Verba app.")).toBeInTheDocument();
  });

  it("asks a signed-out visitor to sign in first, then comes back to the same link", async () => {
    renderAt(`/desktop-sign-in${QUERY}`, testAuth(false));
    expect(await screen.findByRole("heading", { name: "Sign in", level: 1 })).toBeInTheDocument();
    expect(window.location.pathname).toBe("/sign-in");
    expect(new URLSearchParams(window.location.search).get("next")).toBe(`/desktop-sign-in${QUERY}`);
    expect(screen.getByRole("status")).toHaveTextContent("Sign in to continue to Verba for Windows.");

    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Email"), TEST_ACCOUNT.email);
    await user.type(screen.getByLabelText("Password"), TEST_ACCOUNT.password);
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("heading", { name: "Sign in to Verba for Windows" })).toBeInTheDocument();
    expect(`${window.location.pathname}${window.location.search}`).toBe(`/desktop-sign-in${QUERY}`);
  });

  it("hands over without a click after signing in here for this request, and says the tab can close", async () => {
    const auth = testAuth(false);
    const handoff = vi.spyOn(auth, "desktopHandoff");
    renderAt(`/desktop-sign-in${QUERY}`, auth);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Email"), TEST_ACCOUNT.email);
    await user.type(screen.getByLabelText("Password"), TEST_ACCOUNT.password);
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(handoff).toHaveBeenCalledWith({ port: 49152, challenge: CHALLENGE, state: STATE }));
    await waitFor(() => expect(goToDesktopApp).toHaveBeenCalledWith(expect.stringMatching(/^http:\/\/127\.0\.0\.1:49152\/callback\?/)));
    expect(handoff).toHaveBeenCalledTimes(1);
    expect(await screen.findByText("You're signed in on Verba for Windows. You can close this tab.")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Continue" })).toBeNull();
    expect(screen.queryByText(/confirmation code/i)).toBeNull();
  });

  it("goes straight to Google for provider=google, then back here and to the app without a click", async () => {
    const auth = testAuth(false);
    const social = vi.spyOn(auth, "signInSocial").mockResolvedValue("https://accounts.google.test/o/oauth2/auth");
    renderAt(`/desktop-sign-in${QUERY}&provider=google`, auth);
    expect(await screen.findByText("Opening Google…")).toBeVisible();
    await waitFor(() => expect(startSocialRedirect).toHaveBeenCalledWith("google", "https://accounts.google.test/o/oauth2/auth"));
    // Google comes back to this page without `provider` (the address it was given), now signed in.
    expect(social).toHaveBeenCalledWith("google", `/desktop-sign-in${QUERY}`);
    expect(social).toHaveBeenCalledTimes(1);
  });

  it("a visitor who arrives already signed in hands nothing over without clicking Continue", async () => {
    const auth = testAuth();
    const handoff = vi.spyOn(auth, "desktopHandoff");
    renderAt(`/desktop-sign-in${QUERY}`, auth);
    expect(await screen.findByRole("heading", { name: "Sign in to Verba for Windows" })).toBeInTheDocument();
    expect(screen.getByText(TEST_ACCOUNT.email)).toBeInTheDocument();
    expect(handoff).not.toHaveBeenCalled();
    await userEvent.setup().click(screen.getByRole("button", { name: "Continue" }));
    expect(handoff).toHaveBeenCalledWith({ port: 49152, challenge: CHALLENGE, state: STATE });
    await waitFor(() => expect(goToDesktopApp).toHaveBeenCalled());
  });

  it("a sign-in started for another request doesn't hand this one over", async () => {
    rememberDesktopSignIn("another_state_000000");
    const auth = testAuth();
    const handoff = vi.spyOn(auth, "desktopHandoff");
    renderAt(`/desktop-sign-in${QUERY}`, auth);
    expect(await screen.findByRole("button", { name: "Continue" })).toBeVisible();
    expect(handoff).not.toHaveBeenCalled();
  });

  it("cancels without handing anything over", async () => {
    const auth = testAuth();
    const handoff = vi.spyOn(auth, "desktopHandoff");
    renderAt(`/desktop-sign-in${QUERY}`, auth);
    await userEvent.setup().click(await screen.findByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("status")).toHaveTextContent("Cancelled. You can close this tab.");
    expect(handoff).not.toHaveBeenCalled();
    expect(goToDesktopApp).not.toHaveBeenCalled();
  });

  it("never follows a callback address other than the app's own loopback port", async () => {
    const auth = testAuth();
    vi.spyOn(auth, "desktopHandoff").mockResolvedValue("https://evil.example/callback?code=abc");
    renderAt(`/desktop-sign-in${QUERY}`, auth);
    await userEvent.setup().click(await screen.findByRole("button", { name: "Continue" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong. Try again.");
    expect(goToDesktopApp).not.toHaveBeenCalled();
  });

  it("shows the invalid-link card when the server refuses the request", async () => {
    const auth = testAuth();
    vi.spyOn(auth, "desktopHandoff").mockRejectedValue(new AppError("invalid-request", "x", { status: 400, code: "INVALID_REQUEST" }));
    renderAt(`/desktop-sign-in${QUERY}`, auth);
    await userEvent.setup().click(await screen.findByRole("button", { name: "Continue" }));
    expect(await screen.findByRole("heading", { name: "This sign-in link isn't valid" })).toBeInTheDocument();
  });
});

describe("Continue with Google in the desktop app", () => {
  /** A demo account (signed out) with Google on, whose code exchange signs it in like the auth service would. */
  function desktopAuth() {
    const auth = createMockAuthService({ latencyMs: 0, storage: null, account: { ...TEST_ACCOUNT, signedIn: false }, providers: { google: true, apple: false } });
    const exchangeDesktopCode = vi.fn(async () => {
      await auth.signIn(TEST_ACCOUNT);
    });
    return Object.assign(auth, { exchangeDesktopCode });
  }

  beforeEach(() => {
    asDesktop();
    vi.mocked(shellStatus).mockResolvedValue("current");
  });

  it("signs in through the system browser instead of leaving the app", async () => {
    let finish: (code: string) => void = () => undefined;
    vi.mocked(waitForBrowserSignIn).mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const auth = desktopAuth();
    const social = vi.spyOn(auth, "signInSocial");
    renderAt("/sign-in", auth);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Continue with Google" }));
    expect(await screen.findByText(/Continue in your browser/)).toBeVisible();
    expect(screen.getByRole("button", { name: "Continue with Google" })).toHaveAttribute("aria-disabled", "true");
    const [pkce, , provider] = vi.mocked(waitForBrowserSignIn).mock.calls[0];
    expect(provider).toBe("google");
    expect(screen.queryByText(/confirmation code/i)).toBeNull();

    finish("one-time-code");
    await waitFor(() => expect(auth.exchangeDesktopCode).toHaveBeenCalledWith("one-time-code", pkce.verifier));
    await waitFor(() => expect(useSessionStore.getState().status).toBe("signed-in"));
    expect(social).not.toHaveBeenCalled();
    expect(startSocialRedirect).not.toHaveBeenCalled();
  });

  it("stops waiting when the user cancels", async () => {
    vi.mocked(waitForBrowserSignIn).mockImplementation(
      (_pkce, signal) => new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(new AppError("aborted", "cancelled")))),
    );
    renderAt("/sign-in", desktopAuth());
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Continue with Google" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Continue with Google" })).not.toHaveAttribute("aria-disabled", "true"));
    expect(screen.queryByText(/Continue in your browser/)).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each([
    [new AppError("timeout", "x", { code: "BROWSER_TIMEOUT" }), "Sign-in in your browser timed out. Try again."],
    [new AppError("invalid-response", "x", { code: "BROWSER_SIGN_IN_FAILED" }), "Sign-in in your browser didn't finish. Try again."],
    [new AppError("unavailable", "x", { code: "BROWSER_UNAVAILABLE" }), "Verba couldn't open your browser. Try again."],
  ])("explains a failed browser sign-in (%s)", async (failure, message) => {
    vi.mocked(waitForBrowserSignIn).mockRejectedValue(failure);
    renderAt("/sign-in", desktopAuth());
    await userEvent.setup().click(await screen.findByRole("button", { name: "Continue with Google" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
  });

  it("treats an expired or used code as an unfinished sign-in", async () => {
    vi.mocked(waitForBrowserSignIn).mockResolvedValue("c");
    const auth = desktopAuth();
    auth.exchangeDesktopCode.mockRejectedValue(new AppError("invalid-request", "x", { status: 400, code: "INVALID_CODE" }));
    renderAt("/sign-in", auth);
    await userEvent.setup().click(await screen.findByRole("button", { name: "Continue with Google" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Sign-in in your browser didn't finish. Try again.");
  });

  it("asks for an app update when this shell can't do it", async () => {
    vi.mocked(waitForBrowserSignIn).mockRejectedValue(new AppError("unavailable", "x", { code: "SHELL_OUTDATED" }));
    renderAt("/sign-in", desktopAuth());
    await userEvent.setup().click(await screen.findByRole("button", { name: "Continue with Google" }));
    const button = await screen.findByRole("button", { name: "Update the app to use Google sign-in" });
    expect(button).toHaveAttribute("aria-disabled", "true");
  });

  it("shows the update notice and the update label for an outdated shell", async () => {
    vi.mocked(shellStatus).mockResolvedValue("outdated");
    renderAt("/sign-in", desktopAuth());
    expect(await screen.findByText(/Update Verba for Windows/)).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Update the app to use Google sign-in" })).toHaveAttribute("aria-disabled", "true");
    await userEvent.setup().click(screen.getByRole("button", { name: "Update the app to use Google sign-in" }));
    expect(waitForBrowserSignIn).not.toHaveBeenCalled();
  });

  it("shows no update notice on the web", async () => {
    delete (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
    vi.mocked(shellStatus).mockResolvedValue("web");
    renderAt("/sign-in", testAuth(false));
    await screen.findByRole("heading", { name: "Sign in", level: 1 });
    expect(screen.queryByText(/Update Verba for Windows/)).toBeNull();
  });
});

describe("email links in the desktop app", () => {
  beforeEach(asDesktop);

  it("says the confirmation link opens in the browser and offers Sign in", async () => {
    useSessionStore.setState({ pendingEmail: TEST_ACCOUNT.email });
    renderAt("/check-email", testAuth(false));
    expect(await screen.findByText(/After you confirm, come back and sign in here\./)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/sign-in");
    expect(screen.queryByText(/it signs you in/)).toBeNull();
  });

  it("says the reset link opens in the browser", async () => {
    renderAt("/forgot-password", testAuth(false));
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Email"), TEST_ACCOUNT.email);
    await user.click(screen.getByRole("button", { name: "Send reset link" }));
    expect(await screen.findByText(/choose a new password in your browser, then come back and sign in here\./)).toBeInTheDocument();
  });
});
