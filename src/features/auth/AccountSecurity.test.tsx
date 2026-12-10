import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useSessionStore } from "@/features/auth/sessionStore";
import SettingsPage from "@/features/settings/SettingsPage";
import type { AuthDevice } from "@/services/auth/types";
import { AppError } from "@/services/errors";
import { renderWithProviders, TEST_ACCOUNT, testAuth, testServices } from "@/test/render";

const MINUTE = 60_000;
const ago = (minutes: number) => new Date(Date.now() - minutes * MINUTE).toISOString();
const device = (id: string, userAgent: string | null, minutes: number, current = false): AuthDevice => ({
  id,
  current,
  createdAt: ago(10_000),
  lastActiveAt: ago(minutes),
  expiresAt: new Date(Date.now() + 7 * 24 * 60 * MINUTE).toISOString(),
  userAgent,
});
const DEVICES: AuthDevice[] = [
  device("s1", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36", 0, true),
  device("s2", "Mozilla/5.0 (X11; Linux x86_64; rv:135.0) Gecko/20100101 Firefox/135.0", 5),
  device("s3", null, 3 * 60),
];

function setup(configure?: (auth: ReturnType<typeof testAuth>) => void) {
  const auth = testAuth();
  configure?.(auth);
  renderWithProviders(<SettingsPage />, { path: "/settings", services: testServices({ auth }) });
  return { auth, user: userEvent.setup() };
}

const security = () => screen.getByRole("region", { name: "Account security" });
// Only the device rows (the security area also lists the sign-in methods).
const deviceRows = () => within(screen.getByRole("list", { name: "Signed-in devices" })).getAllByRole("listitem");
const currentField = () => screen.getByLabelText("Current password", { selector: "input" });
const newField = () => screen.getByLabelText("New password", { selector: "input" });

beforeEach(() => {
  useSessionStore.getState().signedIn({ id: "u1", name: TEST_ACCOUNT.name, email: TEST_ACCOUNT.email, emailVerified: true, twoFactorEnabled: false });
});

describe("Change password", () => {
  it("checks the fields first and moves focus to the first problem", async () => {
    const { auth, user } = setup();
    const change = vi.spyOn(auth, "changePassword");
    await user.click(screen.getByRole("button", { name: "Change password" }));
    expect(currentField()).toHaveAccessibleDescription("Enter your current password.");
    expect(currentField()).toHaveFocus();
    expect(newField()).toHaveAccessibleDescription(/At least 10 characters\.\s*Use at least 10 characters\./);
    expect(change).not.toHaveBeenCalled();
  });

  it("changes the password, says other devices were signed out, clears the fields and refreshes the devices", async () => {
    const { auth, user } = setup();
    const change = vi.spyOn(auth, "changePassword");
    await within(security()).findByText("This device");
    const before = deviceRows().length;
    expect(before).toBeGreaterThan(1);

    await user.type(currentField(), TEST_ACCOUNT.password);
    await user.type(newField(), "a-brand-new-secret");
    await user.click(screen.getByRole("button", { name: "Change password" }));

    expect(await screen.findByText("Password changed. Other devices were signed out.")).toBeInTheDocument();
    expect(change).toHaveBeenCalledWith(TEST_ACCOUNT.password, "a-brand-new-secret");
    expect(currentField()).toHaveValue("");
    expect(newField()).toHaveValue("");
    await waitFor(() => expect(deviceRows()).toHaveLength(1));
    expect(screen.getByRole("button", { name: "Change password" })).toHaveFocus();
  });

  it.each([
    ["INVALID_PASSWORD", 400, "That password isn't right."],
    ["PASSWORD_TOO_SHORT", 400, "Use at least 10 characters."],
    ["PASSWORD_TOO_LONG", 400, "Use at most 128 characters."],
    ["PASSWORD_TOO_COMMON", 400, "This password is too common and easy to guess. Choose a different one."],
    ["PASSWORD_CONTAINS_EMAIL", 400, "Don't use your name or email address in your password."],
  ])("explains %s", async (code, status, message) => {
    const { auth, user } = setup((a) => vi.spyOn(a, "changePassword").mockRejectedValue(new AppError("invalid-request", "x", { status, code })));
    await user.type(currentField(), "whatever-it-is");
    await user.type(newField(), "something-new-1");
    await user.click(screen.getByRole("button", { name: "Change password" }));
    expect(await within(security()).findByRole("alert")).toHaveTextContent(message);
    expect(auth.changePassword).toHaveBeenCalled();
  });

  it("tells the user how long to wait when rate limited", async () => {
    const { user } = setup((a) =>
      vi.spyOn(a, "changePassword").mockRejectedValue(new AppError("rate-limited", "x", { status: 429, retryAfterSeconds: 120 })),
    );
    await user.type(currentField(), "whatever-it-is");
    await user.type(newField(), "something-new-1");
    await user.click(screen.getByRole("button", { name: "Change password" }));
    expect(await within(security()).findByRole("alert")).toHaveTextContent("Too many attempts. Try again in 2 minutes.");
  });
});

describe("Your devices", () => {
  it("shows a loading placeholder, then one row per device with this device marked", async () => {
    let finish: (devices: AuthDevice[]) => void = () => {};
    setup((a) => vi.spyOn(a, "listDevices").mockReturnValue(new Promise((resolve) => (finish = resolve))));
    expect(within(security()).getByLabelText("Loading devices")).toHaveAttribute("aria-busy", "true");
    finish(DEVICES);

    const list = await within(security()).findByRole("list", { name: "Signed-in devices" });
    const rows = within(list).getAllByRole("listitem");
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent("Chrome on Windows");
    expect(rows[0]).toHaveTextContent("This device");
    expect(rows[0]).toHaveTextContent("Active just now");
    expect(within(rows[0]).queryByRole("button")).toBeNull();
    expect(rows[1]).toHaveTextContent("Firefox on Linux");
    expect(rows[1]).toHaveTextContent("Last active 5 minutes ago");
    expect(within(rows[1]).getByRole("button", { name: "Sign out Firefox on Linux" })).toBeInTheDocument();
    expect(rows[2]).toHaveTextContent("Unknown device");
    expect(rows[2]).toHaveTextContent("Last active 3 hours ago");
  });

  it("explains a failed load and tries again on request", async () => {
    const { auth, user } = setup((a) => vi.spyOn(a, "listDevices").mockRejectedValueOnce(new AppError("network", "offline")).mockResolvedValue(DEVICES));
    expect(await within(security()).findByRole("alert")).toHaveTextContent(/Couldn't load your devices/);
    await user.click(within(security()).getByRole("button", { name: "Retry" }));
    expect(await within(security()).findByText("Firefox on Linux")).toBeInTheDocument();
    expect(auth.listDevices).toHaveBeenCalledTimes(2);
  });

  it("says so when no device is listed", async () => {
    setup((a) => vi.spyOn(a, "listDevices").mockResolvedValue([]));
    expect(await within(security()).findByText("No signed-in devices found.")).toBeInTheDocument();
    expect(within(security()).getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });

  it("signs one other device out and moves focus to the list", async () => {
    let devices = DEVICES;
    const { auth, user } = setup((a) => {
      vi.spyOn(a, "listDevices").mockImplementation(async () => devices);
      vi.spyOn(a, "revokeDevice").mockImplementation(async (id) => {
        devices = devices.filter((d) => d.id !== id);
      });
    });
    await user.click(await within(security()).findByRole("button", { name: "Sign out Firefox on Linux" }));
    expect(auth.revokeDevice).toHaveBeenCalledWith("s2");
    expect(await within(security()).findByText("Firefox on Linux was signed out.")).toBeInTheDocument();
    await waitFor(() => expect(within(security()).queryByRole("button", { name: "Sign out Firefox on Linux" })).toBeNull());
    expect(screen.getByRole("heading", { name: "Your devices" })).toHaveFocus();
  });

  it("explains a device that was already signed out and refreshes the list", async () => {
    const { auth, user } = setup((a) => {
      vi.spyOn(a, "listDevices").mockResolvedValue(DEVICES);
      vi.spyOn(a, "revokeDevice").mockRejectedValue(new AppError("invalid-request", "x", { status: 404, code: "DEVICE_NOT_FOUND" }));
    });
    await user.click(await within(security()).findByRole("button", { name: "Sign out Firefox on Linux" }));
    expect(await within(security()).findByRole("alert")).toHaveTextContent("That device is already signed out.");
    await waitFor(() => expect(auth.listDevices).toHaveBeenCalledTimes(2));
  });

  it("signs out every other device", async () => {
    const { auth, user } = setup();
    const revokeOthers = vi.spyOn(auth, "revokeOtherSessions");
    await within(security()).findByText("This device");
    await user.click(screen.getByRole("button", { name: "Sign out of other devices" }));
    expect(revokeOthers).toHaveBeenCalled();
    expect(await within(security()).findByText("Other devices were signed out.")).toBeInTheDocument();
    await waitFor(() => expect(deviceRows()).toHaveLength(1));
    expect(screen.getByRole("button", { name: "Sign out of other devices" })).toBeDisabled();
  });

  it("signs this tab out when the device list says the session has ended", async () => {
    setup((a) => vi.spyOn(a, "listDevices").mockRejectedValue(new AppError("permission-denied", "x", { status: 401 })));
    await waitFor(() => expect(useSessionStore.getState()).toMatchObject({ status: "signed-out", notice: "expired" }));
  });

  it("asks before signing out everywhere", async () => {
    const { auth, user } = setup();
    const revokeAll = vi.spyOn(auth, "revokeSessions");
    await user.click(screen.getByRole("button", { name: "Sign out everywhere" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent("Sign out everywhere?");
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(revokeAll).not.toHaveBeenCalled();
    expect(useSessionStore.getState().status).toBe("signed-in");
  });
});
