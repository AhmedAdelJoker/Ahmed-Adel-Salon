/**
 * Live verification of /inventory/archive against the running stack.
 *
 * Saves nothing: logs in, reads, clicks filters, reads again. The page is an
 * audit trail — its numbers and its document must agree with the ledger
 * behind them.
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
    return { status: res.status, body, text: await res.text().catch(() => '') };
  }, path);

// 1. The summary and the unfiltered list agree with each other.
const unfiltered = await api('/api/v1/products/logs/all?page=1&page_size=200');
const logs = Array.isArray(unfiltered.body?.items) ? unfiltered.body.items : [];
const dec = (v) => Number(v || 0);
const adds = logs.filter((l) => l.type === 'add').length;
const removes = logs.filter((l) => l.type === 'remove').length;
const adjusts = logs.filter((l) => l.type === 'adjust').length;
const net = logs.reduce((sum, l) => sum + dec(l.change_amount), 0);
check(
  'the archive summary counts every movement row',
  dec(unfiltered.body?.summary?.total) === logs.length &&
    dec(unfiltered.body?.summary?.adds) === adds &&
    dec(unfiltered.body?.summary?.removes) === removes,
  `total ${unfiltered.body?.summary?.total}, list ${logs.length} (add ${adds}, remove ${removes}, adjust ${adjusts})`,
);
check(
  'the archive net equals the signed sum of changes',
  Math.abs(dec(unfiltered.body?.summary?.net) - net) < 0.01,
  `reported ${unfiltered.body?.summary?.net}, actual ${net.toFixed(2)}`,
);

// 2. The balance chain: the newest movement of each product must land on
// the product's live quantity.
const products = new Map();
for (const log of logs) {
  if (!products.has(log.product_id)) products.set(log.product_id, []);
  products.get(log.product_id).push(log);
}
let balancesOk = true;
let checkedBalances = 0;
for (const [productId, productLogs] of products) {
  const newest = [...productLogs].sort((a, b) => b.id - a.id)[0];
  if (newest.stock_after == null) { balancesOk = false; continue; }
  const detail = await api(`/api/v1/products/${productId}`);
  if (Math.abs(dec(detail.body?.quantity) - dec(newest.stock_after)) > 0.001) {
    balancesOk = false;
    console.log(`   product ${productId}: stock_after ${newest.stock_after} != live qty ${detail.body?.quantity}`);
  }
  checkedBalances += 1;
}
check(
  'the before/after balance lands on the live quantity for every product',
  balancesOk && checkedBalances > 0,
  `${checkedBalances} products verified`,
);

// 3. The activity endpoint answers and matches the ledger slice.
const activity = await api('/api/v1/products/logs/activity?days=30');
const activityAdds = Array.isArray(activity.body?.series)
  ? activity.body.series.reduce((sum, day) => sum + dec(day.adds), 0)
  : -1;
const recentAdds = logs.filter(
  (l) => l.type === 'add' && new Date(l.created_at) >= new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
).length;
check(
  'the activity series answers with 30 buckets',
  activity.status === 200 && Array.isArray(activity.body?.series) && activity.body.series.length === 30,
  `status ${activity.status}, buckets ${activity.body?.series?.length}`,
);
check(
  'the activity series counts the same adds as the ledger',
  activityAdds === recentAdds,
  `series ${activityAdds}, ledger (last 30d) ${recentAdds}`,
);

// 4. The export carries the balance columns and movement-number search.
const csv = await page.evaluate(async () => {
  const token = localStorage.getItem('token') || '';
  const res = await fetch('/api/v1/exports/inventory-logs/csv', {
    headers: { Authorization: `Bearer ${token}` },
    credentials: 'include',
  });
  return res.text();
});
check(
  'the CSV export carries the stock before/after columns',
  csv.includes('الرصيد قبل') && csv.includes('الرصيد بعد'),
  'balance columns present',
);
const searchCsv = await page.evaluate(async (q) => {
  const token = localStorage.getItem('token') || '';
  const res = await fetch(`/api/v1/exports/inventory-logs/csv?q=${encodeURIComponent(q)}`, {
    headers: { Authorization: `Bearer ${token}` },
    credentials: 'include',
  });
  return res.text();
}, String(logs[0]?.id ?? ''));
check(
  'the CSV export finds a movement by number',
  searchCsv.includes(String(logs[0]?.id ?? '')),
  `search for id ${logs[0]?.id} matched`,
);

// 5. The page renders and the chips actually filter the table.
await page.goto(`${BASE}/inventory/archive`);
await page.getByText('سجل التدقيق', { exact: false }).first().waitFor({ timeout: 30000 });
const totalRows = await page.locator('table tbody tr').count();
check(
  'the archive page renders the movement rows',
  totalRows > 0,
  `${totalRows} rows on screen`,
);
await page.locator('button:has-text("توريد / إضافة")').first().click();
await page.waitForTimeout(800);
const addRows = await page.locator('table tbody tr').count();
const addBadges = await page.locator('table tbody tr td span').allInnerTexts();
const everyRowAnAdd =
  addBadges.filter((b) => b.trim().startsWith('توريد')).length === addRows;
check(
  'the stock-in chip filters the table to stock-in movements only',
  addRows > 0 && everyRowAnAdd,
  `${addRows} rows, all stock-in: ${everyRowAnAdd}`,
);
await page.locator('button:has-text("اليوم")').click();
await page.waitForTimeout(800);
const todayRows = await page.locator('table tbody tr').count();
const fromDateValue = await page.locator('input[type="date"]').first().inputValue();
check(
  'the Today preset sets the date range to today',
  fromDateValue === new Date().toISOString().slice(0, 10),
  `from=${fromDateValue}, rows today: ${todayRows}`,
);

check('no console errors reached the console', errors.length === 0, errors.join(' | ').slice(0, 200));

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
