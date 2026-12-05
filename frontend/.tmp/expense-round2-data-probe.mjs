import { chromium } from '@playwright/test';
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ serviceWorkers: 'block' });
await context.addInitScript(() => { localStorage.setItem('theme', 'light'); localStorage.setItem('language', 'ar'); });
const page = await context.newPage();
await page.goto('http://127.0.0.1:5176/login', { waitUntil: 'domcontentloaded', timeout: 90000 });
await page.locator('#login-username').fill('admin');
await page.locator('#login-password').fill('TestAdmin123');
await page.getByRole('button', { name: /تسجيل|login|دخول/i }).click();
await page.waitForURL((url) => !url.pathname.includes('/login'));
const result = await page.evaluate(async () => {
  const endpoints = [
    '/api/v1/expenses/trend?months=12',
    '/api/v1/expenses/summary?from_date=2026-11-01&to_date=2026-11-29',
  ];
  const token = localStorage.getItem('access_token') || localStorage.getItem('token');
  const output = {};
  for (const endpoint of endpoints) {
    const response = await fetch(endpoint, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    output[endpoint] = { status: response.status, body: await response.json() };
  }
  return output;
});
console.log(JSON.stringify(result, null, 2));
await browser.close();
