/**
 * Read-only live verification for /owner/payroll.
 *
 * Nothing is created, paid, cancelled or deleted. The script computes its
 * expectations from the API itself (never from hard-coded live amounts) so it
 * keeps working after the owner adds a payslip. It checks the list/search/page
 * contract, the summary/insights identities, advances consistency, and the
 * rendered Arabic + English page.
 *
 * Run: SALON_ADMIN_PASSWORD=... node scripts/live-payroll-check.mjs
 * Optional: PAYROLL_API=http://127.0.0.1:8001/api/v1 (fresh backend on a test port)
 */
import { chromium } from 'playwright';

const BASE = process.env.PAYROLL_BASE || 'http://localhost:5173';
const API = process.env.PAYROLL_API || 'http://127.0.0.1:8000/api/v1';
const password = process.env.SALON_ADMIN_PASSWORD;
if (!password) {
  console.error('Set SALON_ADMIN_PASSWORD before running this check.');
  process.exit(2);
}

const now = new Date();
const month = process.env.PAYROLL_MONTH ? Number(process.env.PAYROLL_MONTH) : now.getMonth() + 1;
const year = process.env.PAYROLL_YEAR ? Number(process.env.PAYROLL_YEAR) : now.getFullYear();

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` -- ${detail}` : ''}`);
};
const money = (value) => Number(value || 0);
const close = (a, b) => Math.abs(money(a) - money(b)) < 0.02;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1600, height: 1100 } });
const errors = [];
const failedRequests = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('response', (r) => {
  if (r.status() >= 400) failedRequests.push(`${r.status()} ${r.url().replace(API, '<api>').replace(BASE, '<app>')}`);
});

await page.goto(`${BASE}/login`);
await page.locator('input[autocomplete="username"]').fill('admin');
await page.locator('input[autocomplete="current-password"]').fill(password);
await page.locator('button[type="submit"]').click();
await page.waitForURL((u) => !u.pathname.includes('login'), { timeout: 60000 });

const api = async (path) =>
  page.evaluate(async ({ base, path: p }) => {
    const token = localStorage.getItem('token') || '';
    const res = await fetch(`${base}${p}`, {
      headers: { Authorization: `Bearer ${token}` },
      credentials: 'include',
    });
    const body = await res.json().catch(() => null);
    return { status: res.status, body, headers: Object.fromEntries(res.headers.entries()) };
  }, { base: API, path });

// 1. Pagination contract: the page sends page + page_size and reads the headers.
const firstPage = await api(`/payroll?month=${month}&year=${year}&page=1&size=1&sort=net_salary`);
const total = Number(firstPage.headers?.['x-total-count'] ?? -1);
const pageSize = Number(firstPage.headers?.['x-page-size'] ?? -1);
check(
  'the list honours page/size and publishes X-Total-Count',
  firstPage.status === 200 && total >= 0 && pageSize === 1 && Array.isArray(firstPage.body) && firstPage.body.length <= 1,
  `status ${firstPage.status}, total ${total}, page size ${pageSize}, rows ${firstPage.body?.length}`,
);

if (total > 1) {
  const secondPage = await api(`/payroll?month=${month}&year=${year}&page=2&size=1&sort=net_salary`);
  check(
    'page 2 returns a different record than page 1',
    secondPage.status === 200 && Number(secondPage.headers?.['x-page']) === 2 &&
      String(secondPage.body?.[0]?.id) !== String(firstPage.body?.[0]?.id),
    `ids ${firstPage.body?.[0]?.id} -> ${secondPage.body?.[0]?.id}`,
  );
} else {
  check('page 2 has nothing to compare (period has ≤1 record)', true, `total ${total}`);
}

// 2. Server-side filters. Expectations come from the unfiltered rows.
const allRowsRes = await api(`/payroll?month=${month}&year=${year}&page=1&size=500`);
const allRows = Array.isArray(allRowsRes.body) ? allRowsRes.body : [];
const sample = allRows[0];
if (sample?.employeeNameSnapshot) {
  const searched = await api(
    `/payroll?month=${month}&year=${year}&q=${encodeURIComponent(sample.employeeNameSnapshot)}`,
  );
  const names = (Array.isArray(searched.body) ? searched.body : []).map((row) => row.employeeNameSnapshot);
  check(
    'the name search is applied on the server',
    searched.status === 200 && names.length > 0 &&
      names.every((name) => String(name).toLowerCase().includes(String(sample.employeeNameSnapshot).toLowerCase())),
    `${names.length} row(s) for ${sample.employeeNameSnapshot}`,
  );
} else {
  const searched = await api(`/payroll?month=${month}&year=${year}&q=__no_such_employee__`);
  check(
    'the name search endpoint is reachable with no data',
    searched.status === 200 && (Array.isArray(searched.body) ? searched.body.length : -1) === 0,
    `status ${searched.status}`,
  );
}

const paidFilter = await api(`/payroll?month=${month}&year=${year}&status=paid`);
const filteredRows = Array.isArray(paidFilter.body) ? paidFilter.body : [];
check(
  'the status filter only returns matching records',
  paidFilter.status === 200 && filteredRows.every((row) => row.status === 'paid'),
  `${filteredRows.length} paid row(s)`,
);
const invalidFilter = await api(`/payroll?month=${month}&year=${year}&status=__invalid__`);
check('an unknown status is rejected', invalidFilter.status === 400, `status ${invalidFilter.status}`);

// 3. Summary and insights must tell the same story.
const summaryRes = await api(`/payroll/summary?month=${month}&year=${year}`);
const insightsRes = await api(`/payroll/insights?month=${month}&year=${year}`);
const summary = summaryRes.body || {};
const insights = insightsRes.body || {};
check(
  'summary and insights agree on the payable block',
  summaryRes.status === 200 && insightsRes.status === 200 &&
    close(summary.totalNetSalary, insights.composition?.net) &&
    Number(summary.employeesCount) === Number(insights.headcount),
  `net ${summary.totalNetSalary}/${insights.composition?.net}, headcount ${summary.employeesCount}/${insights.headcount}`,
);

const activeStatusAmounts = (insights.statusMix || [])
  .filter((slice) => slice.status !== 'cancelled')
  .reduce((sum, slice) => sum + money(slice.amount), 0);
check(
  'cancelled slips are excluded from the payable total',
  close(activeStatusAmounts, summary.totalNetSalary) &&
    Number(summary.cancelledCount) ===
      (insights.statusMix || []).filter((slice) => slice.status === 'cancelled').reduce((sum, s) => sum + s.count, 0),
  `active ${activeStatusAmounts}, payable ${summary.totalNetSalary}, cancelled ${summary.cancelledCount}`,
);

if (sample?.employeeId) {
  const scoped = await api(`/payroll/summary?month=${month}&year=${year}&employee_id=${sample.employeeId}`);
  check(
    'summary respects the employee scope',
    scoped.status === 200 &&
      money(scoped.body?.totalNetSalary) <= money(summary.totalNetSalary) &&
      Number(scoped.body?.employeesCount) <= Number(summary.employeesCount),
    `employee ${sample.employeeId}: ${scoped.body?.totalNetSalary} / ${summary.totalNetSalary}`,
  );
} else {
  check('employee scope has no payslip to test (empty period)', true, `period ${month}/${year}`);
}

// 4. Advances: the aging panel must match the pending ledger.
const advancesRes = await api('/salary-advances?is_deducted=false');
const advanceRows = Array.isArray(advancesRes.body) ? advancesRes.body : [];
const agingCount = (insights.advanceAging || []).reduce((sum, bucket) => sum + Number(bucket.count), 0);
check(
  'advance aging adds up to the pending ledger',
  advancesRes.status === 200 &&
    agingCount === Number(insights.pendingAdvancesCount) &&
    agingCount === advanceRows.length,
  `aging ${agingCount}, insights ${insights.pendingAdvancesCount}, ledger ${advanceRows.length}`,
);

// 5. What the user actually sees.
await page.goto(`${BASE}/owner/payroll`);
await page.getByText('مسيرات الرواتب', { exact: true }).first().waitFor({ timeout: 60000 });
await page.waitForTimeout(1200);
const body = await page.locator('#main-content').innerText().catch(() => page.innerText('body'));
check(
  'the redesigned Arabic page renders its hero and insights',
  /الدفعة الشهرية/.test(body) && /تركيب كتلة الرواتب/.test(body) && /مؤشرات الرواتب/.test(body),
  body.slice(0, 120).replace(/\s+/g, ' '),
);
check(
  'the Arabic page renders either payslips or the empty state',
  /الصافي/.test(body) && (/لا توجد سجلات/.test(body) || /الأساس/.test(body)),
  `${(body.match(/الصافي/g) || []).length} net labels, empty state ${/لا توجد سجلات/.test(body)}`,
);

// 6. English direction flip — no Arabic payroll copy on the page.
await page.getByRole('button', { name: /English|التبديل إلى الإنجليزية/i }).first().click();
await page.waitForTimeout(1000);
await page.goto(`${BASE}/owner/payroll`);
await page.getByText('Payroll', { exact: true }).first().waitFor({ timeout: 60000 });
await page.waitForTimeout(1200);
const english = await page.locator('#main-content').innerText().catch(() => page.innerText('body'));
const arabicLabels = ['الدفعة الشهرية', 'تركيب كتلة الرواتب', 'مؤشرات الرواتب', 'السلف المعلقة', 'إجمالي السلف'];
const leaked = arabicLabels.filter((label) => english.includes(label));
check(
  'the English payroll page carries no Arabic payroll copy',
  /payroll run/i.test(english) && /payroll composition/i.test(english) && leaked.length === 0,
  `hero ${/payroll run/i.test(english)}, composition ${/payroll composition/i.test(english)}, ` +
    (leaked.join(' | ') || english.slice(0, 240).replace(/\s+/g, ' ')),
);

// The deliberate `status=__invalid__` probe above is expected to 400, and the
// browser logs that as a failed resource. Everything else must be clean.
const unexpectedRequests = failedRequests.filter((entry) => !entry.includes('status=__invalid__'));
check(
  'no console errors or unexpected failed requests',
  unexpectedRequests.length === 0 &&
    (errors.length === 0 || errors.every((message) => /Failed to load resource/.test(message))),
  [...new Set([...errors, ...unexpectedRequests])].join(' | ').slice(0, 500) ||
    `${failedRequests.length} expected probe request(s)`,
);

await browser.close();
const failed = results.filter((result) => !result.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
