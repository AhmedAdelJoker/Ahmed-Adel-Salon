import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const require = createRequire(new URL("../../../frontend/package.json", import.meta.url));
const { chromium } = require("playwright");
const root = resolve(import.meta.dirname, "../../..");
const envText = readFileSync(resolve(root, "backend/.env"), "utf8");
const env = Object.fromEntries(envText.split(/\r?\n/).map((l) => l.match(/^([^#=]+)=(.*)$/)).filter(Boolean).map((m) => [m[1].trim(), m[2].trim().replace(/^['"]|['"]$/g, "")]));
const user = env.FIRST_SUPERUSER || "admin";
const pass = env.FIRST_SUPERUSER_PASSWORD || "";
console.log("user:", user, "passlen:", pass.length);

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
page.on("response", async (r) => {
  const u = r.url();
  if (u.includes("/auth/")) {
    let body = "";
    try { body = (await r.text()).slice(0, 300); } catch {}
    console.log("RESP", r.status(), u.slice(-60), body.replace(/\s+/g, " ").slice(0, 220));
  }
});
page.on("console", (m) => { if (m.type() === "error") console.log("CONSOLE:", m.text().slice(0, 220)); });
await page.goto("http://localhost:5173/login", { waitUntil: "domcontentloaded", timeout: 60000 });
await page.waitForTimeout(2500);
await page.evaluate(() => document.querySelector("vite-plugin-checker-error-overlay")?.remove());
const u = page.locator('input[autocomplete="username"]');
await u.fill(user);
await page.locator('input[autocomplete="current-password"]').fill(pass);
const filled = await page.locator('input[autocomplete="current-password"]').inputValue();
console.log("filled pw len:", filled.length, "user val:", await u.inputValue());
await page.locator('button[type="submit"]').click().catch(async () => {
  console.log("click failed, pressing Enter in password field");
  await page.locator('input[autocomplete="current-password"]').press("Enter");
});
await page.waitForTimeout(5000);
console.log("final url:", page.url());
await browser.close();
