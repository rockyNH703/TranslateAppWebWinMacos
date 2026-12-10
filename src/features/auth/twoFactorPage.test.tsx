import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@/app/App";
import { startSocialRedirect } from "@/features/auth/socialRedirect";
import { createMockAuthService, DEMO_TOTP_CODE } from "@/services/auth/mockAuthService";
import type { AuthService } from "@/services/auth/types";
import { AppError } from "@/services/errors";
import { FakeBroadcastChannel, TEST_ACCOUNT, testAuth, testServices } from "@/test/render";

vi.mock("@/features/auth/socialRedirect", async (original) => ({
  ...(await original<typeof import("@/features/auth/socialRedirect")>()),
  startSocialRedirect: vi.fn(),
}));

function at(path: string) {
  window.history.replaceState(null, "", path);
}

beforeEach(() => vi.stubGlobal("BroadcastChannel", FakeBroadcastChannel));
afterEach(() => {
  vi.unstubAllGlobals();
  at("/");
});

function renderAt(path: string, auth: AuthService) {
  at(path);
  render(<App services={testServices({ auth })} />);
}

/** A demo account with two-step verification on; returns its backup codes. Signed out afterwards. */
async function twoFactorAccount() {
  const auth = testAuth(true);
  const { backupCodes } = await auth.enableTwoFactor(TEST_ACCOUNT.password);
  await auth.verifyTotp(DEMO_TOTP_CODE);
  await auth.signOut();
  return { auth, backupCodes };
}

/** Signs in with the password so the second step is open, as the sign-in screen does. */
async function atSecondStep(path = "/two-factor") {
  const account = await twoFactorAccount();
  await account.auth.signIn(TEST_ACCOUNT);
  renderAt(path, account.auth);
  await screen.findByRole("heading", { name: "Two-step verification", level: 1 });
  return account;
}

const codeInput = () => screen.getByLabelText("6-digit code", { selector: "input" });

describe("Sign in with two-step verification", () => {
  it("asks for the code after the password, keeping where the user was going", async () => {
    const { auth } = await twoFactorAccount();
    renderAt("/sign-in?next=/settings", auth);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Email"), TEST_ACCOUNT.email);
    await user.type(screen.getByLabelText("Password", { selector: "input" }), TEST_ACCOUNT.password);
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("heading", { name: "Two-step verification", level: 1 })).toBeInTheDocument();
    expect(window.location.pathname).toBe("/two-factor");
    expect(window.location.search).toBe("?next=%2Fsettings");

    await user.type(codeInput(), DEMO_TOTP_CODE);
    await user.click(screen.getByRole("button", { name: "Verify" }));
    expect(await screen.findByRole("heading", { name: "Settings", level: 1 })).toBeInTheDocument();
  });

  it("is a numeric one-time-code field, checked before sending", async () => {
    const { auth } = await atSecondStep();
    const verify = vi.spyOn(auth, "verifyTotp");
    const user = userEvent.setup();
    expect(codeInput()).toHaveAttribute("inputmode", "numeric");
    expect(codeInput()).toHaveAttribute("autocomplete", "one-time-code");
    await user.type(codeInput(), "12a");
    await user.click(screen.getByRole("button", { name: "Verify" }));
    expect(codeInput()).toHaveAccessibleDescription("Enter the 6-digit code from your authenticator app.");
    expect(codeInput()).toHaveFocus();
    expect(verify).not.toHaveBeenCalled();
  });

  it("says when the code is wrong, then signs in and can trust the device", async () => {
    const { auth } = await atSecondStep();
    const verify = vi.spyOn(auth, "verifyTotp");
    const user = userEvent.setup();
    await user.type(codeInput(), "000000");
    await user.click(screen.getByRole("button", { name: "Verify" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("That code isn't right.");
    expect(codeInput()).toHaveValue("");

    await user.click(screen.getByRole("checkbox", { name: "Trust this device for 30 days" }));
    await user.type(codeInput(), `${DEMO_TOTP_CODE.slice(0, 3)} ${DEMO_TOTP_CODE.slice(3)}`);
    await user.click(screen.getByRole("button", { name: "Verify" }));
    expect(await screen.findByLabelText("Text to translate")).toBeInTheDocument();
    expect(verify).toHaveBeenLastCalledWith(DEMO_TOTP_CODE, true);
  });

  it("signs in with a backup code instead", async () => {
    const { auth, backupCodes } = await atSecondStep();
    const verify = vi.spyOn(auth, "verifyBackupCode");
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Use a backup code instead" }));
    const field = screen.getByLabelText("Backup code", { selector: "input" });
    expect(field).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Verify" }));
    expect(field).toHaveAccessibleDescription("Enter one of your backup codes.");

    await user.type(field, "not-a-code");
    await user.click(screen.getByRole("button", { name: "Verify" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("That backup code isn't right, or it was already used.");

    await user.type(field, backupCodes[0]);
    await user.click(screen.getByRole("button", { name: "Verify" }));
    expect(await screen.findByLabelText("Text to translate")).toBeInTheDocument();
    expect(verify).toHaveBeenLastCalledWith(backupCodes[0], false);
  });

  it("sends the user back to Sign in when the 10-minute window has passed", async () => {
    const { auth } = await atSecondStep();
    vi.spyOn(auth, "verifyTotp").mockRejectedValue(new AppError("permission-denied", "x", { status: 401, code: "INVALID_TWO_FACTOR_COOKIE" }));
    const user = userEvent.setup();
    await user.type(codeInput(), "123456");
    await user.click(screen.getByRole("button", { name: "Verify" }));
    expect(await screen.findByRole("heading", { name: "Sign in", level: 1 })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Sign-in timed out. Enter your email and password again.");
  });

  it.each([
    ["TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE", 429, undefined, "Too many wrong codes. Go back to Sign in and start again."],
    ["ACCOUNT_TEMPORARILY_LOCKED", 403, 600, "Too many wrong codes. Sign-in to this account is paused. Try again in 10 minutes."],
    ["ACCOUNT_TEMPORARILY_LOCKED", 403, undefined, "Too many wrong codes. Sign-in to this account is paused. Try again later."],
    ["TOO_MANY_ATTEMPTS", 429, 900, "Too many sign-in attempts for this email. Try again in 15 minutes."],
  ])("explains %s", async (code, status, retryAfterSeconds, message) => {
    const { auth } = await atSecondStep();
    const kind = status === 429 ? "rate-limited" : "permission-denied";
    vi.spyOn(auth, "verifyTotp").mockRejectedValue(new AppError(kind, "x", { status, code, retryAfterSeconds }));
    const user = userEvent.setup();
    await user.type(codeInput(), "123456");
    await user.click(screen.getByRole("button", { name: "Verify" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
  });

  it("goes back to Sign in from the footer", async () => {
    await atSecondStep();
    await userEvent.setup().click(screen.getByRole("link", { name: "Back to sign in" }));
    expect(await screen.findByRole("heading", { name: "Sign in", level: 1 })).toBeInTheDocument();
  });
});

describe("Continue with Google or Apple", () => {
  const withProviders = (google: boolean, apple: boolean) =>
    createMockAuthService({ latencyMs: 0, storage: null, providers: { google, apple } });

  it.each(["/sign-in", "/sign-up"])("shows no provider buttons and no divider on %s when none is set up", async (path) => {
    renderAt(path, withProviders(false, false));
    await screen.findByLabelText("Email");
    // The providers answer arrives after the form; give it a moment.
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByRole("button", { name: /Continue with/ })).toBeNull();
    expect(screen.queryByText("or")).toBeNull();
  });

  it("shows only the providers that are on", async () => {
    renderAt("/sign-in", withProviders(true, false));
    expect(await screen.findByRole("button", { name: "Continue with Google" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Continue with Apple" })).toBeNull();
    expect(screen.getByText("or")).toBeInTheDocument();
  });

  it("starts the provider's sign-in with the screen the user was going to", async () => {
    const auth = withProviders(true, true);
    const social = vi.spyOn(auth, "signInSocial").mockResolvedValue("https://appleid.apple.com/auth/authorize?x=1");
    renderAt("/sign-up?next=/voice", auth);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Continue with Apple" }));
    expect(social).toHaveBeenCalledWith("apple", "/voice");
    await waitFor(() => expect(startSocialRedirect).toHaveBeenCalledWith("apple", "https://appleid.apple.com/auth/authorize?x=1"));
    expect(screen.getByRole("button", { name: "Continue with Apple" })).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("button", { name: "Continue with Google" })).toHaveAttribute("aria-disabled", "true");
  });

  it("says when the provider could not be reached", async () => {
    const auth = withProviders(true, false);
    vi.spyOn(auth, "signInSocial").mockRejectedValue(new AppError("network", "x"));
    renderAt("/sign-in", auth);
    await userEvent.setup().click(await screen.findByRole("button", { name: "Continue with Google" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Can't reach Verba. Check your connection and try again.");
    expect(screen.getByRole("button", { name: "Continue with Google" })).not.toHaveAttribute("aria-disabled", "true");
  });

  it("explains a provider sign-in that came back with an error, without echoing it", async () => {
    sessionStorage.setItem("verba.social-provider", "google");
    renderAt("/sign-in?error=oauth&error=%3Cscript%3Ebad", withProviders(true, false));
    await screen.findByRole("heading", { name: "Sign in", level: 1 });
    expect(screen.getByRole("status")).toHaveTextContent("Sign-in with Google didn't finish. Try again.");
    expect(document.body.textContent).not.toContain("script");
  });
});
