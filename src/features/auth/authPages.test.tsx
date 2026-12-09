import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@/app/App";
import { useSessionStore } from "@/features/auth/sessionStore";
import { AppError } from "@/services/errors";
import { FakeBroadcastChannel, TEST_ACCOUNT, testAuth, testServices } from "@/test/render";

function at(path: string) {
  window.history.replaceState(null, "", path);
}

beforeEach(() => vi.stubGlobal("BroadcastChannel", FakeBroadcastChannel));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  at("/");
  Reflect.deleteProperty(window, "turnstile");
  document.querySelectorAll("script[src*='challenges.cloudflare.com']").forEach((script) => script.remove());
});

function renderSignedOut(path: string, auth = testAuth(false)) {
  at(path);
  render(<App services={testServices({ auth })} />);
  return auth;
}

const passwordInput = () => screen.getByLabelText("Password", { selector: "input" });

describe("Create account", () => {
  it("checks every field before sending and moves focus to the first problem", async () => {
    const auth = renderSignedOut("/sign-up");
    const signUp = vi.spyOn(auth, "signUp");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Create account" }));
    expect(screen.getByLabelText("Name")).toHaveAccessibleDescription("Enter your name.");
    expect(screen.getByLabelText("Name")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("Name")).toHaveFocus();
    expect(screen.getByLabelText("Email")).toHaveAccessibleDescription(/Enter your email address/);

    await user.type(screen.getByLabelText("Name"), "Ada");
    await user.type(screen.getByLabelText("Email"), "ada@");
    await user.type(passwordInput(), "123456789");
    await user.click(screen.getByRole("button", { name: "Create account" }));
    expect(screen.getByLabelText("Email")).toHaveAccessibleDescription("Enter a valid email address, like name@example.com.");
    expect(passwordInput()).toHaveAccessibleDescription(/Use at least 10 characters/);
    expect(signUp).not.toHaveBeenCalled();
  });

  it("shows and hides the password", async () => {
    renderSignedOut("/sign-up");
    const user = userEvent.setup();
    await screen.findByRole("heading", { name: "Create your account" });
    expect(passwordInput()).toHaveAttribute("type", "password");
    await user.click(screen.getByRole("button", { name: "Show password" }));
    expect(passwordInput()).toHaveAttribute("type", "text");
    expect(screen.getByRole("button", { name: "Show password" })).toHaveAttribute("aria-pressed", "true");
  });

  it("names an email that already has an account", async () => {
    renderSignedOut("/sign-up");
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Name"), "Ada");
    await user.type(screen.getByLabelText("Email"), TEST_ACCOUNT.email);
    await user.type(passwordInput(), "another-password");
    await user.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("An account with this email already exists.");
  });

  it("sends the user to Check your email, with a resend that waits between sends", async () => {
    const auth = renderSignedOut("/sign-up");
    const resend = vi.spyOn(auth, "sendVerificationEmail");
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Name"), "Grace");
    await user.type(screen.getByLabelText("Email"), "grace@example.com");
    await user.type(passwordInput(), "cobol-forever");
    await user.click(screen.getByRole("button", { name: "Create account" }));

    expect(await screen.findByRole("heading", { name: "Check your email", level: 1 })).toBeInTheDocument();
    expect(screen.getByText("grace@example.com")).toBeInTheDocument();
    const button = screen.getByRole("button", { name: /Resend link/ });
    expect(button).toBeDisabled();
    expect(button).toHaveTextContent(/in \d+ s/);
    expect(resend).not.toHaveBeenCalled();
  });

  it("confirms the email in demo mode and signs the new user in", async () => {
    renderSignedOut("/sign-up");
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Name"), "Grace");
    await user.type(screen.getByLabelText("Email"), "grace@example.com");
    await user.type(passwordInput(), "cobol-forever");
    await user.click(screen.getByRole("button", { name: "Create account" }));
    await user.click(await screen.findByRole("button", { name: "Confirm email (demo)" }));
    expect(await screen.findByLabelText("Text to translate")).toBeInTheDocument();
    expect(useSessionStore.getState().user).toMatchObject({ name: "Grace", email: "grace@example.com" });
  });
});

describe("Sign in", () => {
  it("says when the email and password don't match", async () => {
    renderSignedOut("/sign-in");
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Email"), TEST_ACCOUNT.email);
    await user.type(passwordInput(), "not-the-password");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("That email and password don't match.");
    expect(passwordInput()).toHaveValue("");
  });

  it("sends an unconfirmed user to confirm their email, and lets them resend at once", async () => {
    const auth = testAuth(false);
    await auth.signUp({ name: "Grace", email: "grace@example.com", password: "cobol-forever" }, "");
    const resend = vi.spyOn(auth, "sendVerificationEmail");
    renderSignedOut("/sign-in", auth);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Email"), "grace@example.com");
    await user.type(passwordInput(), "cobol-forever");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("heading", { name: "Confirm your email", level: 1 })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Resend link" }));
    expect(resend).toHaveBeenCalledWith("grace@example.com", "");
    expect(await screen.findByText(/We sent a new link/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Resend link/ })).toBeDisabled();
  });

  it("tells the user how long to wait when rate limited", async () => {
    const auth = testAuth(false);
    vi.spyOn(auth, "signIn").mockRejectedValue(new AppError("rate-limited", "slow down", { status: 429, retryAfterSeconds: 30 }));
    renderSignedOut("/sign-in", auth);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Email"), TEST_ACCOUNT.email);
    await user.type(passwordInput(), TEST_ACCOUNT.password);
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Too many attempts. Try again in 30 seconds.");
  });

  it("explains an expired confirmation link", async () => {
    renderSignedOut("/?error=INVALID_TOKEN");
    await screen.findByRole("heading", { name: "Sign in", level: 1 });
    expect(screen.getByRole("status")).toHaveTextContent(/That link has expired or was already used/);
    expect(window.location.search).toBe("?error=INVALID_TOKEN");
  });
});

describe("Security check (Turnstile)", () => {
  function fakeTurnstile() {
    const api = {
      render: vi.fn((_el: HTMLElement, options: { callback: (token: string) => void }) => {
        queueMicrotask(() => options.callback("turnstile-token"));
        return "widget-1";
      }),
      reset: vi.fn(),
      remove: vi.fn(),
    };
    Object.assign(window, { turnstile: api });
    return api;
  }

  it("renders the widget with the site key, sends its token and resets it after the attempt", async () => {
    const turnstile = fakeTurnstile();
    const auth = testAuth(false);
    vi.spyOn(auth, "clientConfig").mockResolvedValue({ turnstileSiteKey: "site-key" });
    const signIn = vi.spyOn(auth, "signIn");
    renderSignedOut("/sign-in", auth);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Email"), TEST_ACCOUNT.email);
    await user.type(passwordInput(), "wrong-password");
    expect(turnstile.render).toHaveBeenCalledWith(expect.any(HTMLElement), expect.objectContaining({ sitekey: "site-key" }));
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    await screen.findByRole("alert");
    expect(signIn).toHaveBeenCalledWith({ email: TEST_ACCOUNT.email, password: "wrong-password" }, "turnstile-token");
    expect(turnstile.reset).toHaveBeenCalledWith("widget-1");
  });

  it("protects Resend link on Check your email with the check too", async () => {
    const turnstile = fakeTurnstile();
    const auth = testAuth(false);
    await auth.signUp({ name: "Grace", email: "grace@example.com", password: "cobol-forever" }, "");
    vi.spyOn(auth, "clientConfig").mockResolvedValue({ turnstileSiteKey: "site-key" });
    const resend = vi.spyOn(auth, "sendVerificationEmail");
    renderSignedOut("/sign-in", auth);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Email"), "grace@example.com");
    await user.type(passwordInput(), "cobol-forever");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    await screen.findByRole("heading", { name: "Confirm your email", level: 1 });
    await user.click(screen.getByRole("button", { name: "Resend link" }));
    expect(resend).toHaveBeenCalledWith("grace@example.com", "turnstile-token");
    expect(turnstile.reset).toHaveBeenCalledTimes(2); // after the sign-in attempt and after the resend
  });

  it("asks the user to finish the check before sending", async () => {
    const turnstile = fakeTurnstile();
    turnstile.render.mockImplementation(() => "widget-1"); // never solved
    const auth = testAuth(false);
    vi.spyOn(auth, "clientConfig").mockResolvedValue({ turnstileSiteKey: "site-key" });
    const requestReset = vi.spyOn(auth, "requestPasswordReset");
    renderSignedOut("/forgot-password", auth);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Email"), TEST_ACCOUNT.email);
    await user.click(screen.getByRole("button", { name: "Send reset link" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/Complete the security check/);
    expect(requestReset).not.toHaveBeenCalled();
  });

  it("loads the Turnstile script only on the auth screens", async () => {
    const auth = testAuth(true);
    vi.spyOn(auth, "clientConfig").mockResolvedValue({ turnstileSiteKey: "site-key" });
    at("/");
    render(<App services={testServices({ auth })} />);
    await screen.findByLabelText("Text to translate");
    expect(document.querySelector("script[src*='challenges.cloudflare.com']")).toBeNull();
  });
});

describe("Forgot and reset password", () => {
  it("waits for the security-check settings instead of refusing a quick submit", async () => {
    const auth = testAuth(false);
    let answer: (config: { turnstileSiteKey: string }) => void = () => {};
    vi.spyOn(auth, "clientConfig").mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const requestReset = vi.spyOn(auth, "requestPasswordReset");
    renderSignedOut("/forgot-password", auth);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Email"), "ada@example.com");
    await user.click(screen.getByRole("button", { name: "Send reset link" }));
    expect(screen.getByRole("button", { name: "Sending…" })).toBeDisabled();
    await act(async () => answer({ turnstileSiteKey: "" }));
    expect(await screen.findByText(/If an account exists for ada@example.com/)).toBeInTheDocument();
    expect(requestReset).toHaveBeenCalledTimes(1);
  });

  it("gives the same answer whether or not the account exists", async () => {
    const auth = renderSignedOut("/forgot-password");
    const requestReset = vi.spyOn(auth, "requestPasswordReset");
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Email"), "nobody@example.com");
    await user.click(screen.getByRole("button", { name: "Send reset link" }));
    expect(await screen.findByRole("status")).toHaveTextContent("If an account exists for nobody@example.com, we sent a link to reset its password.");
    expect(requestReset).toHaveBeenCalledWith("nobody@example.com", "");
  });

  it("explains an invalid reset link and offers a new one", async () => {
    renderSignedOut("/reset-password?error=INVALID_TOKEN");
    expect(await screen.findByRole("heading", { name: "This link has expired", level: 1 })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Request a new link" })).toHaveAttribute("href", "/forgot-password");
  });

  it("sets a new password, takes the token out of the address bar and returns to Sign in", async () => {
    const auth = renderSignedOut("/reset-password?token=reset-123");
    const reset = vi.spyOn(auth, "resetPassword");
    const user = userEvent.setup();
    expect(await screen.findByRole("heading", { name: "Choose a new password", level: 1 })).toBeInTheDocument();
    expect(window.location.search).toBe("");
    await user.type(screen.getByLabelText("New password", { selector: "input" }), "brand-new-password");
    await user.click(screen.getByRole("button", { name: "Set new password" }));
    expect(reset).toHaveBeenCalledWith("brand-new-password", "reset-123");
    expect(await screen.findByRole("status")).toHaveTextContent("Your password was changed. Sign in with the new one.");
    expect(window.location.pathname).toBe("/sign-in");
  });
});

describe("Account in Settings", () => {
  it("shows who is signed in", async () => {
    at("/settings");
    render(<App services={testServices()} />);
    const account = await screen.findByRole("region", { name: "Account" });
    expect(within(account).getByText(TEST_ACCOUNT.name)).toBeInTheDocument();
    expect(within(account).getByText(TEST_ACCOUNT.email)).toBeInTheDocument();
  });

  it("deletes the account only with the right password, then signs out", async () => {
    at("/settings");
    render(<App services={testServices()} />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Delete account" }));
    const dialog = await screen.findByRole("alertdialog");
    const confirm = within(dialog).getByRole("button", { name: "Delete account" });
    await user.click(confirm);
    expect(within(dialog).getByLabelText("Password", { selector: "input" })).toHaveAccessibleDescription("Enter your password.");

    await user.type(within(dialog).getByLabelText("Password", { selector: "input" }), "wrong-password");
    await user.click(confirm);
    expect(await within(dialog).findByText("That password isn't right.")).toBeInTheDocument();

    const field = within(dialog).getByLabelText("Password", { selector: "input" });
    await user.clear(field);
    await user.type(field, TEST_ACCOUNT.password);
    await act(async () => user.click(confirm));
    expect(await screen.findByRole("status")).toHaveTextContent("Your account was deleted.");
    expect(window.location.pathname).toBe("/sign-in");
  });
});
