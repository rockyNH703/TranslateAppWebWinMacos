import { expect, type Page, test } from "@playwright/test";
import { horizontalOverflow, pickTarget, seriousViolations, startSignedIn, storedText } from "./helpers";

const ACCOUNT = { name: "Grace Hopper", email: "grace@example.com", password: "cobol-forever-1959" };
const AUTH_PAGES = ["/sign-in", "/sign-up", "/forgot-password", "/reset-password?token=e2e", "/reset-password?error=INVALID_TOKEN", "/check-email", "/two-factor"];

async function signIn(page: Page, password = ACCOUNT.password) {
  await page.getByLabel("Email").fill(ACCOUNT.email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

async function openSettings(page: Page) {
  await page.getByRole("link", { name: "Settings" }).first().click();
  await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible();
}

test("the account journey: sign up, confirm, sign in, translate, sign out, delete", async ({ page }) => {
  test.setTimeout(90_000);
  // Every screen needs an account: the app opens on Sign in.
  await page.goto("/");
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.getByRole("heading", { name: "Sign in", level: 1 })).toBeVisible();

  // Sign up, then the "check your email" step (the demo stands in for the email link).
  await page.getByRole("link", { name: "Create an account" }).click();
  await page.getByLabel("Name").fill(ACCOUNT.name);
  await page.getByLabel("Email").fill(ACCOUNT.email);
  await page.getByLabel("Password", { exact: true }).fill("short");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Use at least 10 characters.")).toBeVisible();
  await expect(page.getByLabel("Password", { exact: true })).toBeFocused();
  await page.getByLabel("Password", { exact: true }).fill(ACCOUNT.password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Check your email", level: 1 })).toBeVisible();
  await expect(page.getByText(ACCOUNT.email)).toBeVisible();
  await expect(page.getByRole("button", { name: /Resend link in \d+ s/ })).toBeDisabled();
  await page.getByRole("button", { name: "Confirm email (demo)" }).click();
  await expect(page.getByLabel("Text to translate")).toBeVisible();

  // Sign out, then back in (a wrong password first).
  await openSettings(page);
  await expect(page.getByRole("region", { name: "Account", exact: true })).toContainText(ACCOUNT.email);
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.getByRole("status")).toHaveText("You're signed out.");
  await signIn(page, "not-the-password");
  await expect(page.getByRole("alert")).toContainText("That email and password don't match.");
  await signIn(page);
  await expect(page.getByLabel("Text to translate")).toBeVisible();

  // Translate.
  await pickTarget(page, "portuguese", /Portuguese/);
  await page.getByLabel("Text to translate").fill("Where is the nearest pharmacy?");
  await expect(page.getByText("Onde fica a farmácia mais próxima?")).toBeVisible();

  // Sign out: nothing of it comes back with Back, and nothing was stored.
  await openSettings(page);
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/sign-in/);
  await expect(page.getByRole("heading", { name: "Sign in", level: 1 })).toBeVisible();
  await expect(page.getByText("Onde fica a farmácia mais próxima?")).toHaveCount(0);
  await expect(page.getByText("Where is the nearest pharmacy?")).toHaveCount(0);
  await expect(page.getByLabel("Text to translate")).toHaveCount(0);
  const stored = await storedText(page);
  expect(stored).not.toContain("pharmacy");
  expect(stored).not.toContain(ACCOUNT.password);

  // Sign in again and delete the account.
  await signIn(page);
  await expect(page.getByLabel("Text to translate")).toBeVisible();
  await expect(page.getByLabel("Text to translate")).toHaveValue("");
  await openSettings(page);
  await page.getByRole("button", { name: "Delete account" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Password", { exact: true }).fill(ACCOUNT.password);
  await dialog.getByRole("button", { name: "Delete account" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.getByRole("status")).toHaveText("Your account was deleted.");
  await signIn(page);
  await expect(page.getByRole("alert")).toContainText("That email and password don't match.");
});

test("remembers the screen a signed-out visitor asked for", async ({ page }) => {
  await page.goto("/voice");
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fvoice$/);
});

test("forgot password never says whether an account exists", async ({ page }) => {
  await page.goto("/forgot-password");
  await page.getByLabel("Email").fill("nobody@example.com");
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByRole("status")).toContainText("If an account exists for nobody@example.com");
});

test("the auth screens load no third-party script in demo mode", async ({ page }) => {
  const external: string[] = [];
  page.on("request", (request) => {
    if (!request.url().startsWith("http://127.0.0.1")) external.push(request.url());
  });
  await page.goto("/sign-up");
  await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible();
  expect(external).toEqual([]);
});

// shortcut: Playwright's Firefox intermittently crashes its content process ("Page crashed") while axe scans the
// signed-out screens (2026-12-09; not the app screens, not the delete dialog). Not an app crash: the same screens
// without axe never crash (the whole journey passed 4/4 in Firefox). Bisecting by rule, CSS, DOM part, worker count
// and fresh pages found no stable trigger, so these scans run in Chromium only (same DOM, ARIA and CSS colours).
// Re-enable for Firefox after a Playwright/Firefox or axe-core upgrade.
const AXE_FIREFOX_CRASH = "Playwright's Firefox crashes inside axe on the auth screens; scanned in Chromium";

for (const theme of ["light", "dark"] as const) {
  test(`auth screens have no serious accessibility violations (${theme})`, async ({ page, browserName }) => {
    test.skip(browserName === "firefox", AXE_FIREFOX_CRASH);
    test.setTimeout(90_000);
    await page.goto("/sign-in");
    await page.evaluate((t) => localStorage.setItem("verba.settings", JSON.stringify({ state: { theme: t }, version: 1 })), theme);
    for (const path of AUTH_PAGES) {
      await page.goto(path);
      await expect(page.locator("main h1")).toBeVisible();
      expect(await seriousViolations(page), `${theme} ${path}`).toEqual([]);
    }
  });
}

test("Check your email (after sign-up) has no serious accessibility violations", async ({ page, browserName }) => {
  test.skip(browserName === "firefox", AXE_FIREFOX_CRASH);
  await page.goto("/sign-up");
  await page.getByLabel("Name").fill(ACCOUNT.name);
  await page.getByLabel("Email").fill(ACCOUNT.email);
  await page.getByLabel("Password", { exact: true }).fill(ACCOUNT.password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("button", { name: /Resend link in \d+ s/ })).toBeDisabled();
  expect(await seriousViolations(page)).toEqual([]);
});

test("the delete-account dialog has no serious accessibility violations", async ({ page }) => {
  await startSignedIn(page);
  await page.goto("/settings");
  await page.getByRole("button", { name: "Delete account" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete account" }).click();
  await expect(page.getByRole("alertdialog").getByText("Enter your password.")).toBeVisible();
  expect(await seriousViolations(page, "[role=alertdialog]")).toEqual([]);
});

// One test per screen and width: all seven screens in one test took 23 s of the 30 s budget on mobile WebKit at 1440px.
for (const width of [320, 390, 768, 1440]) {
  for (const path of AUTH_PAGES) {
    test(`${path} has no horizontal overflow at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(path);
      await expect(page.locator("main h1")).toBeVisible();
      expect(await horizontalOverflow(page), `${path} at ${width}px`).toBeLessThanOrEqual(0);
    });
  }
}
