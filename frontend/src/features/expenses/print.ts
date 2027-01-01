/**
 * The printable expense sheets.
 *
 * Two documents live here: the filtered statement (every expense the current
 * filters match, with the approved total and the pending / rejected figures
 * on their own lines) and the single-expense voucher.
 *
 * Both go through the shared A4 engine (`@/lib/print/a4`), so the paper
 * follows the app theme and the interface language, every money cell carries
 * the currency, and the iframe dance exists in exactly one place instead of
 * in a hook and in a panel.
 */
import type { TFunction } from "i18next";
import { buildA4Sheet, escapeHtml, printA4Document, printMoney } from "@/lib/print/a4";
import { categoryLabel, expenseStatusLabel, paymentMethodLabel } from "@/features/expenses";
import { parseDayKey, salonDayKey } from "@/lib/format/salonTime";
import type { ExpenseRecord } from "@/types/expenses";

/**
 * A `YYYY-MM-DD` day rendered in the given locale, without a timezone shift.
 *
 * The salon day is already a calendar key, so it is parsed as a date rather
 * than as an instant — the browser's own offset must never slide a record to
 * another day.
 */
export function formatExpenseDay(locale: string, dayKey: string): string {
  if (!dayKey) return "—";
  const date = parseDayKey(dayKey);
  if (Number.isNaN(date.getTime())) return dayKey;
  return date.toLocaleDateString(locale, { year: "numeric", month: "2-digit", day: "2-digit" });
}

/** The statement: the rows the filters match, plus the period they cover. */
export interface ExpenseStatementPrintInput {
  /** Every filtered row the statement lists. */
  rows: ExpenseRecord[];
  /** The period line, already worded ("from · to" or "all time"). */
  rangeLine: string;
  /** The interface language ("ar" / "en"). */
  locale: string;
  /** The reading direction of the interface. */
  direction: "rtl" | "ltr";
  /** The Intl locale the dates on the sheet are rendered with. */
  dateLocale: string;
  /** Set when the row cap cut the sheet short: how many of how many. */
  truncated?: { exported: number; total: number };
}

/** The voucher: one expense, as a receipt. */
export interface ExpenseVoucherPrintInput {
  item: ExpenseRecord;
  /** The interface language ("ar" / "en"). */
  locale: string;
  /** The reading direction of the interface. */
  direction: "rtl" | "ltr";
  /** The Intl locale the dates on the sheet are rendered with. */
  dateLocale: string;
  /** Raw category value -> the canonical label the API reported. */
  categoryLabels?: Record<string, string>;
}

/** Money columns read left-to-right and stay on one line. */
const MONEY_CSS = `
.num{direction:ltr;text-align:end;font-variant-numeric:tabular-nums;white-space:nowrap}
th.num{text-align:end}
tbody tr:nth-child(even){background:var(--print-soft)}
tr{break-inside:avoid}
`;

/** The statement keeps the old sheet's own rules on top of the shared ones. */
const STATEMENT_CSS = `${MONEY_CSS}
tfoot tr:first-child td{border-top:2px solid var(--print-ink)}
tfoot tr.sub td{font-weight:700;color:var(--print-muted)}
`;

/**
 * Builds the statement document.
 *
 * Only approved money ever moved. A statement that totals pending and
 * rejected rows as well claims cash the cash-box never received, so the
 * pending and rejected figures are listed on their own lines instead.
 */
export function buildExpenseStatementHtml(t: TFunction, input: ExpenseStatementPrintInput): string {
  const { rows, rangeLine, locale, direction, dateLocale, truncated } = input;
  const sumOf = (status: string) =>
    rows.filter((r) => String(r.status) === status).reduce((s, e) => s + Number(e.amount || 0), 0);
  const approvedTotal = sumOf("approved");
  const pendingTotal = sumOf("pending_audit");
  const rejectedTotal = sumOf("rejected") + sumOf("cancelled");
  const pendingCount = rows.filter((r) => String(r.status) === "pending_audit").length;
  const rejectedCount = rows.filter((r) => r.status === "rejected" || r.status === "cancelled").length;
  const approvedCount = rows.filter((r) => r.status === "approved").length;

  const tbody = rows
    .map((exp) => {
      const d = formatExpenseDay(dateLocale, salonDayKey(exp.expense_date));
      return `<tr><td>${escapeHtml(d)}</td><td>${escapeHtml(exp.title)}</td><td>${escapeHtml(
        categoryLabel(t, exp.category),
      )}</td><td>${escapeHtml(paymentMethodLabel(t, exp.payment_method))}</td><td>${escapeHtml(
        expenseStatusLabel(t, exp.status),
      )}</td><td class="num">${escapeHtml(printMoney(exp.amount))}</td></tr>`;
    })
    .join("");

  const body = `<table><thead><tr><th>${escapeHtml(t("expenses.fieldExpenseDate"))}</th><th>${escapeHtml(
    t("expenses.csvColTitle"),
  )}</th><th>${escapeHtml(t("expenses.csvColCategory"))}</th><th>${escapeHtml(
    t("expenses.csvColPaymentMethod"),
  )}</th><th>${escapeHtml(t("expenses.csvColStatus"))}</th><th class="num">${escapeHtml(
    t("expenses.csvColAmount"),
  )}</th></tr></thead><tbody>${tbody}</tbody>
<tfoot>
<tr><td colspan="5">${escapeHtml(t("expenses.statementTotalApproved"))}</td><td class="num">${escapeHtml(
    printMoney(approvedTotal),
  )}</td></tr>
${
  pendingCount > 0
    ? `<tr class="sub"><td colspan="5">${escapeHtml(
        t("expenses.statementPendingLine", { count: pendingCount }),
      )}</td><td class="num">${escapeHtml(printMoney(pendingTotal))}</td></tr>`
    : ""
}
${
  rejectedCount > 0
    ? `<tr class="sub"><td colspan="5">${escapeHtml(
        t("expenses.statementRejectedLine", { count: rejectedCount }),
      )}</td><td class="num">${escapeHtml(printMoney(rejectedTotal))}</td></tr>`
    : ""
}
</tfoot></table>`;

  const meta = [
    rangeLine,
    t("expenses.statementCount", { count: rows.length }),
    t("expenses.statementApprovedShare", { count: approvedCount }),
    truncated
      ? t("expenses.statementTruncated", { count: truncated.exported, total: truncated.total })
      : "",
  ]
    .filter(Boolean)
    .join(" · ");

  return buildA4Sheet({
    title: t("expenses.statementTitle"),
    header: "SALONPRO — EXPENSES",
    meta,
    body,
    locale,
    direction,
    footer: t("expenses.statementFooter"),
    extraCss: STATEMENT_CSS,
  });
}

/** Prints the statement. */
export function printExpenseStatement(t: TFunction, input: ExpenseStatementPrintInput): void {
  printA4Document(buildExpenseStatementHtml(t, input));
}

/** The voucher keeps the small receipt rules on top of the shared ones. */
const VOUCHER_CSS = `
@page{size:A5 portrait;margin:10mm}
.wm{text-align:center;border-bottom:2px solid var(--print-ink);padding-bottom:10px}
.wm .brand{font-size:20px;font-weight:900;letter-spacing:.35em}
.ref{display:flex;justify-content:space-between;font-family:Consolas,monospace;font-size:10px;color:var(--print-muted);margin:10px 0;border-bottom:1px dashed var(--print-line);padding-bottom:8px}
.amount{text-align:center;padding:18px 0;border-bottom:2px solid var(--print-ink)}
.amount .v{font-size:30px;font-weight:900;direction:ltr}
.amount .l{font-size:9px;color:var(--print-muted);letter-spacing:.15em;text-transform:uppercase}
table td{padding:6px 8px}
table td:first-child{color:var(--print-muted);font-weight:800;width:35%}
`;

/** Builds the single-expense voucher. */
export function buildExpenseVoucherHtml(t: TFunction, input: ExpenseVoucherPrintInput): string {
  const { item, locale, direction, dateLocale, categoryLabels } = input;
  const dayText = (value: unknown) => {
    const key = salonDayKey(value);
    if (!key) return "—";
    return formatExpenseDay(dateLocale, key);
  };
  const body = `<div class="wm"><div class="brand">SALONPRO</div></div>
<div class="ref"><span>${escapeHtml(t("expenses.voucherRef"))}: EXP-${escapeHtml(
    item.id,
  )}</span><span>${escapeHtml(dayText(item.created_at || item.expense_date))}</span></div>
<div class="amount"><div class="l">${escapeHtml(
    t("expenses.voucherAmount"),
  )}</div><div class="v">${escapeHtml(printMoney(item.amount))}</div></div>
<table><tbody>
<tr><td>${escapeHtml(t("expenses.fieldTitle").replace(" *", ""))}</td><td>${escapeHtml(
    item.title,
  )}</td></tr>
<tr><td>${escapeHtml(t("expenses.voucherCategory"))}</td><td>${escapeHtml(
    categoryLabel(t, item.category, categoryLabels?.[item.category ?? ""]),
  )}</td></tr>
<tr><td>${escapeHtml(t("expenses.voucherMethod"))}</td><td>${escapeHtml(
    paymentMethodLabel(t, item.payment_method),
  )}</td></tr>
<tr><td>${escapeHtml(t("expenses.voucherDate"))}</td><td>${escapeHtml(
    dayText(item.expense_date),
  )}</td></tr>
<tr><td>${escapeHtml(t("expenses.voucherStatus"))}</td><td>${escapeHtml(
    expenseStatusLabel(t, item.status),
  )}</td></tr>
${
  item.recipient_name
    ? `<tr><td>${escapeHtml(t("expenses.fieldRecipient").replace(/ \*$/, ""))}</td><td>${escapeHtml(
        item.recipient_name,
      )}</td></tr>`
    : ""
}
</tbody></table>`;

  return buildA4Sheet({
    title: `${t("expenses.voucherTitle")} — EXP-${item.id}`,
    body,
    locale,
    direction,
    footer: t("expenses.voucherFooter"),
    extraCss: VOUCHER_CSS,
  });
}

/** Prints the single-expense voucher. */
export function printExpenseVoucher(t: TFunction, input: ExpenseVoucherPrintInput): void {
  printA4Document(buildExpenseVoucherHtml(t, input));
}
