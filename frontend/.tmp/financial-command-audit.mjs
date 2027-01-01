import { chromium } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const out = fileURLToPath(new URL('../../.review/financial-audit/', import.meta.url));
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));
page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });

await page.goto('http://127.0.0.1:5174/login', { waitUntil: 'domcontentloaded' });
await page.addStyleTag({ content: 'vite-error-overlay { display: none !important; }' });
await page.locator('#login-username').fill('admin');
await page.locator('#login-password').fill('TestAdmin123');
await page.getByRole('button', { name: /تسجيل|login|دخول/i }).click();
await page.waitForURL((url) => !url.pathname.includes('/login'), { timeout: 30000 });
await page.goto('http://127.0.0.1:5174/owner/financial', { waitUntil: 'domcontentloaded' });
await page.waitForSelector('text=منحنى الإيراد والصرف', { timeout: 30000 });
await page.waitForTimeout(1200);
await page.screenshot({ path: `${out}financial-command-desktop.png` });

async function measure(label) {
  return page.evaluate((label) => {
    const visible = (element) => {
      const style = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity) !== 0 && rect.width > 0 && rect.height > 0;
    };
    const controls = [...document.querySelectorAll('.erp-page-container button, .erp-page-container a, .erp-page-container input, .erp-page-container select, .erp-page-container [role="button"]')].filter(visible);
    const small = controls.map((element) => {
      const rect = element.getBoundingClientRect();
      return { name: (element.getAttribute('aria-label') || element.getAttribute('title') || element.textContent || '').trim().slice(0, 90), width: Math.round(rect.width), height: Math.round(rect.height) };
    }).filter((item) => item.width < 44 || item.height < 44);
    const headings = [...document.querySelectorAll('h1,h2,h3')].filter(visible).map((element) => ({ tag: element.tagName, text: (element.textContent || '').trim(), size: getComputedStyle(element).fontSize }));
    const tickLabels = [...document.querySelectorAll('.recharts-xAxis .recharts-cartesian-axis-tick-value')].map((element) => (element.textContent || '').trim());
    const progress = document.querySelector('[role="progressbar"]');
    const percentage = progress?.parentElement?.querySelector('.text-3xl')?.getBoundingClientRect();
    return {
      label,
      viewport: { width: innerWidth, height: innerHeight },
      overflow: document.documentElement.scrollWidth > innerWidth,
      controls: controls.length,
      smallTargets: small,
      headings,
      tickLabels,
      duplicateTicks: tickLabels.length !== new Set(tickLabels).size,
      progress: progress ? { width: Math.round(progress.getBoundingClientRect().width), value: progress.getAttribute('aria-valuenow') } : null,
      percentage: percentage ? { width: Math.round(percentage.width), height: Math.round(percentage.height) } : null,
    };
  }, label);
}

const desktop = await measure('financial-desktop');
await page.getByRole('button', { name: 'ضبط الهدف الشهري' }).click();
await page.getByRole('spinbutton', { name: 'الهدف الشهري' }).waitFor();
const targetEditing = await page.getByRole('spinbutton', { name: 'الهدف الشهري' }).inputValue();
await page.getByRole('button', { name: 'إلغاء', exact: true }).last().click();

for (const tab of ['التدفقات والتحصيل', 'المصروفات', 'التوقعات', 'التقارير والجدولة', 'نظرة عامة']) {
  await page.getByRole('tab', { name: tab, exact: true }).click();
  await page.waitForTimeout(250);
}
const desktopAxe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();

await page.setViewportSize({ width: 390, height: 844 });
await page.goto('http://127.0.0.1:5174/owner/financial', { waitUntil: 'domcontentloaded' });
await page.waitForSelector('text=منحنى الإيراد والصرف', { timeout: 30000 });
await page.waitForTimeout(1000);
await page.screenshot({ path: `${out}financial-command-mobile.png` });
const mobile = await measure('financial-mobile');
const mobileAxe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();

const summarizeAxe = (result) => result.violations.map((violation) => ({ id: violation.id, impact: violation.impact, nodes: violation.nodes.map((node) => ({ target: node.target, summary: node.failureSummary })) }));
const report = { desktop, mobile, targetEditing, errors, axe: { desktop: summarizeAxe(desktopAxe), mobile: summarizeAxe(mobileAxe) } };
await writeFile(`${out}financial-command-audit.json`, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
await browser.close();
