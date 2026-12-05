import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const require = createRequire(new URL("../../../frontend/package.json", import.meta.url));
const { chromium } = require("playwright");
const { AxeBuilder } = require("@axe-core/playwright");

const root = resolve(import.meta.dirname, "../../..");
const out = resolve(root, ".review/cashbox-audit");
const base = process.env.AUDIT_BASE_URL || "http://localhost:5173";
mkdirSync(out, { recursive: true });

const envText = readFileSync(resolve(root, "backend/.env"), "utf8");
const env = Object.fromEntries(
  envText
    .split(/\r?\n/)
    .map((line) => line.match(/^([^#=]+)=(.*)$/))
    .filter(Boolean)
    .map((match) => [match[1].trim(), match[2].trim().replace(/^['"]|['"]$/g, "")]),
);
const username = process.env.SALON_ADMIN_USERNAME || env.FIRST_SUPERUSER || "admin";
const password = process.env.SALON_ADMIN_PASSWORD || env.FIRST_SUPERUSER_PASSWORD;
if (!password) throw new Error("No local admin password is configured.");

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
  locale: "ar-EG",
  deviceScaleFactor: 1,
});
const page = await context.newPage();
const consoleErrors = [];
const pageErrors = [];
const failedRequests = [];
const apiResponses = [];
const ledgerRequests = [];

page.on("console", (message) => {
  if (message.type() === "error") consoleErrors.push(message.text());
});
page.on("pageerror", (error) => pageErrors.push(error.message));
page.on("requestfailed", (request) => {
  failedRequests.push({ url: request.url(), method: request.method(), error: request.failure()?.errorText });
});
page.on("response", (response) => {
  if (response.url().includes("/api/v1/") && response.status() >= 400) {
    apiResponses.push({ url: response.url(), status: response.status(), method: response.request().method() });
  }
});
page.on("request", (request) => {
  if (!request.url().includes("/api/v1/cashbox/transactions") || request.method() !== "GET") return;
  const url = new URL(request.url());
  ledgerRequests.push(Object.fromEntries(url.searchParams.entries()));
});

async function dismissCheckerOverlay() {
  await page.evaluate(() => document.querySelector("vite-plugin-checker-error-overlay")?.remove());
}

async function measure() {
  return page.evaluate(() => {
    const visible = (element) => {
      if (element.classList?.contains("sr-only")) return false;
      const style = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return style.display !== "none" && style.visibility !== "hidden" && rect.width > 0 && rect.height > 0;
    };
    const ids = new Map();
    document.querySelectorAll("[id]").forEach((element) => {
      ids.set(element.id, (ids.get(element.id) || 0) + 1);
    });
    const clipped = [...document.querySelectorAll("#main-content *")]
      .filter(visible)
      .filter((element) => element.scrollWidth > element.clientWidth + 2 && element.clientWidth > 0)
      .map((element) => ({
        tag: element.tagName.toLowerCase(),
        className: String(element.className).slice(0, 140),
        text: element.textContent?.trim().replace(/\s+/g, " ").slice(0, 90),
        clientWidth: element.clientWidth,
        scrollWidth: element.scrollWidth,
        overflowX: getComputedStyle(element).overflowX,
      }))
      .slice(0, 40);
    const offscreen = [...document.querySelectorAll("#main-content *")]
      .filter(visible)
      .map((element) => ({ element, rect: element.getBoundingClientRect() }))
      .filter(({ rect }) => rect.right > window.innerWidth + 2 || rect.left < -2)
      .map(({ element, rect }) => ({
        tag: element.tagName.toLowerCase(),
        className: String(element.className).slice(0, 120),
        text: element.textContent?.trim().replace(/\s+/g, " ").slice(0, 70),
        left: Math.round(rect.left),
        right: Math.round(rect.right),
      }))
      .slice(0, 30);
    const headings = [...document.querySelectorAll("#main-content h1, #main-content h2")]
      .filter(visible)
      .map((element) => ({
        level: element.tagName.toLowerCase(),
        text: element.textContent?.trim().replace(/\s+/g, " ").slice(0, 100),
        top: Math.round(element.getBoundingClientRect().top + (document.querySelector("#main-content")?.scrollTop || 0)),
        height: Math.round(element.getBoundingClientRect().height),
        fontSize: getComputedStyle(element).fontSize,
      }));
    return {
      url: location.href,
      title: document.title,
      viewport: { width: window.innerWidth, height: window.innerHeight },
      document: {
        clientWidth: document.documentElement.clientWidth,
        scrollWidth: document.documentElement.scrollWidth,
        scrollHeight: document.documentElement.scrollHeight,
        horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      },
      main: (() => {
        const main = document.querySelector("#main-content");
        return main ? {
          clientWidth: main.clientWidth,
          scrollWidth: main.scrollWidth,
          clientHeight: main.clientHeight,
          scrollHeight: main.scrollHeight,
          scrollTop: main.scrollTop,
          horizontalOverflow: main.scrollWidth > main.clientWidth + 1,
        } : null;
      })(),
      theme: document.documentElement.dataset.theme || null,
      language: document.documentElement.lang,
      direction: document.documentElement.dir,
      counts: {
        headings: headings.length,
        buttons: [...document.querySelectorAll("#main-content button")].filter(visible).length,
        selects: [...document.querySelectorAll("#main-content select")].filter(visible).length,
        inputs: [...document.querySelectorAll("#main-content input, #main-content textarea")].filter(visible).length,
        tabs: [...document.querySelectorAll('#main-content [role="tab"]')].filter(visible).length,
        tables: document.querySelectorAll("#main-content table").length,
        periodFilters: document.querySelectorAll("#main-content #cashbox-global-period").length,
        directionFilters: document.querySelectorAll("#main-content #cashbox-direction").length,
        decimalCurrency: (document.querySelector("#main-content")?.innerText.match(/[\d,]+\.\d+\s(?:ج\.م|ر\.س|د\.إ|\$|€|£)/g) || []).slice(0, 20),
      },
      duplicateIds: [...ids.entries()].filter(([, count]) => count > 1).map(([id, count]) => ({ id, count })),
      clippedText: clipped,
      offscreen,
      headings,
    };
  });
}

async function scanA11y(include = "#main-content") {
  const result = await new AxeBuilder({ page }).include(include).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  return {
    include,
    violationCount: result.violations.length,
    violations: result.violations.map((violation) => ({
      id: violation.id,
      impact: violation.impact,
      help: violation.help,
      nodeCount: violation.nodes.length,
      samples: violation.nodes.slice(0, 4).map((node) => ({
        target: node.target,
        summary: node.failureSummary,
      })),
    })),
  };
}

const report = { screenshots: [], measurements: {}, a11y: [], interactions: {} };

try {
  await page.goto(`${base}/login`, { waitUntil: "networkidle", timeout: 60000 });
  await dismissCheckerOverlay();
  await page.locator('input[autocomplete="username"]').fill(username);
  await page.locator('input[autocomplete="current-password"]').fill(password);
  await page.locator('button[type="submit"]').click();
  await page.waitForFunction(() => !location.href.includes("/login"), null, { timeout: 45000 });
  await page.waitForSelector("#main-content", { timeout: 45000 });
  await page.evaluate(() => localStorage.setItem("language", "ar"));
  await page.reload({ waitUntil: "networkidle" });
  await dismissCheckerOverlay();
  await page.goto(`${base}/owner/cashbox`, { waitUntil: "networkidle", timeout: 60000 });
  await dismissCheckerOverlay();
  await page.locator("h1").first().waitFor({ timeout: 60000 });
  await page.waitForSelector("#main-content", { timeout: 60000 });
  await page.waitForTimeout(1500);
  if (page.url().includes("/login")) throw new Error("Authentication did not reach the cashbox route.");
  await page.evaluate(() => window.scrollTo(0, 0));
  report.interactions.heroDetails = await page.locator(".cb-command-hero").evaluate((element) => ({
    cashBreakdowns: [...element.querySelectorAll("dt")].filter((node) => node.textContent?.trim() === "نقدي").length,
    digitalBreakdowns: [...element.querySelectorAll("dt")].filter((node) => node.textContent?.trim() === "رقمي").length,
  }));

  report.screenshots.push("desktop-top.png");
  await page.screenshot({ path: resolve(out, "desktop-top.png") });
  report.screenshots.push("desktop-full.png");
  await page.screenshot({ path: resolve(out, "desktop-full.png"), fullPage: true });
  report.measurements.desktop = await measure();
  report.a11y.push(await scanA11y());

  await page.getByRole("button", { name: "التبديل إلى الوضع الداكن", exact: true }).click();
  await page.waitForTimeout(500);
  report.measurements.dark = await measure();
  report.a11y.push(await scanA11y());
  report.screenshots.push("dark-overview.png");
  await page.screenshot({ path: resolve(out, "dark-overview.png") });
  await page.getByRole("button", { name: "التبديل إلى الوضع الفاتح", exact: true }).click();
  await page.waitForTimeout(300);

  const deposit = page.getByRole("button", { name: /إيداع|ايداع/ }).first();
  if (await deposit.isVisible().catch(() => false)) {
    await deposit.click();
    const dialog = page.getByRole("dialog").first();
    await dialog.waitFor({ timeout: 10000 });
    await page.waitForTimeout(300);
    report.screenshots.push("deposit-dialog.png");
    await dialog.screenshot({ path: resolve(out, "deposit-dialog.png") });
    report.interactions.depositDialog = await dialog.evaluate((element) => ({
      activeElement: document.activeElement?.outerHTML.slice(0, 220),
      inputs: [...element.querySelectorAll("input, textarea")].map((input) => ({
        tag: input.tagName.toLowerCase(),
        type: input.type,
        label: input.getAttribute("aria-label") || element.querySelector(`label[for="${input.id}"]`)?.textContent?.trim() || null,
        placeholder: input.getAttribute("placeholder"),
      })),
    }));
    report.a11y.push(await scanA11y('[role="dialog"]'));
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden", timeout: 10000 });
  }

  await page.getByRole("tab", { name: "الحركات", exact: true }).click();
  await page.locator("#cashbox-ledger").waitFor({ timeout: 30000 });
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(600);
  report.screenshots.push("desktop-ledger.png");
  await page.screenshot({ path: resolve(out, "desktop-ledger.png"), fullPage: true });
  report.measurements.desktopLedger = await measure();
  report.a11y.push(await scanA11y());

  const ledgerMonthButtons = page.locator('[role="group"][aria-label="شهر الحركات"] button');
  const activeLedgerMonth = page.locator('[role="group"][aria-label="شهر الحركات"] button[aria-pressed="true"]');
  report.interactions.defaultLedger = {
    activeMonth: await activeLedgerMonth.textContent(),
    monthOptions: await ledgerMonthButtons.count(),
    request: ledgerRequests.at(-1) ?? null,
  };
  const alternativeMonth = page.locator('[role="group"][aria-label="شهر الحركات"] button:not([aria-pressed="true"])').first();
  if (await alternativeMonth.isVisible().catch(() => false)) {
    await alternativeMonth.click();
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(400);
    report.interactions.monthSwitch = {
      activeMonth: await activeLedgerMonth.textContent(),
      request: ledgerRequests.at(-1) ?? null,
      rows: await page.locator("table tbody tr").count(),
    };
  }

  const firstRow = page.locator("table tbody tr").first();
  if (await firstRow.isVisible().catch(() => false)) {
    await firstRow.getByRole("button").first().click();
    const dialog = page.getByRole("dialog").first();
    await dialog.waitFor({ timeout: 10000 });
    await page.waitForTimeout(300);
    report.screenshots.push("transaction-dialog.png");
    await dialog.screenshot({ path: resolve(out, "transaction-dialog.png") });
    report.a11y.push(await scanA11y('[role="dialog"]'));
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden", timeout: 10000 });
  }

  const period = page.locator("#cashbox-global-period");
  await period.click();
  await page.getByRole("option", { name: "شهر", exact: true }).click();
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(700);
  report.interactions.periodSelect = {
    value: await period.textContent(),
    customDatesVisible: await page.locator("#cashbox-start-date").isVisible().catch(() => false),
  };
  await period.click();
  await page.getByRole("option", { name: "الكل", exact: true }).click();
  await page.waitForLoadState("networkidle");

  await page.getByRole("tab", { name: "التقرير الشهري", exact: true }).click();
  await page.getByRole("heading", { name: /التقرير الشهري/, exact: false }).waitFor({ timeout: 30000 });
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(700);
  report.screenshots.push("desktop-monthly.png");
  await page.screenshot({ path: resolve(out, "desktop-monthly.png"), fullPage: true });
  report.measurements.desktopMonthly = await measure();
  report.a11y.push(await scanA11y());

  const dailyValues = page.getByText("عرض قيم الأيام", { exact: true });
  if (await dailyValues.isVisible().catch(() => false)) {
    await dailyValues.click();
    report.interactions.dailyValues = {
      rows: await page.locator("details tbody tr").count(),
      firstDate: await page.locator("details tbody tr th").first().textContent().catch(() => null),
    };
  }

  await page.getByRole("button", { name: /عرض حركات الشهر| monthly ledger/i }).first().click();
  await page.locator("#cashbox-ledger").waitFor({ timeout: 30000 });
  report.interactions.monthlyDrillIn = {
    activeTab: await page.getByRole("tab", { selected: true }).textContent(),
    period: await page.locator("#cashbox-global-period").textContent(),
    activeMonth: await page.locator('[role="group"][aria-label="شهر الحركات"] button[aria-pressed="true"]').textContent(),
    request: ledgerRequests.at(-1) ?? null,
  };

  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload({ waitUntil: "networkidle" });
  await dismissCheckerOverlay();
  await page.waitForTimeout(1000);
  await page.locator("#main-content").evaluate((element) => element.scrollTo({ top: 0 }));
  report.screenshots.push("mobile-top.png");
  await page.screenshot({ path: resolve(out, "mobile-top.png") });
  report.measurements.mobile = await measure();
  report.a11y.push(await scanA11y());
  await page.locator("#main-content").evaluate((element) => element.scrollTo({ top: element.scrollHeight }));
  await page.waitForTimeout(400);
  report.screenshots.push("mobile-overview-bottom.png");
  await page.screenshot({ path: resolve(out, "mobile-overview-bottom.png") });
  report.measurements.mobileBottom = await measure();

  await page.getByRole("tab", { name: "الحركات", exact: true }).click();
  await page.locator("#cashbox-ledger").waitFor({ timeout: 30000 });
  await page.locator("#main-content").evaluate((element) => element.scrollTo({ top: 0 }));
  await page.waitForTimeout(500);
  report.screenshots.push("mobile-ledger.png");
  await page.screenshot({ path: resolve(out, "mobile-ledger.png") });
  report.measurements.mobileLedger = await measure();
  await page.locator("#main-content").evaluate((element) => element.scrollTo({ top: element.scrollHeight }));
  await page.waitForTimeout(400);
  report.screenshots.push("mobile-ledger-bottom.png");
  await page.screenshot({ path: resolve(out, "mobile-ledger-bottom.png") });

  await page.setViewportSize({ width: 320, height: 740 });
  await page.waitForTimeout(400);
  report.measurements.mobile320 = await measure();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("tab", { name: "التقرير الشهري", exact: true }).click();
  await page.getByRole("heading", { name: /التقرير الشهري/ }).waitFor({ timeout: 30000 });
  await page.locator("#main-content").evaluate((element) => element.scrollTo({ top: 0 }));
  await page.waitForTimeout(500);
  report.screenshots.push("mobile-monthly-top.png");
  await page.screenshot({ path: resolve(out, "mobile-monthly-top.png") });
  report.measurements.mobileMonthly = await measure();
  report.a11y.push(await scanA11y());
  await page.locator("#main-content").evaluate((element) => element.scrollTo({ top: element.scrollHeight }));
  await page.waitForTimeout(400);
  report.screenshots.push("mobile-monthly-bottom.png");
  await page.screenshot({ path: resolve(out, "mobile-monthly-bottom.png") });

  await page.setViewportSize({ width: 320, height: 740 });
  await page.evaluate(() => localStorage.setItem("language", "en"));
  await page.reload({ waitUntil: "networkidle" });
  await dismissCheckerOverlay();
  await page.locator("#main-content").waitFor({ timeout: 30000 });
  await page.waitForTimeout(700);
  report.measurements.english = await measure();
  report.screenshots.push("english-overview.png");
  await page.screenshot({ path: resolve(out, "english-overview.png") });

  const cashboxFailedRequests = [...failedRequests];
  const cashboxApiResponses = [...apiResponses];
  failedRequests.length = 0;
  apiResponses.length = 0;
  report.measurements.representative = [];
  for (const route of ["/invoices", "/expenses", "/owner/payroll", "/owner/financial", "/owner/reports"]) {
    try {
      await page.goto(`${base}${route}`, { waitUntil: "networkidle", timeout: 60000 });
      await dismissCheckerOverlay();
      await page.locator("#main-content").waitFor({ timeout: 30000 });
      await page.waitForTimeout(900);
      const measurement = await measure();
      report.measurements.representative.push({
        route,
        url: measurement.url,
        decimalCurrency: measurement.counts.decimalCurrency,
        horizontalOverflow: measurement.document.horizontalOverflow,
      });
    } catch (error) {
      report.measurements.representative.push({
        route,
        url: page.url(),
        error: error.message,
      });
    }
  }

  report.consoleErrors = consoleErrors;
  report.pageErrors = pageErrors;
  report.failedRequests = [...cashboxFailedRequests, ...failedRequests];
  report.apiErrors = [...cashboxApiResponses, ...apiResponses];
  report.ledgerRequests = ledgerRequests;
  writeFileSync(resolve(out, "audit.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({
    authenticated: true,
    route: report.measurements.desktop.url,
    screenshots: report.screenshots,
    desktop: report.measurements.desktop,
    dark: report.measurements.dark,
    desktopLedger: report.measurements.desktopLedger,
    desktopMonthly: report.measurements.desktopMonthly,
    mobile: report.measurements.mobile,
    mobileBottom: report.measurements.mobileBottom,
    mobileLedger: report.measurements.mobileLedger,
    mobile320: report.measurements.mobile320,
    mobileMonthly: report.measurements.mobileMonthly,
    english: report.measurements.english,
    representative: report.measurements.representative,
    a11y: report.a11y.map((scan) => ({ violationCount: scan.violationCount, violations: scan.violations.map(({ id, impact, nodeCount }) => ({ id, impact, nodeCount })) })),
    interactions: report.interactions,
    consoleErrors,
    pageErrors,
    failedRequests: report.failedRequests,
    apiErrors: report.apiErrors,
    ledgerRequests,
  }, null, 2));
} catch (error) {
  await page.screenshot({ path: resolve(out, "error.png"), fullPage: true }).catch(() => {});
  writeFileSync(resolve(out, "audit-partial.json"), JSON.stringify({ ...report, message: error.message, url: page.url(), consoleErrors, pageErrors, failedRequests, apiResponses }, null, 2));
  writeFileSync(resolve(out, "error.json"), JSON.stringify({ message: error.message, url: page.url(), consoleErrors, pageErrors, failedRequests, apiResponses }, null, 2));
  console.error(JSON.stringify({ message: error.message, url: page.url(), consoleErrors, pageErrors, failedRequests, apiResponses }, null, 2));
  process.exitCode = 1;
} finally {
  await browser.close();
}
