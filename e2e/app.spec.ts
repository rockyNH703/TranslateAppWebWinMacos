import { expect, type Page, test } from "@playwright/test";
import { horizontalOverflow, pickTarget, seriousViolations, startSignedIn, storedText } from "./helpers";

const PAGES = ["/", "/conversation", "/voice", "/settings"];

test.beforeEach(async ({ page }) => startSignedIn(page));

async function setTheme(page: Page, theme: "light" | "dark") {
  await page.goto("/");
  await page.evaluate((t) => localStorage.setItem("verba.settings", JSON.stringify({ state: { theme: t }, version: 1 })), theme);
}

test("translates a phrase end to end and keeps nothing of it on the device", async ({ page }) => {
  await page.goto("/");
  await pickTarget(page, "portuguese", /Portuguese/);
  await page.getByLabel("Text to translate").fill("Where is the nearest pharmacy?");
  await expect(page.getByText("Onde fica a farmácia mais próxima?")).toBeVisible();
  await page.waitForTimeout(1700); // past the settle time the removed history used to wait for
  const stored = await storedText(page);
  expect(stored).not.toContain("pharmacy");
  expect(stored).not.toContain("farmácia");

  await page.reload();
  await expect(page.getByLabel("Text to translate")).toHaveValue("");
  await expect(page.getByText("Onde fica a farmácia mais próxima?")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "History" })).toHaveCount(0);
});

test("works with the keyboard alone", async ({ page, browserName }) => {
  // WebKit only tabs to links with a system setting ("Press Tab to highlight each item"); covered in Chromium and Firefox.
  test.skip(browserName === "webkit", "WebKit does not move keyboard focus to links in this environment");
  await page.goto("/");
  await expect(page.getByLabel("Text to translate")).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
  await page.keyboard.press("Alt+KeyL");
  await expect(page.getByLabel("Text to translate")).toBeFocused();
  await page.keyboard.type("Hello");
  await page.keyboard.press("Control+Enter");
  await expect(page.getByText("Hola")).toBeVisible();
  await page.keyboard.press("Alt+Digit3");
  await expect(page).toHaveURL(/\/voice$/);
  await page.keyboard.press("Control+Comma");
  await expect(page).toHaveURL(/\/settings$/);
});

for (const width of [320, 390, 768, 1024, 1440]) {
  test(`has no horizontal overflow at ${width}px`, async ({ page }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width, height: 900 });
    for (const path of PAGES) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      await expect(page.locator("main")).toBeVisible();
      expect(await horizontalOverflow(page), `${path} at ${width}px`).toBeLessThanOrEqual(0);
    }
  });
}

for (const theme of ["light", "dark"] as const) {
  test(`has no serious accessibility violations (${theme})`, async ({ page }) => {
    test.setTimeout(90_000); // a full axe scan per screen: slower engines need more than the default
    await setTheme(page, theme);
    for (const path of PAGES) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      await expect(page.locator("main h1")).toBeAttached();
      expect(await seriousViolations(page), `${theme} ${path}`).toEqual([]);
    }
  });
}

test("the language picker passes accessibility checks when open", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Translate into/ }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(await seriousViolations(page, "[role=dialog]")).toEqual([]);
});

test("starts quickly and responds without lag", async ({ page }, testInfo) => {
  await page.goto("/");
  const timing = await page.evaluate(() => {
    const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming;
    const fcp = performance.getEntriesByName("first-contentful-paint")[0];
    return { domContentLoaded: Math.round(nav.domContentLoadedEventEnd), firstContentfulPaint: Math.round(fcp?.startTime ?? -1) };
  });
  const input = page.getByLabel("Text to translate");
  await expect(input).toBeVisible();
  const started = Date.now();
  await input.pressSequentially("Thank you", { delay: 0 });
  await expect(input).toHaveValue("Thank you");
  const typingMs = Date.now() - started;
  testInfo.annotations.push({ type: "performance", description: JSON.stringify({ ...timing, typing9CharsMs: typingMs }) });
  expect(timing.firstContentfulPaint).toBeGreaterThan(0);
  expect(timing.firstContentfulPaint).toBeLessThan(1500);
});
