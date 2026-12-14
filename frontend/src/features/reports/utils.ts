/**
 * Shared helpers for the owner report pages.
 *
 * Three rules live here:
 *  - calendar days are SALON days (`salonDayKey` / `shiftDayKey`), never a
 *    `toISOString().slice(0, 10)` slice — that one lands on the wrong day
 *    around midnight Cairo;
 *  - a money figure that the API did not send is "no data", not zero, so the
 *    helpers below return `null` for a missing value instead of coercing it;
 *  - the printable report is a standalone A4 document built by the shared
 *    print engine (`@/lib/print/a4`) and printed from a hidden iframe —
 *    printing the live page prints the phone layout.
 */
import { api } from "@/services/api";
import { getIntlLocale } from "@/lib/format/locale";
import { longDayLabel, salonDayKey, shiftDayKey, toDayKey } from "@/lib/format/salonTime";
import {
  buildA4Sheet,
  escapeHtml,
  printA4Document,
  printMoney,
  printQty,
} from "@/lib/print/a4";

/* ── calendar ───────────────────────────────────────────────────────────── */

/** Today in the salon's timezone (Cairo), as `YYYY-MM-DD`. */
export function todayKey(): string {
  return salonDayKey(new Date()) || toDayKey(new Date());
}

/** The first day of the month the given instant falls in, salon time. */
export function firstDayOfMonth(date = new Date()): string {
  const key = salonDayKey(date) || toDayKey(date);
  const [year, month] = key.split("-");
  if (!year || !month) return key;
  return `${year}-${month}-01`;
}

/** Shift a salon day key by whole days (negative goes back). */
export function shiftDaysKey(days: number, from = new Date()): string {
  const base = salonDayKey(from) || toDayKey(from);
  return shiftDayKey(base, days);
}

export type ReportPreset = "today" | "week" | "month" | "custom";

export function presetRange(preset: Exclude<ReportPreset, "custom">): { from: string; to: string } {
  const to = todayKey();
  if (preset === "today") return { from: to, to };
  if (preset === "week") return { from: shiftDaysKey(-6), to };
  return { from: firstDayOfMonth(), to };
}

export const PRESET_OPTIONS: { value: ReportPreset; key: string }[] = [
  { value: "today", key: "empReports.presetToday" },
  { value: "week", key: "empReports.presetWeek" },
  { value: "month", key: "empReports.presetMonth" },
  { value: "custom", key: "empReports.custom" },
];

/* ── employee roster ────────────────────────────────────────────────────── */

export interface EmployeePerformanceRow {
  employee_id: number;
  employee_name: string;
  job_title?: string | null;
  sales: number;
  commission: number;
  commission_rate?: number | null;
  service_count: number;
  invoice_count: number;
  avg_ticket: number;
  top_service_name?: string | null;
}

export interface EmployeePerformanceSummary {
  total_sales: number;
  total_commission: number;
  total_services: number;
  total_invoices: number;
  employee_count: number;
  avg_sales_per_employee: number;
}

export interface EmployeePerformanceResponse {
  items: EmployeePerformanceRow[];
  total: number;
  page: number;
  page_size: number;
  summary: EmployeePerformanceSummary;
  /** True when the server still holds employees the page could not load. */
  truncated: boolean;
}

/** The endpoint's own cap — anything larger is rejected with a 422. */
export const EMPLOYEE_ROSTER_PAGE_SIZE = 200;

/** Safety stop for the paging loop: 5 000 employees is far past any salon. */
export const EMPLOYEE_ROSTER_MAX_PAGES = 25;

const EMPTY_SUMMARY: EmployeePerformanceSummary = {
  total_sales: 0,
  total_commission: 0,
  total_services: 0,
  total_invoices: 0,
  employee_count: 0,
  avg_sales_per_employee: 0,
};

/**
 * Loads the WHOLE roster for the period.
 *
 * The endpoint caps `page_size` at 200 while its `summary` block always
 * describes the whole period, so a single page made the percentages on screen
 * describe 200 people and the totals describe everyone. Paging through the
 * endpoint keeps one set: the roster, the percentages, the footer and the
 * export all talk about the same employees.
 */
export async function fetchEmployeeRoster(params: {
  from_date: string;
  to_date: string;
  employee_id?: number;
}): Promise<EmployeePerformanceResponse> {
  const first = await api.get("/reports/employee-performance", {
    params: { ...params, page: 1, page_size: EMPLOYEE_ROSTER_PAGE_SIZE },
  });
  const body = (first?.data || {}) as Partial<EmployeePerformanceResponse>;
  const items: EmployeePerformanceRow[] = [...(body.items || [])];
  const total = Number(body.total ?? items.length);

  let page = 2;
  while (items.length < total && page <= EMPLOYEE_ROSTER_MAX_PAGES) {
    const res = await api.get("/reports/employee-performance", {
      params: { ...params, page, page_size: EMPLOYEE_ROSTER_PAGE_SIZE },
    });
    const next = (res?.data?.items || []) as EmployeePerformanceRow[];
    if (!next.length) break;
    items.push(...next);
    page += 1;
  }

  return {
    items,
    total,
    page: 1,
    page_size: EMPLOYEE_ROSTER_PAGE_SIZE,
    summary: { ...EMPTY_SUMMARY, ...(body.summary || {}) },
    truncated: items.length < total,
  };
}

/* ── money ──────────────────────────────────────────────────────────────── */

/**
 * A money figure, or `null` when the API sent nothing.
 *
 * `null` means "no data" — a chart that paints it as 0 tells the owner the
 * barber earned nothing, which is a different statement.
 */
export function moneyValue(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/* ── printable document ─────────────────────────────────────────────────── */

export interface EmployeePrintLabels {
  title: string;
  period: string;
  generatedAt: string;
  employees: string;
  sales: string;
  commission: string;
  rate: string;
  services: string;
  invoices: string;
  avgInvoice: string;
  topService: string;
  totals: string;
  footer: string;
  noData: string;
}

export interface EmployeePrintPayload {
  rows: EmployeePerformanceRow[];
  /** `DD/MM/YYYY` — `DD/MM/YYYY` is read the same in both directions. */
  fromDate: string;
  toDate: string;
  /** The interface language ("ar" / "en") — the paper follows the screen. */
  locale: string;
  /** The reading direction of the interface. */
  direction: "rtl" | "ltr";
  labels: EmployeePrintLabels;
}

/**
 * The rules this document adds on top of the shared sheet.
 *
 * The engine (`@/lib/print/a4`) owns the page shell, the theme values, the
 * table rules and the escaping. The employee report only has to say which
 * cells carry a number — so a currency string keeps its own direction inside
 * an RTL table — which are secondary, and how an empty roster reads.
 */
const SHEET_CSS = `
.num{direction:ltr;unicode-bidi:isolate;text-align:end;font-variant-numeric:tabular-nums;white-space:nowrap}
.stat-value{direction:ltr;unicode-bidi:isolate;text-align:end;font-variant-numeric:tabular-nums}
.muted{color:var(--print-muted)}
.empty{color:var(--print-muted);text-align:center;padding:26px 0;font-size:11px}
`;

/**
 * The A4 sheet.
 *
 * The document is assembled by the shared print engine, so the paper carries
 * the theme the owner is looking at and the money is formatted by the same
 * formatter the screen uses — the currency travels with the amount, which is
 * the point of printing a statement at all.
 *
 * The language and the direction are the interface's, not a fixed "ar": the
 * sheet reads the way the page it was printed from reads.
 */
export function buildEmployeePrintHtml(payload: EmployeePrintPayload): string {
  const { rows, fromDate, toDate, locale, direction, labels } = payload;

  const bodyRows = rows
    .map((row, index) => {
      const sales = moneyValue(row.sales);
      const commission = moneyValue(row.commission);
      const avg = moneyValue(row.avg_ticket);
      const rate = moneyValue(row.commission_rate);
      return `<tr>
<td class="num">${index + 1}</td>
<td>${escapeHtml(row.employee_name)}${row.job_title ? ` <span class="muted">· ${escapeHtml(row.job_title)}</span>` : ""}</td>
<td class="num">${sales === null ? "—" : escapeHtml(printMoney(sales))}</td>
<td class="num">${commission === null ? "—" : escapeHtml(printMoney(commission))}</td>
<td class="num">${rate === null || rate <= 0 ? "—" : `${escapeHtml((rate * 100).toFixed(0))}%`}</td>
<td class="num">${escapeHtml(printQty(row.service_count ?? 0))}</td>
<td class="num">${escapeHtml(printQty(row.invoice_count ?? 0))}</td>
<td class="num">${avg === null ? "—" : escapeHtml(printMoney(avg))}</td>
<td>${escapeHtml(row.top_service_name || "—")}</td>
</tr>`;
    })
    .join("");

  const totals = rows.reduce(
    (acc, row) => ({
      sales: acc.sales + Number(moneyValue(row.sales) ?? 0),
      commission: acc.commission + Number(moneyValue(row.commission) ?? 0),
      services: acc.services + Number(row.service_count || 0),
      invoices: acc.invoices + Number(row.invoice_count || 0),
    }),
    { sales: 0, commission: 0, services: 0, invoices: 0 },
  );

  const table = bodyRows
    ? `<table>
<thead><tr>
<th class="num">#</th>
<th>${escapeHtml(labels.employees)}</th>
<th class="num">${escapeHtml(labels.sales)}</th>
<th class="num">${escapeHtml(labels.commission)}</th>
<th class="num">${escapeHtml(labels.rate)}</th>
<th class="num">${escapeHtml(labels.services)}</th>
<th class="num">${escapeHtml(labels.invoices)}</th>
<th class="num">${escapeHtml(labels.avgInvoice)}</th>
<th>${escapeHtml(labels.topService)}</th>
</tr></thead>
<tbody>${bodyRows}</tbody>
<tfoot><tr>
<td></td>
<td>${escapeHtml(labels.totals)} (${rows.length})</td>
<td class="num">${escapeHtml(printMoney(totals.sales))}</td>
<td class="num">${escapeHtml(printMoney(totals.commission))}</td>
<td></td>
<td class="num">${escapeHtml(printQty(totals.services))}</td>
<td class="num">${escapeHtml(printQty(totals.invoices))}</td>
<td class="num">${escapeHtml(printMoney(totals.invoices > 0 ? totals.sales / totals.invoices : 0))}</td>
<td></td>
</tr></tfoot>
</table>`
    : `<p class="empty">${escapeHtml(labels.noData)}</p>`;

  const stats = `<div class="stats">
<div class="stat"><div class="stat-label">${escapeHtml(labels.employees)}</div><div class="stat-value">${escapeHtml(
    String(rows.length),
  )}</div></div>
<div class="stat"><div class="stat-label">${escapeHtml(labels.sales)}</div><div class="stat-value">${escapeHtml(
    printMoney(totals.sales),
  )}</div></div>
<div class="stat"><div class="stat-label">${escapeHtml(labels.commission)}</div><div class="stat-value">${escapeHtml(
    printMoney(totals.commission),
  )}</div></div>
<div class="stat"><div class="stat-label">${escapeHtml(labels.services)}</div><div class="stat-value">${escapeHtml(
    printQty(totals.services),
  )}</div></div>
<div class="stat"><div class="stat-label">${escapeHtml(labels.invoices)}</div><div class="stat-value">${escapeHtml(
    printQty(totals.invoices),
  )}</div></div>
</div>`;

  // The interface language decides the words and the direction; the Intl
  // locale decides the digits, so the paper keeps the Latin digits the screen
  // shows instead of Arabic-Indic ones.
  const meta = `${labels.period}: ${longDayLabel(fromDate)} — ${longDayLabel(toDate)} · ${labels.generatedAt}: ${new Date().toLocaleString(
    getIntlLocale(locale),
    { dateStyle: "full", timeStyle: "short" },
  )}`;

  return buildA4Sheet({
    title: labels.title,
    meta,
    body: `${stats}
${table}`,
    locale,
    direction,
    extraCss: SHEET_CSS,
    footer: labels.footer,
  });
}

/**
 * Prints the sheet.
 *
 * The document goes into a hidden iframe and prints from there — the live
 * page is never printed, because the roster table is hidden below `lg` and
 * the browser would print the phone layout instead of the statement.
 *
 * The iframe, the escaping and the money formatting are the shared engine's
 * (`@/lib/print/a4`); this function only hands it the sheet.
 */
export async function printEmployeeDocument(payload: EmployeePrintPayload): Promise<void> {
  // Let layout settle before invoking print — some engines drop the call
  // when the document has not finished its first paint.
  printA4Document(buildEmployeePrintHtml(payload), { settleMs: 120 });
}
