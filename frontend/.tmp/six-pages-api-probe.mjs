import { chromium } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const out = resolve(root, '.review/six-pages-audit-2026-11-28');
const base = process.env.AUDIT_BASE_URL || 'http://localhost:5173';
const env = {};
try {
  for (const line of (await readFile(resolve(root, 'backend/.env'), 'utf8')).split(/\r?\n/)) {
    const match = line.match(/^([^#=]+)=(.*)$/);
    if (match) env[match[1].trim()] = match[2].trim().replace(/^['"]|['"]$/g, '');
  }
} catch {}
const username = process.env.SALON_ADMIN_USERNAME || env.FIRST_SUPERUSER || 'admin';
const password = process.env.SALON_ADMIN_PASSWORD || env.FIRST_SUPERUSER_PASSWORD;
if (!password) throw new Error('No local admin password is configured.');

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'ar-EG' });
await context.addInitScript(() => {
  const hide = () => {
    if (document.querySelector('style[data-audit-overlay]')) return;
    const style = document.createElement('style');
    style.dataset.auditOverlay = 'true';
    style.textContent = 'vite-plugin-checker-error-overlay { display: none !important; }';
    document.documentElement?.appendChild(style);
  };
  if (document.documentElement) hide();
  else document.addEventListener('DOMContentLoaded', hide, { once: true });
});
const page = await context.newPage();
const wanted = [
  '/api/v1/reports/overview',
  '/api/v1/reports/employee-performance',
  '/api/v1/payroll/summary',
  '/api/v1/payroll/insights',
  '/api/v1/payroll/archive',
  '/api/v1/pos-shifts/daily-summary',
  '/api/v1/financial-rules',
];
let pending = [];
page.on('response', (response) => {
  const url = new URL(response.url());
  if (wanted.includes(url.pathname)) {
    pending.push(response.json().then((body) => ({ path: url.pathname, search: url.search, status: response.status(), body })).catch((error) => ({ path: url.pathname, search: url.search, status: response.status(), error: error.message })));
  }
});

const routes = [
  ['payroll', '/owner/payroll'],
  ['reports', '/owner/reports'],
  ['employee-reports', '/owner/employee-reports'],
  ['payroll-archive', '/owner/payroll/archive'],
  ['daily-summary', '/owner/daily-summary'],
  ['financial-rules', '/owner/financial-rules'],
];
const report = { base, capturedAt: new Date().toISOString(), pages: {} };
try {
  await page.goto(`${base}/login`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.locator('input[autocomplete="username"]').fill(username);
  await page.locator('input[autocomplete="current-password"]').fill(password);
  await Promise.all([page.waitForURL((url) => !url.pathname.includes('/login'), { timeout: 60000 }), page.locator('button[type="submit"]').click()]);
  await page.evaluate(() => localStorage.setItem('language', 'ar'));
  for (const [name, route] of routes) {
    pending = [];
    await page.goto(`${base}${route}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForSelector('#main-content', { timeout: 60000 });
    await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
    await page.waitForTimeout(700);
    report.pages[name] = await Promise.all(pending);
  }
  await writeFile(resolve(out, 'api-probe.json'), JSON.stringify(report, null, 2));
  for (const [name, entries] of Object.entries(report.pages)) {
    console.log(name, entries.map((entry) => `${entry.path}${entry.search} [${entry.status}] keys=${Object.keys(entry.body || {}).slice(0, 20).join(',')}`).join('\n  '));
  }
} finally {
  await browser.close();
}
