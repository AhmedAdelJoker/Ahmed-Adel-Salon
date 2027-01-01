import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const out = fileURLToPath(new URL('../../.review/expense-round2/', import.meta.url));
const base = 'http://127.0.0.1:5176';
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, serviceWorkers: 'block' });
await context.addInitScript(() => {
  localStorage.setItem('theme', 'light');
  localStorage.setItem('language', 'ar');
});
const page = await context.newPage();
const errors = [];
const expenseRequests = [];
page.on('pageerror', (error) => errors.push(error.message));
page.on('console', (message) => {
  if (message.type() === 'error' && !message.text().includes('WebSocket')) errors.push(message.text());
});
page.on('request', (request) => {
  const url = new URL(request.url());
  if (url.pathname.startsWith('/api/v1/expenses')) expenseRequests.push(`${url.pathname}${url.search}`);
});

async function controls(label) {
  return page.locator('main').evaluate((main, label) => {
    const nodes = [...main.querySelectorAll('button, input, select, textarea, [role="combobox"], [role="tab"]')];
    return {
      label,
      viewport: { width: innerWidth, height: innerHeight },
      horizontalOverflow: document.documentElement.scrollWidth > innerWidth,
      controls: nodes.map((node) => {
        const rect = node.getBoundingClientRect();
        const style = getComputedStyle(node);
        return {
          tag: node.tagName,
          type: node.getAttribute('type'),
          role: node.getAttribute('role'),
          text: (node.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 120),
          aria: node.getAttribute('aria-label'),
          placeholder: node.getAttribute('placeholder'),
          className: String(node.className).slice(0, 180),
          x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height),
          color: style.color, background: style.backgroundColor, fontSize: style.fontSize,
        };
      }),
    };
  }, label);
}

await page.goto(`${base}/login`, { waitUntil: 'domcontentloaded', timeout: 90000 });
await page.locator('#login-username').fill('admin');
await page.locator('#login-password').fill('TestAdmin123');
await page.getByRole('button', { name: /تسجيل|login|دخول/i }).click();
await page.waitForURL((url) => !url.pathname.includes('/login'));
await page.goto(`${base}/expenses`, { waitUntil: 'domcontentloaded', timeout: 90000 });
await page.getByText('إدارة المصاريف', { exact: false }).first().waitFor({ timeout: 60000 });
await page.locator('tbody tr').first().waitFor({ timeout: 60000 });
await page.waitForLoadState('networkidle', { timeout: 60000 });
await page.screenshot({ path: `${out}expenses-ledger-desktop.png`, fullPage: true });
const desktop = await controls('expenses-ledger-desktop');
const ledgerText = await page.locator('main').innerText();

await page.getByRole('tab', { name: 'التحليلات', exact: true }).click();
await page.getByText('تحليلات المصروفات', { exact: false }).first().waitFor({ timeout: 60000 });
await page.waitForLoadState('networkidle', { timeout: 60000 });
await page.screenshot({ path: `${out}expenses-analytics-desktop.png`, fullPage: true });
const analytics = await controls('expenses-analytics-desktop');
const analyticsText = await page.locator('main').innerText();

await page.getByRole('tab', { name: 'سجل المصروفات', exact: true }).click();
await page.locator('tbody tr').first().waitFor({ timeout: 60000 });
await page.setViewportSize({ width: 390, height: 844 });
await page.waitForTimeout(500);
await page.screenshot({ path: `${out}expenses-ledger-mobile.png`, fullPage: true });
const mobile = await controls('expenses-ledger-mobile');

const report = { errors, expenseRequests, desktop, analytics, mobile, ledgerText, analyticsText };
await writeFile(`${out}current-ui-audit.json`, JSON.stringify(report, null, 2));
console.log(JSON.stringify({
  errors,
  requestCount: expenseRequests.length,
  desktopControls: desktop.controls.length,
  analyticsControls: analytics.controls.length,
  mobileControls: mobile.controls.length,
  mobileOverflow: mobile.horizontalOverflow,
  ledgerText: ledgerText.slice(0, 5000),
  analyticsText: analyticsText.slice(0, 7000),
}, null, 2));
await context.close();
await browser.close();
