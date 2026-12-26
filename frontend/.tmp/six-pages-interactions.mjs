import { chromium } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const out = resolve(root, '.review/six-pages-audit-2026-11-28');
const base = process.env.AUDIT_BASE_URL || 'http://localhost:5173';
await mkdir(out, { recursive: true });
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

const routes = [
  ['payroll', '/owner/payroll'],
  ['reports', '/owner/reports'],
  ['employee-reports', '/owner/employee-reports'],
  ['payroll-archive', '/owner/payroll/archive'],
  ['daily-summary', '/owner/daily-summary'],
  ['financial-rules', '/owner/financial-rules'],
];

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
let apiCalls = [];
let consoleErrors = [];
page.on('response', (response) => {
  const url = new URL(response.url());
  if (url.pathname.startsWith('/api/')) apiCalls.push({ method: response.request().method(), url: response.url(), status: response.status() });
});
page.on('console', (message) => { if (message.type() === 'error') consoleErrors.push(message.text()); });

async function settle() {
  await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(650);
}

async function inspect() {
  return page.evaluate(() => {
    const visible = (element) => {
      const style = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity) !== 0 && rect.width > 0 && rect.height > 0;
    };
    const main = document.querySelector('#main-content');
    const scrollers = [document.scrollingElement, main, ...document.querySelectorAll('#main-content *')].filter(Boolean).map((element) => ({
      element,
      overflow: Math.max(0, element.scrollHeight - element.clientHeight),
      overflowX: Math.max(0, element.scrollWidth - element.clientWidth),
    })).filter((item) => item.overflow > 100).sort((a, b) => b.overflow - a.overflow);
    return {
      url: location.href,
      language: document.documentElement.lang,
      direction: document.documentElement.dir,
      theme: document.documentElement.dataset.theme || null,
      documentH1: [...document.querySelectorAll('h1')].filter(visible).map((element) => element.textContent?.trim().replace(/\s+/g, ' ')),
      mainH1: [...document.querySelectorAll('#main-content h1')].filter(visible).map((element) => element.textContent?.trim().replace(/\s+/g, ' ')),
      tabs: [...document.querySelectorAll('#main-content [role="tab"]')].filter(visible).map((element) => element.textContent?.trim().replace(/\s+/g, ' ')),
      buttons: [...document.querySelectorAll('#main-content button')].filter(visible).map((element) => (element.getAttribute('aria-label') || element.textContent || '').trim().replace(/\s+/g, ' ')).filter(Boolean).slice(0, 80),
      main: main ? { clientHeight: main.clientHeight, scrollHeight: main.scrollHeight, clientWidth: main.clientWidth, scrollWidth: main.scrollWidth } : null,
      largestScroller: scrollers[0] ? { tag: scrollers[0].element.tagName, id: scrollers[0].element.id, className: String(scrollers[0].element.className).slice(0, 120), overflow: scrollers[0].overflow } : null,
      bodyText: (main?.innerText || document.body.innerText).slice(0, 6000),
    };
  });
}

async function axe() {
  const result = await new AxeBuilder({ page }).include('#main-content').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  return result.violations.map((violation) => ({ id: violation.id, impact: violation.impact, nodeCount: violation.nodes.length, samples: violation.nodes.slice(0, 3).map((node) => node.target) }));
}

async function captureScrollSections(name) {
  const info = await page.evaluate(() => {
    const main = document.querySelector('#main-content');
    const candidates = [document.scrollingElement, main, ...document.querySelectorAll('#main-content *')].filter(Boolean);
    const target = candidates.map((element) => ({ element, amount: element.scrollHeight - element.clientHeight })).sort((a, b) => b.amount - a.amount)[0];
    return target && target.amount > 200 ? { index: candidates.indexOf(target.element), amount: target.amount } : null;
  });
  if (!info) return [];
  const shots = [];
  for (const [index, fraction] of [0.4, 0.75, 1].entries()) {
    await page.evaluate(({ index, fraction }) => {
      const main = document.querySelector('#main-content');
      const candidates = [document.scrollingElement, main, ...document.querySelectorAll('#main-content *')].filter(Boolean);
      const element = candidates[index];
      const top = Math.round((element.scrollHeight - element.clientHeight) * fraction);
      if (element === document.scrollingElement) window.scrollTo(0, top);
      else element.scrollTop = top;
    }, { index: info.index, fraction });
    await page.waitForTimeout(450);
    const file = `${name}-scroll-${index + 1}.png`;
    await page.screenshot({ path: resolve(out, file) });
    shots.push(file);
  }
  await page.evaluate(() => {
    const main = document.querySelector('#main-content');
    if (main) main.scrollTop = 0;
    window.scrollTo(0, 0);
  });
  return shots;
}

const report = { base, startedAt: new Date().toISOString(), pages: [] };
try {
  await page.goto(`${base}/login`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.locator('input[autocomplete="username"]').fill(username);
  await page.locator('input[autocomplete="current-password"]').fill(password);
  await Promise.all([page.waitForURL((url) => !url.pathname.includes('/login'), { timeout: 60000 }), page.locator('button[type="submit"]').click()]);
  await page.evaluate(() => localStorage.setItem('language', 'ar'));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await settle();

  for (const [name, route] of routes) {
    apiCalls = [];
    consoleErrors = [];
    await page.goto(`${base}${route}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForSelector('#main-content', { timeout: 60000 });
    await settle();
    const pageReport = { name, route, initial: await inspect(), scrollShots: await captureScrollSections(name), tabs: [], archiveDetails: null, dark: null, english: null, apiCalls: [...apiCalls], consoleErrors: [...consoleErrors] };

    const tabCount = await page.locator('#main-content [role="tab"]').count();
    for (let index = 0; index < tabCount; index += 1) {
      const tab = page.locator('#main-content [role="tab"]').nth(index);
      const label = (await tab.textContent())?.trim().replace(/\s+/g, ' ');
      await tab.click();
      await settle();
      const file = `${name}-tab-${index + 1}.png`;
      await page.screenshot({ path: resolve(out, file) });
      pageReport.tabs.push({ label, selected: await tab.getAttribute('aria-selected'), state: await inspect(), screenshot: file, apiCalls: [...apiCalls] });
      apiCalls = [];
    }

    if (name === 'payroll-archive') {
      const details = page.getByRole('button', { name: /تفاصيل السنة/ }).first();
      if (await details.isVisible().catch(() => false)) {
        await details.click();
        await settle();
        await page.screenshot({ path: resolve(out, `${name}-details.png`), fullPage: true });
        pageReport.archiveDetails = { state: await inspect(), apiCalls: [...apiCalls] };
      }
    }

    const darkButton = page.getByRole('button', { name: /الوضع الداكن|dark mode/i }).first();
    if (await darkButton.isVisible().catch(() => false)) {
      await darkButton.click();
      await page.waitForTimeout(450);
      await page.screenshot({ path: resolve(out, `${name}-dark.png`) });
      pageReport.dark = { state: await inspect(), a11y: await axe() };
      const lightButton = page.getByRole('button', { name: /الوضع الفاتح|light mode/i }).first();
      if (await lightButton.isVisible().catch(() => false)) {
        await lightButton.click();
        await page.waitForTimeout(350);
      }
    }

    await page.evaluate(() => localStorage.setItem('language', 'en'));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#main-content', { timeout: 60000 });
    await settle();
    await page.screenshot({ path: resolve(out, `${name}-english.png`) });
    const englishState = await inspect();
    const arabicLines = (englishState.bodyText || '').replace(/ج\.م/g, '').split(/\n+/).map((line) => line.trim()).filter((line) => /[\u0600-\u06FF]/.test(line));
    pageReport.english = { state: englishState, arabicLeakCount: arabicLines.length, arabicLeakSamples: arabicLines.slice(0, 20), a11y: await axe() };
    await page.evaluate(() => localStorage.setItem('language', 'ar'));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await settle();
    report.pages.push(pageReport);
    await writeFile(resolve(out, 'interactions.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify({ name, tabs: pageReport.tabs.map((tab) => tab.label), scrollShots: pageReport.scrollShots.length, archiveDetails: Boolean(pageReport.archiveDetails), darkA11y: pageReport.dark?.a11y, englishDirection: pageReport.english.state.direction, arabicLeaks: pageReport.english.arabicLeakCount }));
  }
  report.completedAt = new Date().toISOString();
  await writeFile(resolve(out, 'interactions.json'), JSON.stringify(report, null, 2));
  console.log(`INTERACTIONS_OK ${out}`);
} catch (error) {
  report.error = error.message;
  await writeFile(resolve(out, 'interactions.json'), JSON.stringify(report, null, 2));
  console.error(error.stack || error.message);
  process.exitCode = 1;
} finally {
  await browser.close();
}
