import { formatCurrency } from "@/lib/core/utils";
import { getToday, parseBackendStamp } from "@/lib/format/date";
import type {
  DailySummaryData,
  DailySummaryExpense,
  DailySummaryShift,
} from "./types";

/**
 * Today's salon calendar day.
 *
 * `getToday()` resolves the day in the salon timezone (Africa/Cairo), so the
 * page opens on the day the salon is actually in. The UTC day it used to
 * derive was still "yesterday" between 00:00 and 02:00 Cairo.
 */
export function todayKey() {
  return getToday();
}

/** The sales the shift rows on screen add up to. */
export function calcShiftSalesTotal(shifts: DailySummaryShift[]): number {
  return shifts.reduce(
    (total, shift) => total + Number(shift.total_sales || 0),
    0,
  );
}

/**
 * The day's revenue — ONE figure for the headline, the net profit and every
 * share-of-day bar.
 *
 * Source of truth is the backend ledger (`summary.total_sales`): the sum of
 * non-draft, non-void invoices for the calendar day. Shift rows are the
 * breakdown *of* that figure, not the source — an invoice raised outside any
 * shift window still counts here, so revenue never reads 0 while the ledger
 * says otherwise (P0-1). When the day has no payload at all there is nothing
 * to show.
 */
export function calcDaySales(data: DailySummaryData | undefined): number {
  if (!data) return 0;
  return Number(data.summary?.total_sales || 0);
}

/** صافي ربح اليوم = الإيرادات − المصروفات */
export function calcNetProfit(data: DailySummaryData | undefined): number {
  if (!data) return 0;
  return calcDaySales(data) - Number(data.summary?.total_expenses || 0);
}

/**
 * The shift's name, falling back to a caller-supplied label.
 *
 * The fallback is passed in rather than written here so the string stays a
 * translated one instead of a hard-coded Arabic phrase.
 */
export function getShiftDisplayName(shift: DailySummaryShift, fallback = ""): string {
  return shift.user?.full_name || shift.user?.username || fallback;
}

export function getShiftInitial(shift: DailySummaryShift, fallback = ""): string {
  const name = getShiftDisplayName(shift, fallback);
  return name.charAt(0) || "U";
}

/** متوسط الفاتورة = الإيرادات ÷ عدد الفواتير (0 عند غياب الفواتير) */
export function calcAverageTicket(
  totalSales: number,
  invoiceCount: number,
): number {
  return invoiceCount > 0 ? totalSales / invoiceCount : 0;
}

/**
 * المصروفات كنسبة مئوية من الإيرادات، أو null عندما لا توجد إيرادات
 * (النسبة غير معرّفة — لا يجوز عرض 100% أو ما شبه).
 */
export function calcExpenseRatio(
  totalSales: number,
  totalExpenses: number,
): number | null {
  if (totalSales <= 0) return null;
  return Math.min(999, (totalExpenses / totalSales) * 100);
}

/** مدة الوردية بالدقائق، أو null إذا لم تكن الطابعان الزمنيان صالحين. */
export function calcShiftDurationMinutes(
  openedAt?: string | null,
  closedAt?: string | null,
): number | null {
  const start = parseBackendStamp(openedAt);
  const end = parseBackendStamp(closedAt);
  if (!start || !end) return null;
  const diff = Math.round((end.getTime() - start.getTime()) / 60000);
  return diff >= 0 ? diff : null;
}

/** تنسيق مدة قصيرة مثل "7س 30د" / "7h 30m" */
export function formatDurationShort(
  minutes: number,
  hoursAbbr: string,
  minutesAbbr: string,
): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h <= 0) return `${m}${minutesAbbr}`;
  return `${h}${hoursAbbr} ${m}${minutesAbbr}`;
}

export function countOpenShifts(shifts: DailySummaryShift[]): number {
  return shifts.filter((s) => s.status === "open").length;
}

/**
 * Money out split by payment method — the derivable "cash vs non-cash"
 * figure. Expenses are the only movements carrying a method in the
 * daily-summary payload, so the split is computed from them.
 *
 * When the backend already sends the split (`summary.cash_expenses` /
 * `summary.non_cash_expenses`, approved rows only) it wins: that way the cash
 * tile and the expenses tile are always derived from the same, filtered set
 * and can never disagree. Falls back to deriving from the expense rows for
 * older payloads.
 */
export function calcExpenseSplitByMethod(
  expenses: DailySummaryExpense[],
  summary?:
    | {
        cash_expenses?: number | string | null;
        non_cash_expenses?: number | string | null;
      }
    | null,
): { cash: number; nonCash: number } {
  if (
    summary &&
    (summary.cash_expenses !== undefined || summary.non_cash_expenses !== undefined)
  ) {
    return {
      cash: Number(summary.cash_expenses || 0),
      nonCash: Number(summary.non_cash_expenses || 0),
    };
  }
  let cash = 0;
  let nonCash = 0;
  for (const expense of expenses) {
    const amount = Number(expense.amount || 0);
    // The backend defaults an unset method to "cash" (ExpenseBase).
    const method = (expense.payment_method || "cash").trim().toLowerCase();
    if (method === "cash") cash += amount;
    else nonCash += amount;
  }
  return { cash, nonCash };
}

/** Pending (not-yet-approved) expenses — reported separately so tiles never disagree. */
export function calcPendingExpenses(
  summary: DailySummaryData["summary"] | undefined,
): { total: number; count: number } {
  return {
    total: Number(summary?.pending_expenses_total || 0),
    count: Number(summary?.pending_expenses_count || 0),
  };
}

/** Distinct people with shifts that day — derived from the shift users. */
export function calcHeadcount(shifts: DailySummaryShift[]): number {
  const names = new Set<string>();
  for (const shift of shifts) {
    const name = (
      shift.user?.full_name || shift.user?.username || ""
    ).trim();
    if (name) names.add(name.toLowerCase());
  }
  return names.size;
}

/**
 * Discounts + refunds for the day. The backend sends `summary.discount_total`
 * and `summary.refunds_total` (approved void/adjustment requests); combined
 * they are one honest number instead of always rendering "—" (P1-2).
 */
export function calcDiscountsRefunds(
  report: DailySummaryData | undefined,
): number | null {
  if (!report) return null;
  const s = report.summary;
  const discount = Number(s?.discount_total || 0);
  const refunds = Number(s?.refunds_total || 0);
  // Approved discount-approvals are already inside discount_total; subtract
  // them here because refunds_total also carries them, so they count once.
  const discountApprovals = Number(s?.discount_approvals_total || 0);
  return discount - discountApprovals + refunds;
}

/** The status badge tone for an expense — the project's status colour tokens. */
export type ExpenseStatusTone = "success" | "warning" | "danger" | "neutral";

export interface ExpenseStatusLabels {
  approved: string;
  pending: string;
  rejected: string;
  recorded: string;
  cancelled: string;
}

const APPROVED_STATUSES = new Set(["approved", "recorded"]);
const PENDING_STATUSES = new Set(["pending_audit", "pending"]);
const REJECTED_STATUSES = new Set(["rejected"]);

export function expenseStatusTone(
  status: string | null | undefined,
): ExpenseStatusTone {
  const key = (status || "").trim().toLowerCase();
  if (APPROVED_STATUSES.has(key)) return "success";
  if (PENDING_STATUSES.has(key)) return "warning";
  if (REJECTED_STATUSES.has(key)) return "danger";
  return "neutral";
}

/**
 * The expense's status in words.
 *
 * The backend sums only the approved (and recorded) expenses, so the badge
 * is what tells the reader why a row's amount is not in the day's total.
 */
export function expenseStatusLabel(
  status: string | null | undefined,
  labels: ExpenseStatusLabels,
): string {
  const key = (status || "").trim().toLowerCase();
  if (key === "approved") return labels.approved;
  if (key === "recorded") return labels.recorded;
  if (PENDING_STATUSES.has(key)) return labels.pending;
  // A cancelled expense is not a rejected one: the badge is what tells the
  // reader why the row's amount is missing from the day's total, so a
  // cancellation must not borrow the rejection's word.
  if (key === "cancelled") return labels.cancelled;
  if (REJECTED_STATUSES.has(key)) return labels.rejected;
  return (status || "").trim() || "—";
}

/** A translator that takes a plain key — the page's `t` fits. */
export type Translate = (key: string) => string;

/**
 * The translated expense-status words.
 *
 * Resolved in one place so the row on the screen and the row on the printed
 * sheet say the same thing.
 */
export function expenseStatusLabels(t: Translate): ExpenseStatusLabels {
  return {
    approved: t("expenses.statusApproved"),
    pending: t("expenses.statusPending"),
    rejected: t("expenses.statusRejected"),
    recorded: t("expensesArch.statusRecorded"),
    cancelled: t("expensesArch.statusCancelled"),
  };
}

export interface DailySummaryCsvLabels {
  headers: [string, string, string];
  date: string;
  revenue: string;
  invoices: string;
  expenses: string;
  shifts: string;
  netProfit: string;
  shiftSingular: string;
  shiftPlural: string;
  expenseFallback: string;
  /** Fallback name for a shift whose user did not sign it. */
  shiftNameFallback: (id: number) => string;
  shiftSalesLine: (total: string, count: number) => string;
  active: string;
  completed: string;
}

/**
 * The CSV export.
 *
 * Every money cell carries the salon's currency — a bare number in a money
 * column is a figure the reader has to guess the unit of.
 */
export function buildDailySummaryCsv(
  data: DailySummaryData,
  labels: DailySummaryCsvLabels,
): string {
  const L = labels;
  const headers = L.headers;
  const lines: (string | number)[][] = [
    [L.date, data.date, ""],
    [L.revenue, "", formatCurrency(calcDaySales(data))],
    [L.invoices, "", data.summary.invoice_count],
    [L.expenses, "", formatCurrency(data.summary.total_expenses)],
    [L.shifts, "", data.summary.shift_count],
    [L.netProfit, "", formatCurrency(calcNetProfit(data))],
    [],
    [L.shiftSingular, "", ""],
    ...data.shifts.map((s) => [
      getShiftDisplayName(s, L.shiftNameFallback(s.id)),
      s.status === "open" ? L.active : L.completed,
      L.shiftSalesLine(
        formatCurrency(s.total_sales),
        Number(s.invoice_count || 0),
      ),
    ]),
    [],
    [L.shiftPlural, "", ""],
    ...(data.expenses.map((e: DailySummaryExpense) => [
      e.description || L.expenseFallback,
      e.category || "",
      formatCurrency(e.amount),
    ]) as (string | number)[][]),
  ];
  const escape = (cell: unknown) =>
    `"${String(cell ?? "").replace(/"/g, '""')}"`;
  return [headers.join(","), ...lines.map((r) => r.map(escape).join(","))].join(
    "\n",
  );
}

export function downloadCsv(filename: string, csv: string) {
  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  URL.revokeObjectURL(link.href);
}
