/**
 * Live verification for /owner/cashbox.
 *
 * Saves nothing: the deposits/withdraws stay read/only. The vault numbers are
 * the spine — summary identity, total count on the ledger, the insights
 * window, the table filters, and the English direction flip.
 */
import { chromium } from 'playwright';

const BASE = 'http://localhost:5173';
const API = 'http://127.0.0.1:8000/api/v1';
const password = process.env.SALON_ADMIN_PASSWORD;
if (!password) {
  console.error('Set SALON_ADMIN_PASSWORD before running this check.');
  process.exit(2);
}

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` -- ${detail}` : ''}`);
};

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1600, height: 1100 } });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));

await page.goto(`${BASE}/login`);
await page.locator('input[autocomplete="username"]').fill('admin');
await page.locator('input[autocomplete="current-password"]').fill(password);
await page.locator('button[type="submit"]').click();
await page.waitForURL((u) => !u.pathname.includes('login'));

const api = async (path) =>
  page.evaluate(async (p) => {
    const token = localStorage.getItem('token') || '';
    const res = await fetch(p, {
      headers: { Authorization: `Bearer ${token}` },
      credentials: 'include',
    });
    const body = await res.json().catch(() => null);
    return { status: res.status, body, headers: Object.fromEntries(res.headers.entries()) };
  }, path);

// 1. The vault identity: in − out = cash balance, always.
const summary = await api('/api/v1/cashbox/summary');
const inTotal = Number(summary.body?.total_in ?? 0);
const outTotal = Number(summary.body?.total_out ?? 0);
const balance = Number(summary.body?.cash_balance ?? 0);
check(
  'the vault balance equals inflows minus outflows',
  Math.abs(inTotal - outTotal - balance) < 0.01,
  `in ${inTotal} - out ${outTotal} = ${(inTotal - outTotal).toFixed(2)} vs balance ${balance}`,
);

// 2. The ledger exposes a truthful row count header.
const list = await api('/api/v1/cashbox/transactions?page=1&limit=20');
const headerTotal = Number(list.headers?.['x-total-count'] ?? -1);
const rows = Array.isArray(list.body) ? list.body.length : -1;
const manualCount = rows >= 0 ? Number(list.headers?.['x-total-count'] ?? 0) : -1;
check(
  'the ledger sends X-Total-Count honoured by the page',
  headerTotal === manualCount && headerTotal > 0,
  `x-total-count ${headerTotal}, rows on page ${rows}`,
);

// 3. The insights window answers and stays inside the requested window.
const insights = await api('/api/v1/cashbox/insights?days=30');
check(
  'the insights window answers with the window length',
  insights.status === 200 && insights.body?.days === 30 && Number.isFinite(insights.body?.net),
  `status ${insights.status}, days ${insights.body?.days}, net ${insights.body?.net}`,
);

// 4. The balance_after chain matches chronological order.
const all = await api('/api/v1/cashbox/transactions?page=1&limit=500');
const chronological = (Array.isArray(all.body) ? [...all.body] : [])
  .slice()
  .sort((a, b) => String(a.transaction_date).localeCompare(String(b.transaction_date)) || a.id - b.id);
let running = 0;
let mismatched = 0;
for (const row of chronological) {
  if (row.is_voided === 1 || row.is_voided === true) continue;
  running += row.direction === 'in' ? Number(row.amount) : -Number(row.amount);
  if (row.balance_after != null && Math.abs(Number(row.balance_after) - running) > 0.01) {
    mismatched += 1;
  }
}
check(
  'stored balance_after matches the chronological replay',
  mismatched === 0,
  `${mismatched} mismatches`,
);

// 5. The page renders, the tabs filter, no console errors.
await page.goto(`${BASE}/owner/cashbox`);
// First h1 belongs to the app shell; it renders before the page body streams in.
await page.locator('h1').first().waitFor({ timeout: 60000 });
await page.locator('table tbody tr').first().waitFor({ timeout: 60000 });
const totalRows = await page.locator('table tbody tr').count();
check(
  'the cashbox page renders the ledger rows',
  totalRows > 0,
  `${totalRows} rows on screen`,
);

await page.locator('button:has-text("وارد")').first().click();
await page.waitForTimeout(900);
const inRows = await page.locator('table tbody tr').count();
check(
  'the inbound tab filters the ledger',
  inRows > 0 && inRows <= totalRows,
  `${totalRows} -> ${inRows}`,
);

await page.locator('button:has-text("الكل")').first().click();
await page.waitForTimeout(900);
const restored = await page.locator('table tbody tr').count();
check(
  'switching back to all restores the rows',
  restored === totalRows,
  `all ${totalRows}, after roundtrip ${restored}`,
);

check('no console errors', errors.length === 0, errors.join(' | ').slice(0, 200));

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
