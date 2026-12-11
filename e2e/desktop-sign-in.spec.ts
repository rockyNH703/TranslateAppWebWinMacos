import { expect, test } from "@playwright/test";
import { DEMO_USER, horizontalOverflow, seriousViolations, startSignedIn } from "./helpers";

// The web page the desktop app opens in the system browser (demo build: the demo auth service answers the handoff).
const PORT = 49152;
const CHALLENGE = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
const STATE = "state_0123456789-abc";
const PAGE = `/desktop-sign-in?port=${PORT}&challenge=${CHALLENGE}&state=${STATE}`;
// The page names the app after this computer's OS (WebKit and the iPhone profile report macOS).
const APP = "Verba for (Windows|Mac)";

test("a visitor already signed in hands the session over only by clicking Continue (no code to compare)", async ({ page }) => {
  await startSignedIn(page);
  // The app's loopback listener isn't running here: record the hand-off request and stop it.
  await page.route(`http://127.0.0.1:${PORT}/**`, (route) => route.abort());
  await page.goto(PAGE);
  await expect(page.getByRole("heading", { name: new RegExp(`^Sign in to ${APP}$`), level: 1 })).toBeVisible();
  await expect(page.getByText(DEMO_USER.email)).toBeVisible();
  await expect(page.getByText(/confirmation code/i)).toHaveCount(0);
  expect(await seriousViolations(page)).toEqual([]);
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);

  const handoff = page.waitForRequest((request) => request.url().startsWith(`http://127.0.0.1:${PORT}/`));
  await page.getByRole("button", { name: "Continue" }).click();
  const callback = new URL((await handoff).url());
  expect(callback.pathname).toBe("/callback");
  expect(callback.searchParams.get("state")).toBe(STATE);
  expect(callback.searchParams.get("code")).toBeTruthy();
});

test("Continue with Google from the app: Google, then straight back to the app, no click", async ({ page }) => {
  const handoff = page.waitForRequest((request) => request.url().startsWith(`http://127.0.0.1:${PORT}/`));
  await page.route(`http://127.0.0.1:${PORT}/**`, (route) => route.abort());
  // Demo build: the demo Google account signs in at once (the real provider's page is outside this test).
  await page.addInitScript(() => sessionStorage.setItem("verba.demo-providers", "google"));
  await page.goto(`${PAGE}&provider=google`);
  const callback = new URL((await handoff).url());
  expect(callback.pathname).toBe("/callback");
  expect(callback.searchParams.get("state")).toBe(STATE);
  expect(callback.searchParams.get("code")).toBeTruthy();
});

test("cancel hands nothing over", async ({ page }) => {
  await startSignedIn(page);
  let handedOver = false;
  await page.route(`http://127.0.0.1:${PORT}/**`, (route) => {
    handedOver = true;
    return route.abort();
  });
  await page.goto(PAGE);
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("status")).toHaveText("Cancelled. You can close this tab.");
  await expect(page.getByRole("button", { name: "Continue" })).toHaveCount(0);
  expect(handedOver).toBe(false);
});

test("a signed-out visitor signs in first and comes back to the same link", async ({ page }) => {
  await page.goto(PAGE);
  await expect(page.getByRole("heading", { name: "Sign in", level: 1 })).toBeVisible();
  await expect(page.getByText(new RegExp(`^Sign in to continue to ${APP}\\.$`))).toBeVisible();
  expect(new URL(page.url()).searchParams.get("next")).toBe(PAGE);
});

test("an invalid link says so", async ({ page }) => {
  await startSignedIn(page);
  await page.goto("/desktop-sign-in?port=80&challenge=short&state=x");
  await expect(page.getByRole("heading", { name: "This sign-in link isn't valid", level: 1 })).toBeVisible();
  await expect(page.getByText("Start again from the Verba app.")).toBeVisible();
  expect(await seriousViolations(page)).toEqual([]);
});
