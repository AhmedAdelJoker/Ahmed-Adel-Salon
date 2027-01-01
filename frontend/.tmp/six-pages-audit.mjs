import { chromium } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const out = resolve(root, '.review/six-pages-audit-2026-11-28');
const base = process.env.AUDIT_BASE_URL || 'http://localhost:5173';
await mkdir(out, { recursive: true });

const envPath = resolve(root, 'backend/.env');
const env = {};
try {
  const text = await readFile(envPath, 'utf8');
  for (const line of text.split(/\r?\n/)) {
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
const page = await context.newPage();
let consoleErrors = [];
let pageErrors = [];
let failedRequests = [];
let apiCalls = [];
const requestStarts = new Map();

page.on('console', (message) => {
  if (message.type() === 'error') consoleErrors.push(message.text());
});
page.on('pageerror', (error) => pageErrors.push(error.message));
page.on('requestfailed', (request) => {
  if (request.resourceType() !== 'websocket') failedRequests.push({ url: request.url(), method: request.method(), error: request.failure()?.errorText });
});
page.on('request', (request) => {
  if (request.url().includes('/api/')) requestStarts.set(request, Date.now());
});
page.on('response', (response) => {
  if (response.url().includes('/api/')) {
    const request = response.request();
    apiCalls.push({
      method: request.method(),
      path: new URL(response.url()).pathname,
      status: response.status(),
      durationMs: Date.now() - (requestStarts.get(request) || Date.now()),
    });
    requestStarts.delete(request);
  }
});

async function settle() {
  await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(900);
}

async function measure() {
  return page.evaluate(() => {
    const visible = (element) => {
      const style = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity) !== 0 && rect.width > 0 && rect.height > 0;
    };
    const controls = [...document.querySelectorAll('#main-content button, #main-content a, #main-content input, #main-content select, #main-content [role="button"]')].filter(visible);
    const smallTargets = controls.map((element) => {
      const rect = element.getBoundingClientRect();
      return {
        tag: element.tagName.toLowerCase(),
        name: (element.getAttribute('aria-label') || element.getAttribute('title') || element.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 100),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      };
    }).filter((item) => item.width < 44 || item.height < 44);
    const unnamedControls = controls.filter((element) => {
      const name = element.getAttribute('aria-label') || element.getAttribute('title') || element.textContent || element.getAttribute('placeholder') || '';
      return !name.trim();
    }).map((element) => ({ tag: element.tagName.toLowerCase(), html: element.outerHTML.slice(0, 220) }));
    const clipped = [...document.querySelectorAll('#main-content *')].filter(visible).filter((element) => {
      const style = getComputedStyle(element);
      return element.clientWidth > 0 && element.scrollWidth > element.clientWidth + 2 && style.overflowX !== 'auto' && style.overflowX !== 'scroll';
    }).map((element) => ({
      tag: element.tagName.toLowerCase(),
      className: String(element.className).slice(0, 120),
      text: element.textContent?.trim().replace(/\s+/g, ' ').slice(0, 100),
      clientWidth: element.clientWidth,
      scrollWidth: element.scrollWidth,
      overflowX: getComputedStyle(element).overflowX,
    })).slice(0, 30);
    const ids = new Map();
    document.querySelectorAll('[id]').forEach((element) => ids.set(element.id, (ids.get(element.id) || 0) + 1));
    const headings = [...document.querySelectorAll('#main-content h1, #main-content h2, #main-content h3')].filter(visible).map((element) => ({
      level: element.tagName.toLowerCase(),
      text: element.textContent?.trim().replace(/\s+/g, ' ').slice(0, 120),
      fontSize: getComputedStyle(element).fontSize,
    }));
    const main = document.querySelector('#main-content');
    return {
      url: location.href,
      title: document.title,
      viewport: { width: innerWidth, height: innerHeight },
      document: {
        clientWidth: document.documentElement.clientWidth,
        scrollWidth: document.documentElement.scrollWidth,
        scrollHeight: document.documentElement.scrollHeight,
        horizontalOverflow: document.documentElement.scrollWidth > innerWidth + 1,
      },
      main: main ? {
        clientWidth: main.clientWidth,
        scrollWidth: main.scrollWidth,
        clientHeight: main.clientHeight,
        scrollHeight: main.scrollHeight,
        horizontalOverflow: main.scrollWidth > main.clientWidth + 1,
      } : null,
      language: document.documentElement.lang,
      direction: document.documentElement.dir,
      theme: document.documentElement.dataset.theme || null,
      counts: {
        headings: headings.length,
        h1: headings.filter((item) => item.level === 'h1').length,
        buttons: controls.filter((element) => element.tagName === 'BUTTON' || element.getAttribute('role') === 'button').length,
        links: controls.filter((element) => element.tagName === 'A').length,
        inputs: controls.filter((element) => ['INPUT', 'SELECT', 'TEXTAREA'].includes(element.tagName)).length,
        tabs: document.querySelectorAll('#main-content [role="tab"]').length,
        tables: document.querySelectorAll('#main-content table').length,
        smallTargets: smallTargets.length,
        unnamedControls: unnamedControls.length,
      },
      headings,
      smallTargetSamples: smallTargets.slice(0, 20),
      unnamedControlSamples: unnamedControls.slice(0, 10),
      clippedTextSamples: clipped,
      duplicateIds: [...ids.entries()].filter(([, count]) => count > 1).map(([id, count]) => ({ id, count })),
      bodyText: (main?.innerText || document.body.innerText).slice(0, 5000),
    };
  });
}

async function scanA11y() {
  const result = await new AxeBuilder({ page }).include('#main-content').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  return {
    violationCount: result.violations.length,
    violations: result.violations.map((violation) => ({
      id: violation.id,
      impact: violation.impact,
      help: violation.help,
      nodeCount: violation.nodes.length,
      samples: violation.nodes.slice(0, 5).map((node) => ({ target: node.target, summary: node.failureSummary })),
    })),
  };
}

const report = { base, startedAt: new Date().toISOString(), pages: [] };
try {
  await page.goto(`${base}/login`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.locator('input[autocomplete="username"]').fill(username);
  await page.locator('input[autocomplete="current-password"]').fill(password);
  await Promise.all([
    page.waitForURL((url) => !url.pathname.includes('/login'), { timeout: 60000 }),
    page.locator('button[type="submit"]').click(),
  ]);
  await page.evaluate(() => localStorage.setItem('language', 'ar'));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await settle();

  for (const [name, route] of routes) {
    consoleErrors = [];
    pageErrors = [];
    failedRequests = [];
    apiCalls = [];
    requestStarts.clear();
    const pageReport = { name, route, desktop: null, mobile: null };
    const started = Date.now();
    await page.goto(`${base}${route}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForSelector('#main-content', { timeout: 60000 });
    await settle();
    if (page.url().includes('/login')) throw new Error(`Authentication did not reach ${route}.`);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: resolve(out, `${name}-desktop-viewport.png`) });
    await page.screenshot({ path: resolve(out, `${name}-desktop-full.png`), fullPage: true });
    pageReport.desktop = { loadMs: Date.now() - started, ...(await measure()), a11y: await scanA11y() };
    pageReport.desktop.consoleErrors = [...consoleErrors];
    pageReport.desktop.pageErrors = [...pageErrors];
    pageReport.desktop.failedRequests = [...failedRequests];
    pageReport.desktop.apiCalls = [...apiCalls];

    consoleErrors = [];
    pageErrors = [];
    failedRequests = [];
    apiCalls = [];
    requestStarts.clear();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForSelector('#main-content', { timeout: 60000 });
    await settle();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: resolve(out, `${name}-mobile-viewport.png`) });
    await page.screenshot({ path: resolve(out, `${name}-mobile-full.png`), fullPage: true });
    pageReport.mobile = { ...(await measure()), a11y: await scanA11y() };
    pageReport.mobile.consoleErrors = [...consoleErrors];
    pageReport.mobile.pageErrors = [...pageErrors];
    pageReport.mobile.failedRequests = [...failedRequests];
    pageReport.mobile.apiCalls = [...apiCalls];
    report.pages.push(pageReport);
    await writeFile(resolve(out, 'audit.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify({
      name,
      desktop: {
        overflow: pageReport.desktop.document.horizontalOverflow,
        h1: pageReport.desktop.counts.h1,
        smallTargets: pageReport.desktop.counts.smallTargets,
        a11y: pageReport.desktop.a11y.violationCount,
        apiFailures: pageReport.desktop.apiCalls.filter((call) => call.status >= 400).length,
        consoleErrors: pageReport.desktop.consoleErrors.length,
      },
      mobile: {
        overflow: pageReport.mobile.document.horizontalOverflow,
        h1: pageReport.mobile.counts.h1,
        smallTargets: pageReport.mobile.counts.smallTargets,
        a11y: pageReport.mobile.a11y.violationCount,
        apiFailures: pageReport.mobile.apiCalls.filter((call) => call.status >= 400).length,
        consoleErrors: pageReport.mobile.consoleErrors.length,
      },
    }));
    await page.setViewportSize({ width: 1440, height: 1000 });
  }
  report.completedAt = new Date().toISOString();
  await writeFile(resolve(out, 'audit.json'), JSON.stringify(report, null, 2));
  console.log(`AUDIT_OK ${out}`);
} catch (error) {
  report.error = error.message;
  await writeFile(resolve(out, 'audit.json'), JSON.stringify(report, null, 2));
  console.error(error.stack || error.message);
  process.exitCode = 1;
} finally {
  await browser.close();
}
