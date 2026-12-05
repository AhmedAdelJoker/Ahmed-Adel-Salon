import { chromium } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const out = fileURLToPath(new URL('../../.review/financial-audit/', import.meta.url));
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await context.newPage();
const archiveResponses = [];
page.on('response', async (response) => {
  if (response.url().includes('/expenses/archive') && response.request().method() === 'GET') {
    let body = null;
    try { body = await response.json(); } catch {}
    archiveResponses.push({ url: response.url(), status: response.status(), body });
  }
});

await page.goto('http://127.0.0.1:5174/login', { waitUntil: 'domcontentloaded' });
await page.addStyleTag({ content: 'vite-error-overlay { display: none !important; }' });
await page.locator('#login-username').fill('admin');
await page.locator('#login-password').fill('TestAdmin123');
await page.getByRole('button', { name: /تسجيل|login|دخول/i }).click();
await page.waitForURL((url) => !url.pathname.includes('/login'), { timeout: 30000 });
await page.goto('http://127.0.0.1:5174/expenses/archive', { waitUntil: 'domcontentloaded' });
await page.waitForSelector('text=أرشيف المصروفات', { timeout: 30000 });
await page.addStyleTag({ content: 'vite-error-overlay { display: none !important; }' });
await page.waitForTimeout(1200);
await page.screenshot({ path: `${out}expenses-archive-months-desktop.png`, fullPage: true });

async function measure(label) {
  return page.evaluate((label) => {
    const visible = (el) => {
      const s = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return s.display !== 'none' && s.visibility !== 'hidden' && Number(s.opacity) !== 0 && r.width > 0 && r.height > 0;
    };
    const controls = [...document.querySelectorAll('button, a, input, select, [role="button"]')].filter(visible);
    const small = controls.map((el) => {
      const r = el.getBoundingClientRect();
      return { tag: el.tagName, name: (el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent || '').trim().slice(0, 80), width: Math.round(r.width), height: Math.round(r.height) };
    }).filter((x) => x.width < 44 || x.height < 44);
    const headings = [...document.querySelectorAll('h1,h2,h3')].filter(visible).map((el) => ({ tag: el.tagName, text: (el.textContent || '').trim(), size: getComputedStyle(el).fontSize }));
    return {
      label,
      viewport: { width: innerWidth, height: innerHeight },
      document: { height: document.documentElement.scrollHeight, width: document.documentElement.scrollWidth },
      controls: controls.length,
      smallTargets: small,
      headings,
      bodyText: document.body.innerText.slice(0, 5000),
    };
  }, label);
}

const monthsMetrics = await measure('months-desktop');
const monthButtons = await page.getByRole('button').allTextContents();
const axeMonths = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();

await page.getByRole('button', { name: 'تفاصيل السنة', exact: true }).first().click();
await page.waitForSelector('text=سجل أرشيف المصروفات', { timeout: 30000 });
await page.waitForTimeout(1000);
await page.screenshot({ path: `${out}expenses-archive-details-desktop.png`, fullPage: true });
const detailsMetrics = await measure('details-desktop');
const detailsButtons = await page.getByRole('button').allTextContents();
const paginationText = await page.locator('body').innerText();

await page.getByRole('button', { name: /المبلغ/ }).last().click();
await page.waitForTimeout(800);
const axeDetails = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();

const next = page.getByRole('button', { name: /التالي|next/i }).first();
let paginationTest = { attempted: false };
if (await next.count()) {
  paginationTest.attempted = true;
  const before = await page.locator('tbody tr').count();
  await next.click();
  await page.waitForTimeout(900);
  paginationTest.rowsBefore = before;
  paginationTest.rowsAfter = await page.locator('tbody tr').count();
  paginationTest.archiveUrls = archiveResponses.slice(-3).map((r) => r.url);
}

await page.setViewportSize({ width: 390, height: 844 });
await page.goto('http://127.0.0.1:5174/expenses/archive', { waitUntil: 'domcontentloaded' });
await page.waitForSelector('text=أرشيف المصروفات', { timeout: 30000 });
await page.addStyleTag({ content: 'vite-error-overlay { display: none !important; }' });
await page.waitForTimeout(1000);
await page.screenshot({ path: `${out}expenses-archive-months-mobile.png`, fullPage: true });
const mobileMonthsMetrics = await measure('months-mobile');
await page.getByRole('button', { name: 'تفاصيل السنة', exact: true }).first().click();
await page.waitForSelector('text=سجل أرشيف المصروفات', { timeout: 30000 });
await page.waitForTimeout(800);
await page.screenshot({ path: `${out}expenses-archive-details-mobile.png`, fullPage: true });
const mobileDetailsMetrics = await measure('details-mobile');
const axeMobile = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();

const summarizeAxe = (result) => result.violations.map((v) => ({ id: v.id, impact: v.impact, description: v.description, nodes: v.nodes.map((n) => ({ target: n.target, summary: n.failureSummary })) }));
const report = {
  monthsMetrics,
  monthButtons,
  detailsMetrics,
  detailsButtons,
  paginationTest,
  mobileMonthsMetrics,
  mobileDetailsMetrics,
  archiveResponses: archiveResponses.map((r) => ({ url: r.url, status: r.status, total: r.body?.total, total_amount: r.body?.total_amount, items: r.body?.items?.length })),
  axe: { months: summarizeAxe(axeMonths), details: summarizeAxe(axeDetails), mobile: summarizeAxe(axeMobile) },
};
await writeFile(`${out}expenses-archive-audit.json`, JSON.stringify(report, null, 2));
console.log(JSON.stringify({ months: monthsMetrics, details: detailsMetrics, mobile: mobileDetailsMetrics, paginationTest, axe: report.axe, archiveResponses: report.archiveResponses }, null, 2));
await browser.close();
