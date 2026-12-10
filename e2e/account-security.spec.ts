import { expect, type Page, test } from "@playwright/test";
import { horizontalOverflow, seriousViolations } from "./helpers";

// Demo mode: accounts live in the page's memory, so each test creates its own and moves only with in-app links.
const ACCOUNT = { name: "Katherine Johnson", email: "katherine@example.com", password: "orbital-mechanics-62" };
const NEW_PASSWORD = "trajectory-math-1962";
// Every test signs up first; WebKit under a full parallel run needs more than the default 30 s.
test.describe.configure({ timeout: 60_000 });

async function createAccount(page: Page) {
  await page.goto("/sign-up");
  await page.getByLabel("Name").fill(ACCOUNT.name);
  await page.getByLabel("Email").fill(ACCOUNT.email);
  await page.getByLabel("Password", { exact: true }).fill(ACCOUNT.password);
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByRole("button", { name: "Confirm email (demo)" }).click();
  await expect(page.getByLabel("Text to translate")).toBeVisible();
  await page.getByRole("link", { name: "Settings" }).first().click();
  await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible();
}

const security = (page: Page) => page.getByRole("region", { name: "Account security" });
const devices = (page: Page) => security(page).getByRole("list", { name: "Signed-in devices" }).getByRole("listitem");

test("changes the password: explains refusals, then signs in with the new one", async ({ page }) => {
  await createAccount(page);
  const area = security(page);
  const current = area.getByLabel("Current password", { exact: true });
  const next = area.getByLabel("New password", { exact: true });
  const submit = area.getByRole("button", { name: "Change password" });

  await current.fill("not-my-password");
  await next.fill(NEW_PASSWORD);
  await submit.click();
  await expect(area.getByRole("alert")).toHaveText("That password isn't right.");

  await current.fill(ACCOUNT.password);
  await next.fill("password123");
  await submit.click();
  await expect(area.getByRole("alert")).toHaveText("This password is too common and easy to guess. Choose a different one.");

  await next.fill("katherine-in-space");
  await submit.click();
  await expect(area.getByRole("alert")).toHaveText("Don't use your name or email address in your password.");

  await next.fill(NEW_PASSWORD);
  await submit.click();
  await expect(area.getByRole("status").filter({ hasText: "Password changed" })).toHaveText("Password changed. Other devices were signed out.");
  await expect(current).toHaveValue("");
  await expect(next).toHaveValue("");
  await expect(devices(page)).toHaveCount(1);

  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await page.getByLabel("Email").fill(ACCOUNT.email);
  await page.getByLabel("Password", { exact: true }).fill(ACCOUNT.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert")).toContainText("That email and password don't match.");
  await page.getByLabel("Password", { exact: true }).fill(NEW_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByLabel("Text to translate")).toBeVisible();
});

test("lists the devices and signs one, then all other devices out", async ({ page }) => {
  await createAccount(page);
  const area = security(page);
  await expect(devices(page)).toHaveCount(3);
  await expect(devices(page).first()).toContainText("This device");
  await expect(devices(page).first().getByRole("button")).toHaveCount(0);

  await area.getByRole("button", { name: "Sign out Safari on iPhone" }).click();
  await expect(area.getByText("Safari on iPhone was signed out.")).toBeVisible();
  await expect(devices(page)).toHaveCount(2);
  await expect(area.getByRole("heading", { name: "Your devices" })).toBeFocused();

  await area.getByRole("button", { name: "Sign out of other devices" }).click();
  await expect(area.getByText("Other devices were signed out.")).toBeVisible();
  await expect(devices(page)).toHaveCount(1);
  await expect(area.getByRole("button", { name: "Sign out of other devices" })).toBeDisabled();
  await expect(area.getByText("No other devices are signed in.")).toBeVisible();
});

test("signs out everywhere after confirming, with nothing behind Back", async ({ page }) => {
  await createAccount(page);
  await security(page).getByRole("button", { name: "Sign out everywhere" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("Sign out everywhere?");
  await dialog.getByRole("button", { name: "Sign out everywhere" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.getByRole("status")).toHaveText("You were signed out on all devices.");
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Sign in", level: 1 })).toBeVisible();
  await expect(page.getByRole("region", { name: "Account security" })).toHaveCount(0);
});

test("the security area has no serious accessibility violations and fits 320px", async ({ page }) => {
  test.setTimeout(90_000); // axe twice plus a sign-up: slow in WebKit under a full parallel run
  await createAccount(page);
  const area = security(page);
  await expect(devices(page)).toHaveCount(3);
  await area.getByRole("button", { name: "Change password" }).click(); // shows the field errors too
  await expect(area.getByText("Enter your current password.")).toBeVisible();
  expect(await seriousViolations(page, "main")).toEqual([]);

  await area.getByRole("button", { name: "Sign out everywhere" }).click();
  await expect(page.getByRole("alertdialog")).toBeVisible();
  expect(await seriousViolations(page, "[role=alertdialog]")).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(area.getByRole("button", { name: "Sign out everywhere" })).toBeFocused();

  await page.setViewportSize({ width: 320, height: 800 });
  await expect(devices(page)).toHaveCount(3);
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
});
