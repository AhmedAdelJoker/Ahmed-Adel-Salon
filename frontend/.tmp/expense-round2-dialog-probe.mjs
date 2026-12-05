import { chromium } from '@playwright/test';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const out = fileURLToPath(new URL('../../.review/expense-round2/', import.meta.url));
const base = 'http://127.0.0.1:5176';
const browser = await chromium.launch({ headless: true });
const report = {};

async function login(username, password) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, serviceWorkers: 'block' });
  await context.addInitScript(() => {
    localStorage.setItem('theme', 'light');
    localStorage.setItem('language', 'ar');
  });
  const page = await context.newPage();
  await page.goto(`${base}/login`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.locator('#login-username').fill(username);
  await page.locator('#login-password').fill(password);
  await page.getByRole('button', { name: /تسجيل|login|دخول/i }).click();
  await page.waitForURL((url) => !url.pathname.includes('/login'));
  return { context, page };
}

const admin = await login('admin', 'TestAdmin123');
await admin.page.goto(`${base}/expenses`, { waitUntil: 'domcontentloaded', timeout: 90000 });
await admin.page.locator('tbody tr').first().waitFor({ timeout: 60000 });
await admin.page.getByRole('button', { name: 'إضافة مصروف', exact: true }).click();
await admin.page.getByRole('dialog').waitFor();
report.ownerAddText = await admin.page.getByRole('dialog').innerText();
await admin.page.screenshot({ path: `${out}owner-add-dialog.png` });
await admin.page.getByRole('button', { name: 'إغلاق', exact: true }).click();
await admin.page.locator('button[aria-label="تعديل"]:visible').first().click();
await admin.page.getByRole('dialog').waitFor();
report.ownerEditText = await admin.page.getByRole('dialog').innerText();
await admin.page.screenshot({ path: `${out}owner-edit-dialog.png` });
await admin.page.getByRole('button', { name: 'إغلاق', exact: true }).click();
await admin.page.getByRole('tab', { name: 'الاعتمادات', exact: true }).click();
await admin.page.getByRole('button', { name: 'اعتماد شهر', exact: true }).click();
await admin.page.waitForTimeout(500);
report.monthApprovalText = await admin.page.locator('main').innerText();
await admin.page.screenshot({ path: `${out}month-approval-dialog.png` });
await admin.context.close();

const manager = await login('qa_manager', 'QaPass123');
await manager.page.goto(`${base}/expenses`, { waitUntil: 'domcontentloaded', timeout: 90000 });
await manager.page.locator('tbody tr').first().waitFor({ timeout: 60000 });
await manager.page.locator('button[aria-label="تعديل"]:visible').first().click();
await manager.page.getByRole('dialog').waitFor();
report.managerEditText = await manager.page.getByRole('dialog').innerText();
await manager.page.screenshot({ path: `${out}manager-edit-dialog.png` });
await manager.context.close();

await writeFile(`${out}dialog-audit.json`, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
await browser.close();
