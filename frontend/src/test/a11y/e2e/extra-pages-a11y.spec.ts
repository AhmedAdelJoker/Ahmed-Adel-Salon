import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

/**
 * Verification-only scan of the remaining cockpit pages (no fixes asserted).
 * Logs violations with their DOM targets so they can be triaged.
 */

const CASHIER_ROUTES = ["/reception-board", "/customers", "/invoices"];

test("remaining pages (cashier session) - no axe violations", async ({ page }) => {
  test.setTimeout(300000);
  const lines: string[] = [];
  const violations: string[] = [];
  for (const route of CASHIER_ROUTES) {
    await page.goto(route);
    await page.waitForLoadState("networkidle").catch(() => undefined);
    const results = await new AxeBuilder({ page }).analyze();
    lines.push(`${route}: ${results.violations.length} violations`);
    for (const v of results.violations) {
      lines.push(
        `  - [${v.impact}] ${v.id} x${v.nodes.length}: ${v.nodes
          .map((n) => n.target.join(" "))
          .join(" | ")}`,
      );
      violations.push(`${route}:${v.id}`);
    }
  }
  console.log(lines.join("\n"));
  expect(violations).toEqual([]);
});

test("approvals page (accountant state) - no axe violations", async ({ browser, baseURL }) => {
  test.setTimeout(300000);
  const context = await browser.newContext({
    baseURL,
    storageState: "test-results-auth/financial.json",
  });
  const page = await context.newPage();
  try {
    await page.goto("/approvals");
    await page.waitForLoadState("networkidle").catch(() => undefined);
    const results = await new AxeBuilder({ page }).analyze();
    console.log(
      [
        `/approvals: ${results.violations.length} violations`,
        ...results.violations.map(
          (v) =>
            `  - [${v.impact}] ${v.id} x${v.nodes.length}: ${v.nodes
              .map((n) => n.target.join(" "))
              .join(" | ")}`,
        ),
      ].join("\n"),
    );
    expect(page.url()).toContain("/approvals");
    expect(results.violations.map((v) => v.id)).toEqual([]);
  } finally {
    await context.close();
  }
});
