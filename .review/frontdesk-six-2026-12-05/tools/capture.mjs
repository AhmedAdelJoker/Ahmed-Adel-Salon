import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const require = createRequire(new URL("../../../frontend/package.json", import.meta.url));
const { chromium } = require("playwright");

const root = resolve(import.meta.dirname, "../../..");
const out = resolve(root, ".review/frontdesk-six-2026-12-05");
const base = process.env.AUDIT_BASE_URL || "http://localhost:5173";
mkdirSync(out, { recursive: true });

const envText = readFileSync(resolve(root, "backend/.env"), "utf8");
const env = Object.fromEntries(envText.split(/\r?\n/).map((l) => l.match(/^([^#=]+)=(.*)$/)).filter(Boolean).map((m) => [m[1].trim(), m[2].trim().replace(/^['"]|['"]$/g, "")]));
const ADMIN_USER = process.env.SALON_ADMIN_USERNAME || env.FIRST_SUPERUSER || "admin";
const ADMIN_PASS = process.env.SALON_ADMIN_PASSWORD || env.FIRST_SUPERUSER_PASSWORD || "TestAdmin123";

const ROUTES = ["/pos", "/reception-board", "/appointments", "/appointments?view=timeline", "/schedule", "/customers", "/invoices"];
const NAME = { "/pos": "pos", "/reception-board": "reception-board", "/appointments": "appointments", "/appointments?view=timeline": "appointments-timeline", "/schedule": "schedule-redirect", "/customers": "customers", "/invoices": "invoices" };

const results = [];
const browser = await chromium.launch({ headless: true });

async function runViewport(label, viewport, isMobile) {
  const context = await browser.newContext({ viewport, locale: "ar-EG", isMobile, hasTouch: isMobile, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  const failed = [];
  const apiSlow = [];
  page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text().slice(0, 400)); });
  page.on("pageerror", (e) => pageErrors.push(String(e).slice(0, 400)));
  page.on("requestfailed", (r) => failed.push({ url: r.url().slice(0, 200), err: r.failure()?.errorText }));
  page.on("response", (r) => {
    const u = r.url();
    if (u.includes("/api/") && r.status() >= 400) failed.push({ url: u.slice(0, 200), status: r.status() });
  });

  // login once per context
  await page.goto(base + "/login", { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForTimeout(2000);
  const overlayText = await page.evaluate(() => {
    const el = document.querySelector("vite-plugin-checker-error-overlay");
    return el ? (el.shadowRoot?.textContent || el.textContent || "").slice(0, 3000) : "";
  }).catch(() => "");
  if (overlayText) results.push({ route: "(vite-overlay)", viewport: label, overlayText });
  await page.evaluate(() => document.querySelector("vite-plugin-checker-error-overlay")?.remove()).catch(() => {});
  const user = page.locator('input[autocomplete="username"]');
  await user.waitFor({ timeout: 30000 });
  await user.fill(ADMIN_USER);
  await page.locator('input[autocomplete="current-password"]').fill(ADMIN_PASS);
  await page.locator('button[type="submit"]').click();
  await page.waitForFunction(() => !location.pathname.includes("login"), null, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(1500);

  for (const route of ROUTES) {
    const entry = { route, viewport: label, consoleErrors: [...consoleErrors], pageErrors: [...pageErrors], failed: [...failed] };
    consoleErrors.length = 0; pageErrors.length = 0; failed.length = 0; apiSlow.length = 0;
    const t0 = Date.now();
    const apiCalls = [];
    const onResp = (r) => { const u = r.url(); if (u.includes("/api/")) apiCalls.push({ path: u.replace(base, "").slice(0, 160), status: r.status() }); };
    page.on("response", onResp);
    try {
      await page.goto(base + route, { waitUntil: "domcontentloaded", timeout: 60000 });
      await page.waitForTimeout(4500);
      entry.loadMs = Date.now() - t0;
      entry.finalUrl = page.url().replace(base, "");
      entry.title = await page.title();
      entry.h1 = await page.locator("h1").allInnerTexts().catch(() => []);
      entry.h2 = (await page.locator("h2").allInnerTexts().catch(() => [])).slice(0, 8);
      entry.overflowX = await page.evaluate(() => ({ scrollW: document.documentElement.scrollWidth, clientW: document.documentElement.clientWidth, bodyScrollW: document.body.scrollWidth }));
      entry.buttons = await page.locator("button").count();
      entry.inputs = await page.locator("input,select,textarea").count();
      entry.links = await page.locator("a").count();
      entry.tables = await page.locator("table").count();
      entry.images = await page.locator("img").count();
      entry.bodyTextStart = (await page.locator("body").innerText().catch(() => "")).slice(0, 1200);
      entry.bodyTextLen = (await page.locator("body").innerText().catch(() => "")).length;
      const name = NAME[route];
      await page.screenshot({ path: resolve(out, `${name}-${label}.png`), fullPage: false });
      await page.screenshot({ path: resolve(out, `${name}-${label}-full.png`), fullPage: true }).catch(() => {});
    } catch (e) {
      entry.error = String(e).slice(0, 500);
    }
    page.off("response", onResp);
    entry.apiCalls = apiCalls;
    results.push(entry);
  }
  await context.close();
}

await runViewport("desktop", { width: 1440, height: 1000 }, false);
await runViewport("mobile", { width: 390, height: 844 }, true);

writeFileSync(resolve(out, "capture.json"), JSON.stringify(results, null, 2));
await browser.close();
console.log("done", results.length, "entries");
for (const r of results) console.log(r.route, r.viewport, "finalUrl=" + r.finalUrl, "h1=" + JSON.stringify(r.h1), "overflow=" + JSON.stringify(r.overflowX), "apiCalls=" + (r.apiCalls?.length ?? 0), "err=" + (r.error || ""));
