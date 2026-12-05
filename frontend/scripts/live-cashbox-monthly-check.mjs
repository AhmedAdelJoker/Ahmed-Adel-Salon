/**
 * Live verification for the monthly cashbox statement at /owner/cashbox.
 *
 * Read-only: the approval endpoint is never called here. The checks prove that
 * the month list is continuous, the opening + in − out identity holds, the
 * daily/type/method breakdowns add up to the same totals, the approved
 * snapshot (when present) is internally consistent, and the page renders the
 * statement in Arabic and English without console errors.
 */
import { chromium } from 'playwright';

const BASE = 'http://localhost:5173';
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
const near = (a, b) => Math.abs(Number(a) - Number(b)) < 0.01;
const sum = (rows, key) => rows.reduce((total, row) => total + Number(row[key] ?? 0), 0);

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
// The previous run leaves the browser in English; pin Arabic for the first
// half of this check and flip to English explicitly at the end.
await page.evaluate(() => localStorage.setItem('language', 'ar'));
await page.reload();
await page.locator('h1').first().waitFor({ timeout: 60000 });
await page.waitForLoadState('networkidle');
await page.waitForTimeout(1000);

const apiOnce = async (path) =>
  page.evaluate(async (p) => {
    const token = localStorage.getItem('token') || '';
    const res = await fetch(p, {
      headers: { Authorization: `Bearer ${token}` },
      credentials: 'include',
    });
    const body = await res.json().catch(() => null);
    return { status: res.status, body };
  }, path);
// The dev server reloads a page when another agent saves a file; retry once
// instead of losing a whole verification run to that navigation.
const api = async (path) => {
  try {
    return await apiOnce(path);
  } catch {
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(500);
    return apiOnce(path);
  }
};

const monthKey = (year, month) => `${year}-${String(month).padStart(2, '0')}`;

// 1. The month strip is continuous, unique, and ends on the current month.
const monthsResp = await api('/api/v1/cashbox/months?months=13');
const months = Array.isArray(monthsResp.body?.months) ? monthsResp.body.months : [];
const keys = months.map((row) => monthKey(row.year, row.month));
const unique = new Set(keys).size === keys.length;
let continuous = true;
for (let index = 1; index < months.length; index += 1) {
  const prev = new Date(months[index - 1].year, months[index - 1].month - 1, 1);
  prev.setMonth(prev.getMonth() + 1);
  if (prev.getFullYear() !== months[index].year || prev.getMonth() + 1 !== months[index].month) {
    continuous = false;
  }
}
check(
  'the month strip is 13 continuous, unique months',
  monthsResp.status === 200 && months.length === 13 && unique && continuous,
  `status ${monthsResp.status}, ${months.length} rows, unique ${unique}, continuous ${continuous}`,
);
const newest = months[months.length - 1];
const salonsToday = await api('/api/v1/cashbox/months?months=1');
check(
  'the strip ends on the current salon month',
  newest && salonsToday.body?.last?.year === newest.year && salonsToday.body?.last?.month === newest.month,
  `strip ${newest ? monthKey(newest.year, newest.month) : '—'}`,
);

// 2. Pick the current month report and prove every identity.
const current = newest;
const reportResp = await api(`/api/v1/cashbox/months/${current.year}/${current.month}`);
const report = reportResp.body ?? {};
const days = Array.isArray(report.days) ? report.days : [];
const breakdownIn = Array.isArray(report.breakdown_in) ? report.breakdown_in : [];
const breakdownOut = Array.isArray(report.breakdown_out) ? report.breakdown_out : [];
const methodIn = Array.isArray(report.by_method_in) ? report.by_method_in : [];
const methodOut = Array.isArray(report.by_method_out) ? report.by_method_out : [];
check(
  'current month opens with the right balance identity',
  reportResp.status === 200 &&
    near(Number(report.opening_balance) + Number(report.total_in) - Number(report.total_out), report.closing_balance),
  `opening ${report.opening_balance} + in ${report.total_in} - out ${report.total_out} = ${report.closing_balance}`,
);
check(
  'current month reports one row per calendar day',
  days.length === new Date(current.year, current.month, 0).getDate() && days[0]?.day === 1,
  `${days.length} days, first ${days[0]?.day}`,
);
check(
  'daily flow adds up to the monthly totals',
  near(sum(days, 'in'), report.total_in) && near(sum(days, 'out'), report.total_out),
  `days in ${sum(days, 'in')} vs ${report.total_in}, out ${sum(days, 'out')} vs ${report.total_out}`,
);
check(
  'type breakdown adds up to the monthly totals',
  near(sum(breakdownIn, 'value'), report.total_in) && near(sum(breakdownOut, 'value'), report.total_out),
  `in ${sum(breakdownIn, 'value')} vs ${report.total_in}, out ${sum(breakdownOut, 'value')} vs ${report.total_out}`,
);
check(
  'payment-method breakdown adds up to the monthly totals',
  near(sum(methodIn, 'value'), report.total_in) && near(sum(methodOut, 'value'), report.total_out),
  `in ${sum(methodIn, 'value')} vs ${report.total_in}, out ${sum(methodOut, 'value')} vs ${report.total_out}`,
);
check(
  'the current month is in progress and cannot be approved yet',
  report.is_current_month === true && report.can_approve === false && report.approved === false,
  `current ${report.is_current_month}, can_approve ${report.can_approve}`,
);

// 3. A finished month must be either approvable or frozen — never both.
const previous = months[months.length - 2];
const prevResp = await api(`/api/v1/cashbox/months/${previous.year}/${previous.month}`);
const prev = prevResp.body ?? {};
check(
  'the finished month is approvable xor already frozen',
  prevResp.status === 200 &&
    prev.is_current_month === false &&
    Boolean(prev.approved) !== Boolean(prev.can_approve),
  `approved ${prev.approved}, can_approve ${prev.can_approve}`,
);
if (prev.approved && prev.closure) {
  const closure = prev.closure;
  check(
    'the frozen statement reproduces the closing balance',
    near(
      Number(closure.opening_balance) + Number(closure.total_in) - Number(closure.total_out),
      closure.closing_balance,
    ),
    `closure closing ${closure.closing_balance}`,
  );
  const snapshot = closure.snapshot ?? {};
  check(
    'the frozen statement carries its daily and breakdown detail',
    Array.isArray(snapshot.days) &&
      Array.isArray(snapshot.breakdown_in) &&
      Array.isArray(snapshot.breakdown_out) &&
      Array.isArray(snapshot.by_method_in) &&
      Array.isArray(snapshot.by_method_out),
    `days ${snapshot.days?.length ?? 0}`,
  );
  check(
    'the frozen statement names the approver',
    Boolean(closure.approved_by_name) && Boolean(closure.approved_at),
    `${closure.approved_by_name ?? '—'} at ${closure.approved_at ?? '—'}`,
  );
}

// 4. The page renders the monthly statement and its month navigator.
await page.goto(`${BASE}/owner/cashbox`);
await page.locator('h1').first().waitFor({ timeout: 60000 });
const panel = page.getByRole('region', { name: /التقرير الشهري للخزنة/ });
await panel.waitFor({ timeout: 60000 });
check('the monthly statement panel renders', await panel.isVisible());

const dailyFlow = panel.getByText('التدفق اليومي', { exact: true });
check('the daily-flow section renders', await dailyFlow.isVisible());
const ledgerButton = panel.getByRole('button', { name: /عرض حركات الشهر/ });
check('the month-ledger drill-in renders', await ledgerButton.isVisible());

// 5. The drill-in sets the custom range to the month's own first/last day.
await ledgerButton.click();
await page.waitForTimeout(700);
const startInput = page.locator('input[type="date"]').first();
const endInput = page.locator('input[type="date"]').nth(1);
const startValue = await startInput.inputValue();
const endValue = await endInput.inputValue();
check(
  'the month drill-in filters the ledger by that month',
  startValue === report.start_date && endValue === report.end_date,
  `${startValue} → ${endValue} vs ${report.start_date} → ${report.end_date}`,
);

// 6. Older/newer navigation walks the strip in the right direction.
const older = panel.getByRole('button', { name: 'الشهر السابق' });
const newer = panel.getByRole('button', { name: 'الشهر التالي' });
check('the current month can go older but not newer', (await older.isEnabled()) && !(await newer.isEnabled()));
await older.click();
await page.waitForTimeout(600);
const prevLabel = months[months.length - 2];
const monthSelect = panel.getByRole('combobox', { name: 'اختيار الشهر' });
const selectedLabel = ((await monthSelect.textContent()) ?? '').trim();
const expectedLabel = new Intl.DateTimeFormat('ar-EG', { month: 'long', year: 'numeric' }).format(
  new Date(prevLabel.year, prevLabel.month - 1, 1),
);
check(
  'previous month navigates to the previous calendar month',
  selectedLabel === expectedLabel,
  `select shows ${selectedLabel} for ${expectedLabel}`,
);
check('the previous month can now go newer', await newer.isEnabled());

// 7. English mode has no Arabic leak in the statement and flips direction.
await page.evaluate(() => localStorage.setItem('language', 'en'));
await page.reload();
await page.locator('h1').first().waitFor({ timeout: 60000 });
const enPanel = page.getByRole('region', { name: 'Monthly cashbox statement' });
await enPanel.waitFor({ timeout: 60000 });
const panelText = (await enPanel.textContent()) ?? '';
check('the monthly statement renders in English', await enPanel.isVisible());
// The Egyptian pound glyph is Arabic by design in both locales — strip the
// currency symbol before checking that no Arabic copy leaked into EN mode.
const englishCopy = panelText.replace(/ج\.م/g, '');
check('English statement carries no Arabic copy', !/[\u0600-\u06FF]/.test(englishCopy), englishCopy.slice(0, 120));
check('the English statement uses an LTR / RTL-safe direction', (await enPanel.evaluate((node) => getComputedStyle(node).direction)) === 'ltr');

check('no console errors', errors.length === 0, errors.join(' | ').slice(0, 200));

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
