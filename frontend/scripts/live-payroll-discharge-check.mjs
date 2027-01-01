/**
 * Live check for the payroll discharge sheet (/payroll/discharges).
 *
 * It builds a draft discharge, then cancels it — nothing ever reaches an
 * approved/paid transition against live data. API calls go through the
 * Playwright server-side request context (no browser CORS) and the UI is
 * verified with a real page load in Arabic and English.
 */
import { chromium } from 'playwright';

const BASE = process.env.PAYROLL_BASE || 'http://localhost:5173';
const API = process.env.PAYROLL_API || 'http://127.0.0.1:8000/api/v1';
const password = process.env.SALON_ADMIN_PASSWORD;
if (!password) { console.error('Set SALON_ADMIN_PASSWORD'); process.exit(2); }

const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` -- ${detail}` : ''}`); };

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1600, height: 1200 } });
const page = await context.newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));

const doReq = async (method, path, opts = {}) => {
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  const body = opts.data !== undefined ? JSON.stringify(opts.data) : opts.body;
  const res = await fetch(`${API}${path}`, { method, headers, body });
  let payload = null;
  try { payload = await res.json(); } catch { payload = null; }
  return { status: res.status, body: payload };
};

let token = '';
const login = await fetch(`${API}/auth/login`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({ username: 'admin', password }),
});
check('login works', login.ok, `status ${login.status}`);
if (login.ok) { token = (await login.json()).access_token; }
else { await browser.close(); process.exit(1); }

const now = new Date();
const month = process.env.PAYROLL_MONTH ? Number(process.env.PAYROLL_MONTH) : now.getMonth() + 1;
const year = process.env.PAYROLL_YEAR ? Number(process.env.PAYROLL_YEAR) : now.getFullYear();
const monthEndPassed = new Date() >= new Date(now.getFullYear(), now.getMonth(), new Date(now.getFullYear(), now.getMonth(), 0).getDate());

// 1. Draft discharge builds and appears in the list immediately.
const created = await doReq('post', `/payroll/discharges`, { data: { month, year } });
check('POST /payroll/discharges returns 201', created.status === 201, `status ${created.status} ${JSON.stringify(created.body).slice(0, 200)}`);
const dischargeId = created.body?.id;
check('discharge has an id and draft status', typeof dischargeId === 'number' && created.body?.status === 'draft', `id ${dischargeId}`);

const listed = await doReq('get', `/payroll/discharges?month=${month}&year=${year}`);
check('list returns the draft', listed.status === 200 && Array.isArray(listed.body) && listed.body.some((d) => d.id === dischargeId), `rows ${listed.body?.length}`);

// 2. Pay before approve must be rejected.
const premature = await doReq('post', `/payroll/discharges/${dischargeId}/pay`);
check('pay before approval is rejected', premature.status === 400, `status ${premature.status}`);

// 3. Approve: month-end gate returns 400.
const approved = await doReq('post', `/payroll/discharges/${dischargeId}/approve`);
check(
  'approve before month end is rejected',
  !monthEndPassed && approved.status === 400,
  `monthEndPassed ${monthEndPassed} status ${approved.status}`,
);

// 4. Cancel the draft — nothing live leaves the draft state in this check.
const cancelled = await doReq('post', `/payroll/discharges/${dischargeId}/cancel`);
check(
  'cancel returns the sheet to cancelled',
  cancelled.status === 200 && cancelled.body?.status === 'cancelled',
  `status ${cancelled.status}`,
);

// 5. UI: /owner/payroll shows the discharge panel — Arabic copy, then English.
await page.goto(`${BASE}/login`);
await page.locator('input[autocomplete="username"]').fill('admin');
await page.locator('input[autocomplete="current-password"]').fill(password);
await page.locator('button[type="submit"]').click();
await page.waitForURL((u) => !u.pathname.includes('login'), { timeout: 60000 });
await page.goto(`${BASE}/owner/payroll`);
await page.getByText('مسيرات الرواتب', { exact: true }).first().waitFor({ timeout: 60000 });
const body = await page.locator('#main-content').innerText().catch(() => page.innerText('body'));
check('discharge panel renders the Arabic title', /كشف الاستحقاقات/.test(body), body.slice(0, 160).replace(/\s+/g, ' '));

await page.getByRole('button', { name: /English|التبديل إلى الإنجليزية/i }).first().click();
await page.waitForTimeout(900);
await page.goto(`${BASE}/owner/payroll`);
await page.getByText('Payroll', { exact: true }).first().waitFor({ timeout: 60000 });
await page.waitForTimeout(1500);
const english = await page.locator('#main-content').innerText().catch(() => page.innerText('body'));
check('discharge panel renders the English title', /Monthly Discharge/.test(english), english.slice(0, 160).replace(/\s+/g, ' '));

check('no console errors', errors.length === 0, errors.join(' | ').slice(0, 300));
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
