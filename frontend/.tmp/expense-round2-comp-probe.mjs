import { chromium } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const source = 'C:/Users/Ahmed/.qoder/app/chat-session-visualizations/cefe2d8c-c7d4-4725-9a50-f62748917ece/visualizations/expenses-round2-20261129.html';
const browser = await chromium.launch({ headless: true });
const report = { errors: [], widths: {}, interactions: {} };
for (const width of [1440, 390]) {
  const page = await browser.newPage({ viewport: { width, height: 1000 } });
  page.on('pageerror', (error) => report.errors.push(error.message));
  await page.goto(`file:///${source}`, { waitUntil: 'load' });
  report.widths[width] = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  if (width === 1440) {
    await page.getByRole('tab', { name: 'التحليلات' }).click();
    await page.locator('#comp-compare').selectOption('qoq');
    report.interactions.comparison = await page.locator('#comp-compare-note').innerText();
    await page.getByRole('tab', { name: 'التصدير' }).click();
    await page.locator('.comp-column').first().uncheck();
    report.interactions.exportColumns = await page.locator('#comp-export-count').innerText();
    await page.getByRole('tab', { name: 'الاعتمادات والقفل' }).click();
    await page.locator('#comp-lock-toggle').click();
    report.interactions.lock = await page.locator('#comp-lock-status').innerText();
    await page.screenshot({ path: 'C:/Users/Ahmed/Downloads/Salon-Management-Pro/.review/expense-round2/comp-validation.png', fullPage: true });
  }
  await page.close();
}
await browser.close();
console.log(JSON.stringify(report, null, 2));
if (report.errors.length || Object.values(report.widths).some((value) => value.scrollWidth > value.clientWidth)) process.exitCode = 1;
