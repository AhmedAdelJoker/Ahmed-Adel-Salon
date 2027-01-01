import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { existsSync } from "node:fs";

/**
 * Live accessibility + narrow-viewport verification for the owner cockpit
 * (`/owner`), which is gated to the owner/admin roles.
 *
 * The owner storage state is produced by `global-setup.ts` using the throwaway
 * `e2e_owner` account seeded by `backend/scripts/seed_e2e_users.py` (override
 * with E2E_OWNER_USERNAME / E2E_OWNER_PASSWORD). The first sign-in lands in the
 * mandatory-2FA grace window, so a full session is issued without an
 * authenticator code. If the owner login is unavailable the spec skips, like
 * the financial spec does when e2e_accountant is missing.
 */

const OWNER_AUTH_STATE = "test-results-auth/owner.json";
const OWNER_ROUTE = "/owner";

const VIEWPORTS = [
  { name: "desktop", width: 1280, height: 720 },
  { name: "360x640", width: 360, height: 640 },
  { name: "320x568", width: 320, height: 568 },
] as const;

interface OverflowReport {
  innerWidth: number;
  clientWidth: number;
  documentScrollWidth: number;
  bodyScrollWidth: number;
}

function formatViolations(
  results: Awaited<ReturnType<AxeBuilder["analyze"]>>,
): string[] {
  return results.violations.map(
    (v) =>
      `  - [${v.impact}] ${v.id} x${v.nodes.length}: ${v.nodes
        .map((n) => `${n.target.join(" ")} :: ${(n.failureSummary ?? "").replace(/\s+/g, " ").slice(0, 240)}`)
        .join(" | ")}`,
  );
}

async function settle(page: Page): Promise<void> {
  await page.waitForLoadState("networkidle", { timeout: 30000 }).catch(() => undefined);
  await page.evaluate(() => document.fonts.ready).catch(() => undefined);
  await page
    .evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())))
    .catch(() => undefined);
}

async function measureOverflow(page: Page): Promise<OverflowReport> {
  return page.evaluate(() => {
    const doc = document.documentElement;
    return {
      innerWidth: window.innerWidth,
      clientWidth: doc.clientWidth,
      documentScrollWidth: doc.scrollWidth,
      bodyScrollWidth: document.body?.scrollWidth ?? 0,
    };
  });
}

for (const viewport of VIEWPORTS) {
  test(`owner dashboard - no axe violations and no horizontal overflow (${viewport.name})`, async ({
    browser,
    baseURL,
  }) => {
    test.setTimeout(300000);
    test.skip(
      !existsSync(OWNER_AUTH_STATE),
      "No owner auth state - seed e2e_owner (backend/scripts/seed_e2e_users.py) " +
        "or set E2E_OWNER_USERNAME/E2E_OWNER_PASSWORD.",
    );

    const context = await browser.newContext({
      baseURL,
      storageState: OWNER_AUTH_STATE,
      viewport: { width: viewport.width, height: viewport.height },
    });
    const page = await context.newPage();
    try {
      await page.goto(OWNER_ROUTE);
      await settle(page);
      const pathname = new URL(page.url()).pathname;
      const overflow = await measureOverflow(page);
      const results = await new AxeBuilder({ page }).analyze();

      console.log(
        [
          `[${viewport.name}] ${OWNER_ROUTE} -> ${pathname}`,
          `  viewport=${overflow.innerWidth}px clientWidth=${overflow.clientWidth}px ` +
            `documentElement.scrollWidth=${overflow.documentScrollWidth}px body.scrollWidth=${overflow.bodyScrollWidth}px`,
          `  axe violations: ${results.violations.length}`,
          ...formatViolations(results),
        ].join("\n"),
      );

      expect(pathname, `${OWNER_ROUTE} @${viewport.name}: bounced away`).toBe(OWNER_ROUTE);
      expect(
        overflow.documentScrollWidth,
        `${OWNER_ROUTE} @${viewport.name}: horizontal scroll (${overflow.documentScrollWidth}px > ${viewport.width + 2}px)`,
      ).toBeLessThanOrEqual(viewport.width + 2);
      expect(results.violations.map((v) => v.id), `${OWNER_ROUTE} @${viewport.name}: axe violations`).toEqual(
        [],
      );
    } finally {
      await context.close();
    }
  });
}
