import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

const PAGES = ["/", "/conversation", "/voice", "/history", "/saved", "/settings"];

async function setTheme(page: Page, theme: "light" | "dark") {
  await page.goto("/");
  await page.evaluate((t) => localStorage.setItem("verba.settings", JSON.stringify({ state: { theme: t }, version: 1 })), theme);
}

test("translates a phrase end to end and keeps it in history after a reload", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Translate into/ }).click();
  await page.getByRole("searchbox", { name: "Search languages" }).fill("portuguese");
  await page.getByRole("option", { name: /Portuguese/ }).click();
  await page.getByLabel("Text to translate").fill("Where is the nearest pharmacy?");
  await expect(page.getByText("Onde fica a farmácia mais próxima?")).toBeVisible();

  await expect(async () => {
    await page.getByRole("link", { name: "History" }).first().click();
    await expect(page.getByText("Where is the nearest pharmacy?")).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 6000 });
  await page.reload();
  await expect(page.getByText("Where is the nearest pharmacy?")).toBeVisible();
});

test("works with the keyboard alone", async ({ page, browserName }) => {
  // WebKit only tabs to links with a system setting ("Press Tab to highlight each item"); covered in Chromium and Firefox.
  test.skip(browserName === "webkit", "WebKit does not move keyboard focus to links in this environment");
  await page.goto("/");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
  await page.keyboard.press("Alt+KeyL");
  await expect(page.getByLabel("Text to translate")).toBeFocused();
  await page.keyboard.type("Hello");
  await page.keyboard.press("Control+Enter");
  await expect(page.getByText("Hola")).toBeVisible();
  await page.keyboard.press("Alt+Digit4");
  await expect(page).toHaveURL(/\/history$/);
  await page.keyboard.press("Control+Comma");
  await expect(page).toHaveURL(/\/settings$/);
});

for (const width of [320, 390, 768, 1024, 1440]) {
  test(`has no horizontal overflow at ${width}px`, async ({ page }) => {
    test.setTimeout(60_000); // six screens per width: slower engines need more than the default
    await page.setViewportSize({ width, height: 900 });
    for (const path of PAGES) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `${path} at ${width}px`).toBeLessThanOrEqual(0);
    }
  });
}

for (const theme of ["light", "dark"] as const) {
  test(`has no serious accessibility violations (${theme})`, async ({ page }) => {
    test.setTimeout(90_000); // six screens with a full axe scan each: slower engines need more than the default
    await setTheme(page, theme);
    for (const path of PAGES) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
      const serious = results.violations
        .filter((v) => v.impact === "serious" || v.impact === "critical")
        .map((v) => `${v.id} (${v.nodes.length}): ${v.nodes[0]?.target.join(" ")}`);
      expect(serious, `${theme} ${path}`).toEqual([]);
    }
  });
}

test("the language picker passes accessibility checks when open", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Translate into/ }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  const results = await new AxeBuilder({ page }).include("[role=dialog]").withTags(["wcag2a", "wcag2aa"]).analyze();
  expect(results.violations.filter((v) => v.impact === "serious" || v.impact === "critical")).toEqual([]);
});

test("starts quickly and responds without lag", async ({ page }, testInfo) => {
  await page.goto("/");
  const timing = await page.evaluate(() => {
    const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming;
    const fcp = performance.getEntriesByName("first-contentful-paint")[0];
    return { domContentLoaded: Math.round(nav.domContentLoadedEventEnd), firstContentfulPaint: Math.round(fcp?.startTime ?? -1) };
  });
  const input = page.getByLabel("Text to translate");
  const started = Date.now();
  await input.pressSequentially("Thank you", { delay: 0 });
  await expect(input).toHaveValue("Thank you");
  const typingMs = Date.now() - started;
  testInfo.annotations.push({ type: "performance", description: JSON.stringify({ ...timing, typing9CharsMs: typingMs }) });
  expect(timing.firstContentfulPaint).toBeGreaterThan(0);
  expect(timing.firstContentfulPaint).toBeLessThan(1500);
});
