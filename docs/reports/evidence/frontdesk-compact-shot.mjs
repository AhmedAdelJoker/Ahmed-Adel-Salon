import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const require = createRequire(new URL("../../../frontend/package.json", import.meta.url));
const { chromium } = require("playwright");

const root = resolve(import.meta.dirname, "../../..");
const base = "http://localhost:5173";
const envText = readFileSync(resolve(root, "backend/.env"), "utf8");
const env = Object.fromEntries(envText.split(/\r?\n/).map((l) => l.match(/^([^#=]+)=(.*)$/)).filter(Boolean).map((m) => [m[1].trim(), m[2].trim().replace(/^['"]|['"]$/g, "")]));
const USER = env.FIRST_SUPERUSER || "admin";
const PASS = env.FIRST_SUPERUSER_PASSWORD || "TestAdmin123";

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: "ar-EG" });
await context.addInitScript(() => localStorage.setItem("density", "compact"));
const page = await context.newPage();
await page.goto(base + "/login", { waitUntil: "domcontentloaded", timeout: 60000 });
await page.waitForTimeout(1500);
await page.evaluate(() => document.querySelector("vite-plugin-checker-error-overlay")?.remove());
await page.locator('input[autocomplete="username"]').fill(USER);
await page.locator('input[autocomplete="current-password"]').fill(PASS);
await page.locator('button[type="submit"]').click();
await page.waitForFunction(() => !location.pathname.includes("login"), null, { timeout: 30000 });
await page.goto(base + "/customers", { waitUntil: "domcontentloaded", timeout: 60000 });
await page.waitForTimeout(4000);
const vars = await page.evaluate(() => {
  const cs = getComputedStyle(document.documentElement);
  return {
    densityAttr: document.documentElement.dataset.density,
    controlH: cs.getPropertyValue("--density-control-h").trim(),
    cellY: cs.getPropertyValue("--density-cell-y").trim(),
    sectionGap: cs.getPropertyValue("--density-section-gap").trim(),
  };
});
console.log("DENSITY VARS:", JSON.stringify(vars));
await page.screenshot({
  path: resolve(root, "docs/reports/screenshots/frontdesk-final-customers-compact-desktop.png"),
  fullPage: false,
});
await browser.close();
console.log("compact shot done");
