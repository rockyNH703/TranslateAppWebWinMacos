import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

export const DEMO_USER = { id: "e2e-user", name: "E2E Tester", email: "e2e@example.com", emailVerified: true };

/**
 * Starts every page load of this tab signed in to the demo (mock) auth service, which keeps its signed-in user in
 * sessionStorage. The full sign-up / sign-in journey is covered in auth.spec.ts.
 */
export async function startSignedIn(page: Page): Promise<void> {
  await page.addInitScript((user) => sessionStorage.setItem("verba.demo-session", JSON.stringify(user)), DEMO_USER);
}

export async function seriousViolations(page: Page, include?: string): Promise<string[]> {
  let builder = new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]);
  if (include) builder = builder.include(include);  const results = await builder.analyze();
  return results.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.id} (${v.nodes.length}): ${v.nodes[0]?.target.join(" ")} ${v.nodes[0]?.failureSummary?.replace(/\s+/g, " ") ?? ""}`.trim());
}

export async function horizontalOverflow(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}

/** Everything the app left in browser storage, as one string. */
export async function storedText(page: Page): Promise<string> {
  return page.evaluate(() => {
    const dump = (storage: Storage) => Object.keys(storage).map((key) => `${key}=${storage.getItem(key)}`);
    return [...dump(localStorage), ...dump(sessionStorage)].join("\n");
  });
}

export async function pickTarget(page: Page, search: string, option: RegExp): Promise<void> {
  await page.getByRole("button", { name: /Translate into/ }).click();
  await page.getByRole("searchbox", { name: "Search languages" }).fill(search);
  await page.getByRole("option", { name: option }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
}
