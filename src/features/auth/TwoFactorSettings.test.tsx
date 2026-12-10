import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useSessionStore } from "@/features/auth/sessionStore";
import SettingsPage from "@/features/settings/SettingsPage";
import { createMockAuthService, DEMO_TOTP_CODE } from "@/services/auth/mockAuthService";
import type { AuthService } from "@/services/auth/types";
import { AppError } from "@/services/errors";
import { renderWithProviders, TEST_ACCOUNT, testAuth, testServices } from "@/test/render";

const ADA = { id: "u1", name: TEST_ACCOUNT.name, email: TEST_ACCOUNT.email, emailVerified: true, twoFactorEnabled: false };

function setup(auth: AuthService = testAuth()) {
  renderWithProviders(<SettingsPage />, { path: "/settings", services: testServices({ auth }) });
  return { auth, user: userEvent.setup() };
}

const card = () => screen.getByRole("region", { name: "Two-step verification" });
const inCard = () => within(card());

/** A signed-in demo account that signed in with Google and has no password. */
async function googleOnly() {
  const auth = createMockAuthService({ latencyMs: 0, storage: null, providers: { google: true, apple: false } });
  await auth.signInSocial("google", "/");
  const user = await auth.getSession();
  if (user) useSessionStore.getState().signedIn(user);
  return auth;
}

beforeEach(() => {
  useSessionStore.getState().signedIn(ADA);
});

describe("Two-step verification: turning it on", () => {
  it("asks for the password, shows the QR code and key, and is not on until a code is confirmed", async () => {
    const { auth, user } = setup();
    const enable = vi.spyOn(auth, "enableTwoFactor");
    expect(inCard().getByText("Off")).toBeInTheDocument();
    await user.click(inCard().getByRole("button", { name: "Turn on" }));

    const password = inCard().getByLabelText("Password", { selector: "input" });
    expect(password).toHaveFocus();
    await user.type(password, "not-my-password");
    await user.click(inCard().getByRole("button", { name: "Continue" }));
    expect(await inCard().findByRole("alert")).toHaveTextContent("That password isn't right.");

    await user.type(password, TEST_ACCOUNT.password);
    await user.click(inCard().getByRole("button", { name: "Continue" }));
    expect(await inCard().findByRole("img", { name: "QR code for your authenticator app" })).toBeInTheDocument();
    expect(enable).toHaveBeenLastCalledWith(TEST_ACCOUNT.password);
    expect(inCard().getByText(/^([A-Z2-7]{4} ){7}[A-Z2-7]{4}$/)).toBeInTheDocument();
    expect(inCard().getByText(/isn't on until you enter a code/)).toBeInTheDocument();
    expect(useSessionStore.getState().user?.twoFactorEnabled).toBe(false);

    const code = inCard().getByLabelText("6-digit code", { selector: "input" });
    expect(code).toHaveAttribute("inputmode", "numeric");
    expect(code).toHaveAttribute("autocomplete", "one-time-code");
    await user.type(code, "000000");
    await user.click(inCard().getByRole("button", { name: "Turn on" }));
    expect(await inCard().findByRole("alert")).toHaveTextContent("That code isn't right.");
    expect(await auth.getSession()).toMatchObject({ twoFactorEnabled: false });
  });

  it("shows the 10 backup codes once with copy and download, then says it is on", async () => {
    const { auth, user } = setup();
    const created = vi.fn((_blob: Blob) => "blob:codes");
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: created, revokeObjectURL: vi.fn() }));
    const verify = vi.spyOn(auth, "verifyTotp");
    await user.click(inCard().getByRole("button", { name: "Turn on" }));
    await user.type(inCard().getByLabelText("Password", { selector: "input" }), TEST_ACCOUNT.password);
    await user.click(inCard().getByRole("button", { name: "Continue" }));
    await user.type(await inCard().findByLabelText("6-digit code", { selector: "input" }), DEMO_TOTP_CODE);
    await user.click(inCard().getByRole("button", { name: "Turn on" }));

    const list = await inCard().findByRole("list", { name: "Backup codes" });
    expect(verify).toHaveBeenCalledWith(DEMO_TOTP_CODE);
    const codes = within(list).getAllByRole("listitem").map((item) => item.textContent);
    expect(codes).toHaveLength(10);
    expect(useSessionStore.getState().user?.twoFactorEnabled).toBe(true);

    await user.click(inCard().getByRole("button", { name: "Copy codes" }));
    expect(await navigator.clipboard.readText()).toBe(codes.join("\n"));
    expect(await inCard().findByText("Codes copied.")).toBeInTheDocument();

    await user.click(inCard().getByRole("button", { name: "Download .txt" }));
    expect(created).toHaveBeenCalledTimes(1);
    expect(await created.mock.calls[0][0].text()).toContain(codes[0]);

    await user.click(inCard().getByRole("button", { name: "I saved my codes" }));
    expect(inCard().queryByRole("list", { name: "Backup codes" })).toBeNull();
    expect(inCard().getByText("On")).toBeInTheDocument();
    expect(inCard().getByRole("status")).toHaveTextContent("Two-step verification is on. We emailed you a confirmation.");
    await waitFor(() => expect(inCard().getByRole("heading", { name: "Two-step verification" })).toHaveFocus());
    vi.unstubAllGlobals();
  });

  it("can cancel the setup, leaving it off", async () => {
    const { user } = setup();
    await user.click(inCard().getByRole("button", { name: "Turn on" }));
    await user.type(inCard().getByLabelText("Password", { selector: "input" }), TEST_ACCOUNT.password);
    await user.click(inCard().getByRole("button", { name: "Continue" }));
    await inCard().findByRole("img", { name: "QR code for your authenticator app" });
    await user.click(inCard().getByRole("button", { name: "Cancel" }));
    expect(inCard().getByText("Off")).toBeInTheDocument();
    await waitFor(() => expect(inCard().getByRole("button", { name: "Turn on" })).toHaveFocus());
  });
});

describe("Two-step verification: when it is on", () => {
  async function onAccount() {
    const auth = testAuth();
    await auth.enableTwoFactor(TEST_ACCOUNT.password);
    await auth.verifyTotp(DEMO_TOTP_CODE);
    useSessionStore.getState().signedIn({ ...ADA, twoFactorEnabled: true });
    return auth;
  }

  it("makes new backup codes after the password, shown once", async () => {
    const auth = await onAccount();
    const { user } = setup(auth);
    expect(inCard().getByText("On")).toBeInTheDocument();
    await user.click(inCard().getByRole("button", { name: "New backup codes" }));
    await user.type(inCard().getByLabelText("Password", { selector: "input" }), TEST_ACCOUNT.password);
    await user.click(inCard().getByRole("button", { name: "Continue" }));
    const list = await inCard().findByRole("list", { name: "Backup codes" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(10);
    expect(inCard().getByText(/Your old backup codes no longer work/)).toBeInTheDocument();
    await user.click(inCard().getByRole("button", { name: "I saved my codes" }));
    expect(inCard().getByRole("status")).toHaveTextContent("New backup codes are ready. We emailed you a confirmation.");
  });

  it("turns off after a confirm with the password", async () => {
    const auth = await onAccount();
    const disable = vi.spyOn(auth, "disableTwoFactor");
    const { user } = setup(auth);
    await user.click(inCard().getByRole("button", { name: "Turn off" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent("Turn off two-step verification?");
    await user.type(within(dialog).getByLabelText("Password", { selector: "input" }), "not-my-password");
    await user.click(within(dialog).getByRole("button", { name: "Turn off" }));
    expect(await within(dialog).findByText("That password isn't right.")).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText("Password", { selector: "input" }), TEST_ACCOUNT.password);
    await user.click(within(dialog).getByRole("button", { name: "Turn off" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(disable).toHaveBeenLastCalledWith(TEST_ACCOUNT.password);
    expect(inCard().getByText("Off")).toBeInTheDocument();
    expect(inCard().getByRole("status")).toHaveTextContent("Two-step verification is off. We emailed you a confirmation.");
    expect(useSessionStore.getState().user?.twoFactorEnabled).toBe(false);
  });

  it("does not sign the user out when a code is refused with 401", async () => {
    const { auth, user } = setup();
    vi.spyOn(auth, "verifyTotp").mockRejectedValue(new AppError("permission-denied", "x", { status: 401, code: "INVALID_CODE" }));
    await user.click(inCard().getByRole("button", { name: "Turn on" }));
    await user.type(inCard().getByLabelText("Password", { selector: "input" }), TEST_ACCOUNT.password);
    await user.click(inCard().getByRole("button", { name: "Continue" }));
    await user.type(await inCard().findByLabelText("6-digit code", { selector: "input" }), "000000");
    await user.click(inCard().getByRole("button", { name: "Turn on" }));
    expect(await inCard().findByRole("alert")).toHaveTextContent("That code isn't right.");
    expect(useSessionStore.getState().status).toBe("signed-in");
  });
});

describe("Accounts without a password", () => {
  it("lists the sign-in methods: the password for a password account", async () => {
    setup();
    const methods = await screen.findByRole("list", { name: "Sign-in methods" });
    expect(within(methods).getAllByRole("listitem").map((item) => item.textContent)).toEqual(["Password"]);
    expect(screen.getByRole("button", { name: "Change password" })).toBeInTheDocument();
  });

  it("hides Change password and explains how to add one", async () => {
    setup(await googleOnly());
    const methods = await screen.findByRole("list", { name: "Sign-in methods" });
    expect(within(methods).getAllByRole("listitem").map((item) => item.textContent)).toEqual(["Google"]);
    expect(screen.getByText("You sign in with Google. To add a password, use Forgot password on the sign-in screen.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Change password" })).toBeNull();
  });

  it("turns two-step verification on without asking for a password", async () => {
    const auth = await googleOnly();
    const enable = vi.spyOn(auth, "enableTwoFactor");
    const { user } = setup(auth);
    await screen.findByRole("list", { name: "Sign-in methods" });
    await user.click(inCard().getByRole("button", { name: "Turn on" }));
    expect(await inCard().findByRole("img", { name: "QR code for your authenticator app" })).toBeInTheDocument();
    expect(enable).toHaveBeenCalledWith(undefined);
  });

  it("deletes the account without a password field", async () => {
    const auth = await googleOnly();
    const remove = vi.spyOn(auth, "deleteUser");
    const { user } = setup(auth);
    await screen.findByRole("list", { name: "Sign-in methods" });
    await user.click(screen.getByRole("button", { name: "Delete account" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).queryByLabelText("Password", { selector: "input" })).toBeNull();
    await user.click(within(dialog).getByRole("button", { name: "Delete account" }));
    await waitFor(() => expect(useSessionStore.getState().notice).toBe("deleted"));
    expect(remove).toHaveBeenCalledWith(undefined);
  });

  it("asks to sign in again when the session is too old to delete", async () => {
    const auth = await googleOnly();
    vi.spyOn(auth, "deleteUser").mockRejectedValue(new AppError("permission-denied", "x", { status: 403, code: "SESSION_EXPIRED" }));
    const signOut = vi.spyOn(auth, "signOut");
    const { user } = setup(auth);
    await screen.findByRole("list", { name: "Sign-in methods" });
    await user.click(screen.getByRole("button", { name: "Delete account" }));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "Delete account" }));
    expect(await within(dialog).findByText("For your security, sign in again, then delete your account.")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Sign out & sign in" }));
    await waitFor(() => expect(useSessionStore.getState().status).toBe("signed-out"));
    expect(signOut).toHaveBeenCalled();
  });
});
