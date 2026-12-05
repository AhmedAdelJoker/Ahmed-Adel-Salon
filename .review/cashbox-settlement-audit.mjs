import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const require = createRequire(new URL("../frontend/package.json", import.meta.url));
const { chromium } = require("playwright");
const { AxeBuilder } = require("@axe-core/playwright");
const root = resolve(import.meta.dirname, "..");
const out = resolve(root, ".review/cashbox-settlement-audit");
mkdirSync(out, { recursive: true });
const env = Object.fromEntries(
  readFileSync(resolve(root, "backend/.env"), "utf8")
    .split(/\r?\n/)
    .map((line) => line.match(/^([^#=]+)=(.*)$/))
    .filter(Boolean)
    .map((match) => [match[1].trim(), match[2].trim().replace(/^['"]|['"]$/g, "")]),
);
const username = process.env.SALON_ADMIN_USERNAME || env.FIRST_SUPERUSER || "admin";
const password = process.env.SALON_ADMIN_PASSWORD || env.FIRST_SUPERUSER_PASSWORD;
if (!password) throw new Error("No local admin password is configured.");
const base = process.env.SALON_FRONTEND_URL || "http://127.0.0.1:5175";
const api = process.env.SALON_API_URL || "http://127.0.0.1:8001";
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
  locale: "ar-EG",
  acceptDownloads: true,
});
const page = await context.newPage();
const errors = [];
const consoleErrors = [];
const badResponses = [];
page.on("pageerror", (error) => errors.push(error.message));
page.on("console", (message) => {
  if (message.type() === "error") consoleErrors.push(message.text());
});
page.on("response", (response) => {
  if (response.url().includes("/api/") && response.status() >= 400) {
    badResponses.push(`${response.status()} ${new URL(response.url()).pathname}`);
  }
});

async function scan(label) {
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  return {
    label,
    violations: result.violations.map((violation) => ({
      id: violation.id,
      impact: violation.impact,
      nodes: violation.nodes.map((node) => ({
        target: node.target,
        summary: node.failureSummary,
      })),
    })),
  };
}

async function layout(label) {
  return page.evaluate((name) => {
    const ids = [...document.querySelectorAll("[id]")].map((node) => node.id);
    const duplicateIds = ids.filter((id, index) => ids.indexOf(id) !== index);
    const text = document.querySelector("#main-content")?.innerText || "";
    return {
      label: name,
      title: document.title,
      width: innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      duplicateIds: [...new Set(duplicateIds)],
      decimalCurrency: text.match(/\d+\.\d+\s*(?:ج\.م|EGP|USD)/g) || [],
      text: text.slice(0, 7000),
    };
  }, label);
}

try {
  await page.goto(`${base}/login`, { waitUntil: "networkidle", timeout: 60000 });
  await page.locator('input[autocomplete="username"]').fill(username);
  await page.locator('input[autocomplete="current-password"]').fill(password);
  await page.locator('button[type="submit"]').click();
  await page.waitForFunction(() => !location.href.includes("/login"), null, { timeout: 45000 });
  await page.evaluate(() => {
    localStorage.setItem("language", "ar");
    localStorage.setItem("theme", "light");
  });

  const token = await page.evaluate(() => localStorage.getItem("token"));
  let populatedDate = "";
  for (let offset = 0; offset < 75; offset += 1) {
    const day = new Date();
    day.setUTCDate(day.getUTCDate() - offset);
    const key = day.toISOString().slice(0, 10);
    const response = await page.request.get(`${api}/api/v1/pos-shifts/cash-settlement`, {
      headers: { Authorization: `Bearer ${token}` },
      params: { date_str: key },
    });
    const payload = await response.json().catch(() => null);
    if (response.ok() && Array.isArray(payload?.shifts) && payload.shifts.length > 0) {
      populatedDate = key;
      break;
    }
  }

  await page.goto(`${base}/owner/cashbox-settlement`, { waitUntil: "networkidle", timeout: 60000 });
  await page.waitForTimeout(700);
  await page.screenshot({ path: resolve(out, "redesign-empty-desktop.png"), fullPage: true });
  const emptyDesktop = await layout("empty-desktop-ar");
  const emptyAxe = await scan("empty-desktop-ar");

  if (populatedDate) {
    await page.goto(`${base}/owner/cashbox-settlement?date=${populatedDate}`, {
      waitUntil: "networkidle",
      timeout: 60000,
    });
    await page.waitForTimeout(700);
    await page.screenshot({ path: resolve(out, "redesign-populated-desktop.png"), fullPage: true });
    const desktop = await layout("populated-desktop-ar");
    const desktopAxe = await scan("populated-desktop-ar");

    await page.locator("#settlement-search").fill("no-such-shift-xyz");
    await page.waitForTimeout(150);
    const noMatch = await page.getByText("لا توجد ورديات مطابقة", { exact: true }).isVisible();
    await page.getByRole("button", { name: "مسح التصفية", exact: true }).first().click();
    await page.locator("#settlement-status").selectOption("unsettled");
    const filterWorked = await page.locator("#settlement-status").inputValue() === "unsettled";
    await page.locator("#settlement-status").selectOption("all");
    await page.locator("#settlement-sort").selectOption("shortage");
    const sortWorked = await page.locator("#settlement-sort").inputValue() === "shortage";
    await page.locator("#settlement-sort").selectOption("latest");

    const downloadPromise = page.waitForEvent("download", { timeout: 5000 }).catch(() => null);
    await page.getByRole("button", { name: "تصدير CSV", exact: true }).click();
    const download = await downloadPromise;
    let exportWorked = false;
    if (download) {
      const exportPath = resolve(out, "cash-settlement-export.csv");
      await download.saveAs(exportPath);
      exportWorked =
        (await download.failure()) === null &&
        readFileSync(exportPath, "utf8").includes(populatedDate);
    }
    const exportFeedback = (await page.locator("body").innerText())
      .split(/\r?\n/)
      .filter((line) => line.includes("تصدير"))
      .slice(0, 5);

    let dialogChecked = null;
    let settleButton = page.getByRole("button", { name: "تسوية", exact: true }).first();
    if (!(await settleButton.isEnabled().catch(() => false))) {
      await page.route("**/pos-shifts/cash-settlement?**", async (route) => {
        const upstream = await route.fetch();
        const body = await upstream.json();
        body.shifts = body.shifts.map((shift, index) =>
          index === 0 ? { ...shift, actual_closing_cash: null, variance: null } : shift,
        );
        await route.fulfill({ response: upstream, json: body });
      });
      await page.reload({ waitUntil: "networkidle" });
      await page.waitForTimeout(300);
      settleButton = page.getByRole("button", { name: "تسوية", exact: true }).first();
    }
    if (await settleButton.isEnabled().catch(() => false)) {
      await settleButton.click();
      await page.getByRole("dialog").waitFor();
      await page.getByRole("button", { name: "تأكيد", exact: true }).click();
      const validationVisible = await page.getByText("أدخل مبلغًا صحيحًا أكبر من أو يساوي صفرًا", { exact: true }).isVisible();
      await page.locator('input[type="number"]').fill("10.25");
      const previewVisible = await page.getByText("الفارق بعد العد", { exact: true }).isVisible();
      const dialogAxe = await scan("settlement-dialog-ar");
      await page.screenshot({ path: resolve(out, "redesign-settlement-dialog.png"), fullPage: false });
      await page.getByRole("button", { name: "إلغاء", exact: true }).click();
      dialogChecked = validationVisible && previewVisible;
      desktopAxe.violations.push(...dialogAxe.violations);
      await page.unroute("**/pos-shifts/cash-settlement?**");
      await page.reload({ waitUntil: "networkidle" });
    }

    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload({ waitUntil: "networkidle" });
    await page.waitForTimeout(500);
    await page.locator("#settlement-search").scrollIntoViewIfNeeded();
    await page.screenshot({ path: resolve(out, "redesign-mobile-workspace.png"), fullPage: false });
    await page.screenshot({ path: resolve(out, "redesign-populated-mobile.png"), fullPage: true });
    const mobile = await layout("populated-mobile-ar");
    const mobileAxe = await scan("populated-mobile-ar");
    const detailButtons = page.getByRole("button", { name: "عرض التفاصيل", exact: true });
    if (await detailButtons.count()) {
      await detailButtons.first().click();
      const mobileDetailsVisible = await page.getByRole("region", { name: /تفاصيل الوردية والحركات/ }).isVisible();
      Object.assign(mobile, { mobileDetailsVisible });
      await page.getByRole("region", { name: /تفاصيل الوردية والحركات/ }).scrollIntoViewIfNeeded();
      await page.screenshot({ path: resolve(out, "redesign-mobile-details.png"), fullPage: false });
    }

    await page.setViewportSize({ width: 320, height: 740 });
    await page.reload({ waitUntil: "networkidle" });
    await page.waitForTimeout(400);
    await page.locator("#settlement-search").scrollIntoViewIfNeeded();
    await page.screenshot({ path: resolve(out, "redesign-320-workspace.png"), fullPage: false });
    await page.screenshot({ path: resolve(out, "redesign-populated-320.png"), fullPage: true });
    const narrow = await layout("populated-320-ar");
    const narrowAxe = await scan("populated-320-ar");

    await page.evaluate(() => {
      localStorage.setItem("language", "en");
      localStorage.setItem("theme", "dark");
    });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.reload({ waitUntil: "networkidle" });
    await page.waitForTimeout(500);
    await page.screenshot({ path: resolve(out, "redesign-english-dark.png"), fullPage: true });
    const englishDark = await layout("english-dark-desktop");
    const englishAxe = await scan("english-dark-desktop");

    const result = {
      populatedDate,
      interactions: { noMatch, filterWorked, sortWorked, exportWorked, dialogChecked },
      exportFeedback,
      layouts: [emptyDesktop, desktop, mobile, narrow, englishDark],
      accessibility: [emptyAxe, desktopAxe, mobileAxe, narrowAxe, englishAxe],
      errors,
      consoleErrors,
      badResponses,
    };
    writeFileSync(resolve(out, "verification.json"), JSON.stringify(result, null, 2));
    console.log(JSON.stringify({
      populatedDate,
      interactions: result.interactions,
      exportFeedback,
      layouts: result.layouts.map(({ label, width, scrollWidth, duplicateIds, decimalCurrency }) => ({ label, width, scrollWidth, duplicateIds, decimalCurrency })),
      accessibility: result.accessibility.map(({ label, violations }) => ({ label, violations })),
      errors,
      consoleErrors,
      badResponses,
    }, null, 2));
  } else {
    const result = {
      populatedDate,
      layouts: [emptyDesktop],
      accessibility: [emptyAxe],
      errors,
      consoleErrors,
      badResponses,
    };
    writeFileSync(resolve(out, "verification.json"), JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result, null, 2));
  }
} finally {
  await browser.close();
}
