import { expect, type Page, test } from "@playwright/test";
import { horizontalOverflow, seriousViolations } from "./helpers";

// Demo mode: accounts live in the page's memory, so each test creates its own and moves only with in-app links.
const ACCOUNT = { name: "Mary Jackson", email: "mary@example.com", password: "wind-tunnel-1958" };
// The demo auth service accepts this authenticator code (a real one is checked by the live auth service).
const DEMO_CODE = "123456";
// Sign-up plus axe scans: slow in WebKit under a full parallel run.
test.describe.configure({ timeout: 90_000 });

async function createAccount(page: Page) {
  await page.goto("/sign-up");
  await page.getByLabel("Name").fill(ACCOUNT.name);
  await page.getByLabel("Email").fill(ACCOUNT.email);
  await page.getByLabel("Password", { exact: true }).fill(ACCOUNT.password);
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByRole("button", { name: "Confirm email (demo)" }).click();
  await expect(page.getByLabel("Text to translate")).toBeVisible();
  await openSettings(page);
}

async function openSettings(page: Page) {
  await page.getByRole("link", { name: "Settings" }).first().click();
  await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible();
}

async function signIn(page: Page) {
  await page.getByLabel("Email").fill(ACCOUNT.email);
  await page.getByLabel("Password", { exact: true }).fill(ACCOUNT.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Two-step verification", level: 1 })).toBeVisible();
}

const card = (page: Page) => page.getByRole("region", { name: "Two-step verification" });

/** From Settings: password, then the QR step. */
async function startSetup(page: Page) {
  const area = card(page);
  await area.getByRole("button", { name: "Turn on" }).click();
  await area.getByLabel("Password", { exact: true }).fill(ACCOUNT.password);
  await area.getByRole("button", { name: "Continue" }).click();
  await expect(area.getByRole("img", { name: "QR code for your authenticator app" })).toBeVisible();
}

test("two-step verification: turn on, sign out, sign in with a backup code (once)", async ({ page }) => {
  await createAccount(page);
  await startSetup(page);
  await card(page).getByLabel("6-digit code").fill(DEMO_CODE);
  await card(page).getByRole("button", { name: "Turn on" }).click();
  const list = card(page).getByRole("list", { name: "Backup codes" }).getByRole("listitem");
  await expect(list).toHaveCount(10);
  const codes = await list.allTextContents();
  await card(page).getByRole("button", { name: "I saved my codes" }).click();
  await expect(card(page).getByRole("status")).toHaveText("Two-step verification is on. We emailed you a confirmation.");
  await expect(card(page).getByText("On", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await signIn(page);
  await expect(page).toHaveURL(/\/two-factor$/);

  await page.getByLabel("6-digit code").fill("000000");
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page.getByRole("alert")).toContainText("That code isn't right.");

  await page.getByRole("button", { name: "Use a backup code instead" }).click();
  await expect(page.getByLabel("Backup code")).toBeFocused();
  await page.getByLabel("Backup code").fill(codes[0]);
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page.getByLabel("Text to translate")).toBeVisible();

  // The same backup code does not work twice.
  await openSettings(page);
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await signIn(page);
  await page.getByRole("button", { name: "Use a backup code instead" }).click();
  await page.getByLabel("Backup code").fill(codes[0]);
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page.getByRole("alert")).toHaveText("That backup code isn't right, or it was already used.");
});

test("two-step verification: setup, codes, turn-off dialog and challenge are accessible and fit 320px", async ({ page, browserName }) => {
  await createAccount(page);
  const area = card(page);
  await startSetup(page);
  await area.getByRole("button", { name: "Turn on" }).click(); // shows the field error too
  await expect(area.getByText("Enter the 6-digit code from your authenticator app.")).toBeVisible();
  expect(await seriousViolations(page, "main")).toEqual([]);
  await page.setViewportSize({ width: 320, height: 800 });
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);

  await area.getByLabel("6-digit code").fill(DEMO_CODE);
  await area.getByRole("button", { name: "Turn on" }).click();
  await expect(area.getByRole("list", { name: "Backup codes" }).getByRole("listitem")).toHaveCount(10);
  expect(await seriousViolations(page, "main")).toEqual([]);
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await area.getByRole("button", { name: "I saved my codes" }).click();

  await area.getByRole("button", { name: "Turn off" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("Turn off two-step verification?");
  expect(await seriousViolations(page, "[role=alertdialog]")).toEqual([]);
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await dialog.getByLabel("Password", { exact: true }).fill(ACCOUNT.password);
  await dialog.getByRole("button", { name: "Turn off" }).click();
  await expect(area.getByRole("status")).toHaveText("Two-step verification is off. We emailed you a confirmation.");

  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await page.goto("/two-factor");
  await expect(page.getByRole("heading", { name: "Two-step verification", level: 1 })).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  // Playwright's Firefox crashes inside axe on the signed-out screens (see auth.spec.ts); scanned in the other engines.
  if (browserName !== "firefox") expect(await seriousViolations(page)).toEqual([]);
});

test("Google and Apple buttons are hidden until the auth service offers them", async ({ page }) => {
  for (const path of ["/sign-in", "/sign-up"]) {
    await page.goto(path);
    await expect(page.getByLabel("Email")).toBeVisible();
    await expect(page.getByRole("button", { name: /Continue with/ })).toHaveCount(0);
  }
});

test("Google and Apple buttons show when offered, fit 320px, and sign in (demo)", async ({ page, browserName }) => {
  await page.addInitScript(() => sessionStorage.setItem("verba.demo-providers", "google,apple"));
  await page.setViewportSize({ width: 320, height: 800 });
  for (const path of ["/sign-in", "/sign-up"]) {
    await page.goto(path);
    await expect(page.getByRole("button", { name: "Continue with Google" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Continue with Apple" })).toBeVisible();
    expect(await horizontalOverflow(page), path).toBeLessThanOrEqual(0);
    if (browserName !== "firefox") expect(await seriousViolations(page), path).toEqual([]);
  }

  await page.goto("/sign-in?error=oauth");
  // The page's own status line, not the social block's (empty) screen-reader one, which appears once providers load.
  await expect(page.getByRole("status").filter({ hasText: "Sign-in with Google or Apple" })).toHaveText("Sign-in with Google or Apple didn't finish. Try again.");

  await page.getByRole("button", { name: "Continue with Google" }).click();
  await expect(page.getByLabel("Text to translate")).toBeVisible();
  await openSettings(page);
  await expect(page.getByRole("list", { name: "Sign-in methods" })).toHaveText("Google");
  await expect(page.getByText("You sign in with Google. To add a password, use Forgot password on the sign-in screen.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Change password" })).toHaveCount(0);
});
