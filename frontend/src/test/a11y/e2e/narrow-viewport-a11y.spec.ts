import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { existsSync } from "node:fs";

/**
 * Narrow-viewport verification (360x640 and 320x568) for the remaining
 * cockpit pages: no horizontal document scroll and no axe violations.
 *
 * Verification-only: measures, logs selectors/measurements and asserts.
 * It intentionally changes no production code.
 *
 * Sessions mirror extra-pages-a11y.spec.ts:
 *  - cashier routes use the project storageState (test-results-auth/a11y.json)
 *  - /approvals uses the accountant state (test-results-auth/financial.json)
 */

const CASHIER_ROUTES = ["/reception-board", "/customers", "/invoices"];
const FINANCE_AUTH_STATE = "test-results-auth/financial.json";

const VIEWPORTS = [
  { name: "360x640", width: 360, height: 640 },
  { name: "320x568", width: 320, height: 568 },
] as const;

interface OverflowOffender {
  selector: string;
  position: string;
  left: number;
  right: number;
  width: number;
}

interface OverflowReport {
  innerWidth: number;
  clientWidth: number;
  documentScrollWidth: number;
  bodyScrollWidth: number;
  offenders: OverflowOffender[];
}

interface AxeViolationSummary {
  id: string;
  impact: string;
  help: string;
  nodes: Array<{ target: string; summary: string }>;
}

/** Wait for the page to finish loading data, fonts and one layout frame. */
async function settle(page: Page): Promise<void> {
  await page.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => undefined);
  await page.evaluate(() => document.fonts.ready).catch(() => undefined);
  await page
    .evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())))
    .catch(() => undefined);
}

/** Measure document overflow and, when overflowing, the widest offenders. */
async function measureOverflow(page: Page): Promise<OverflowReport> {
  return page.evaluate(() => {
    const doc = document.documentElement;
    const vw = window.innerWidth;
    const documentScrollWidth = doc.scrollWidth;
    const bodyScrollWidth = document.body?.scrollWidth ?? 0;
    const widest = Math.max(documentScrollWidth, bodyScrollWidth);

    const selectorFor = (el: HTMLElement): string => {
      const parts: string[] = [];
      let node: HTMLElement | null = el;
      for (let depth = 0; node && node !== document.body && depth < 4; depth += 1) {
        let part = node.tagName.toLowerCase();
        if (node.id) {
          part += `#${node.id}`;
        } else if (typeof node.className === "string" && node.className.trim()) {
          part += `.${node.className.trim().split(/\s+/).slice(0, 2).join(".")}`;
        }
        parts.unshift(part);
        node = node.parentElement;
      }
      return parts.join(" > ");
    };

    const offenders: OverflowOffender[] = [];
    if (widest > vw + 2) {
      for (const el of Array.from(document.querySelectorAll<HTMLElement>("body *"))) {
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;
        const style = getComputedStyle(el);
        if (style.display === "none" || style.visibility === "hidden") continue;
        const overshoot = Math.max(rect.right - vw, -rect.left);
        if (overshoot > 2) {
          offenders.push({
            selector: selectorFor(el),
            position: style.position,
            left: Math.round(rect.left),
            right: Math.round(rect.right),
            width: Math.round(rect.width),
          });
        }
      }
      offenders.sort(
        (a, b) =>
          Math.max(b.right - vw, -b.left) - Math.max(a.right - vw, -a.left),
      );
    }

    return {
      innerWidth: vw,
      clientWidth: doc.clientWidth,
      documentScrollWidth,
      bodyScrollWidth,
      offenders: offenders.slice(0, 12),
    };
  });
}

async function axeViolations(page: Page): Promise<AxeViolationSummary[]> {
  const results = await new AxeBuilder({ page }).analyze();
  return results.violations.map((violation) => ({
    id: violation.id,
    impact: violation.impact ?? "unknown",
    help: violation.help,
    nodes: violation.nodes.map((node) => ({
      target: node.target.join(" "),
      summary: (node.failureSummary ?? "").replace(/\s+/g, " ").slice(0, 300),
    })),
  }));
}

function formatReport(
  label: string,
  pathname: string,
  overflow: OverflowReport,
  violations: AxeViolationSummary[],
): string[] {
  const lines = [
    `[${label}] ${pathname}`,
    `  viewport=${overflow.innerWidth}px clientWidth=${overflow.clientWidth}px ` +
      `documentElement.scrollWidth=${overflow.documentScrollWidth}px body.scrollWidth=${overflow.bodyScrollWidth}px`,
  ];
  for (const offender of overflow.offenders) {
    lines.push(
      `  overflow: ${offender.selector} [position=${offender.position}] ` +
        `left=${offender.left} right=${offender.right} width=${offender.width}`,
    );
  }
  for (const violation of violations) {
    lines.push(`  axe [${violation.impact}] ${violation.id}: ${violation.help}`);
    for (const node of violation.nodes) {
      lines.push(`    node ${node.target} :: ${node.summary}`);
    }
  }
  return lines;
}

for (const viewport of VIEWPORTS) {
  test.describe(`narrow viewport ${viewport.name}`, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });

    test(`cashier pages - no horizontal scroll and no axe violations (${viewport.name})`, async ({
      page,
    }) => {
      test.setTimeout(600000);
      const lines: string[] = [];

      for (const route of CASHIER_ROUTES) {
        await page.goto(route);
        await settle(page);
        const pathname = new URL(page.url()).pathname;
        const overflow = await measureOverflow(page);
        const violations = await axeViolations(page);
        lines.push(...formatReport(viewport.name, `${route} -> ${pathname}`, overflow, violations));

        expect.soft(pathname, `${route} @${viewport.name}: bounced to /login`).toBe(route);
        expect
          .soft(
            overflow.documentScrollWidth,
            `${route} @${viewport.name}: horizontal scroll ` +
              `(${overflow.documentScrollWidth}px > ${viewport.width + 2}px)`,
          )
          .toBeLessThanOrEqual(viewport.width + 2);
        expect
          .soft(violations.map((v) => v.id), `${route} @${viewport.name}: axe violations`)
          .toEqual([]);
      }

      console.log(lines.join("\n"));
    });

    test(`approvals page (accountant session) - no horizontal scroll and no axe violations (${viewport.name})`, async ({
      browser,
      baseURL,
    }) => {
      test.setTimeout(600000);
      test.skip(
        !existsSync(FINANCE_AUTH_STATE),
        "No finance auth state - seed e2e_accountant (backend/scripts/seed_e2e_users.py) " +
          "or set E2E_FINANCE_USERNAME/E2E_FINANCE_PASSWORD.",
      );

      const context = await browser.newContext({
        baseURL,
        storageState: FINANCE_AUTH_STATE,
        viewport: { width: viewport.width, height: viewport.height },
      });
      const page = await context.newPage();
      try {
        await page.goto("/approvals");
        await settle(page);
        const pathname = new URL(page.url()).pathname;
        const overflow = await measureOverflow(page);
        const violations = await axeViolations(page);
        const lines = formatReport(viewport.name, `/approvals -> ${pathname}`, overflow, violations);
        console.log(lines.join("\n"));

        expect.soft(pathname, `/approvals @${viewport.name}: bounced to /login`).toBe("/approvals");
        expect
          .soft(
            overflow.documentScrollWidth,
            `/approvals @${viewport.name}: horizontal scroll ` +
              `(${overflow.documentScrollWidth}px > ${viewport.width + 2}px)`,
          )
          .toBeLessThanOrEqual(viewport.width + 2);
        expect
          .soft(violations.map((v) => v.id), `/approvals @${viewport.name}: axe violations`)
          .toEqual([]);
      } finally {
        await context.close();
      }
    });
  });
}
