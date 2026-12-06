/**
 * The printable daily close sheet.
 *
 * The project prints through a standalone document in a hidden iframe rather
 * than by printing the live page: the app shell's `<main>` is an
 * `overflow-y-auto` container, so `window.print()` printed only the slice of
 * the report that happened to be on screen.
 *
 * The document itself is assembled by the shared A4 engine (`@/lib/print/a4`),
 * which owns the page shell, the theme values, the HTML escaping, the money
 * formatter and the iframe. This file keeps only what is specific to the
 * daily close report: its KPI row, its two tables and the share-of-day
 * column.
 *
 * Two things follow from the sheet being a copy of the screen:
 *
 *  - its language and its direction are the interface's, not a fixed "ar", so
 *    the paper reads the way the page it was printed from reads;
 *  - every amount carries the salon's currency, because a statement whose
 *    figures have no unit is not a statement.
 */
import type { TFunction } from "i18next";

import { getIntlLocale } from "@/lib/format/locale";
import { longDayLabel, salonTime } from "@/lib/format/salonTime";
import {
  buildA4Sheet,
  escapeHtml,
  printA4Document,
  printMoney,
  printQty,
} from "@/lib/print/a4";

import type { DailySummaryData } from "./types";
import {
  calcDaySales,
  calcNetProfit,
  expenseStatusLabel,
  getShiftDisplayName,
  type ExpenseStatusLabels,
} from "./utils";

export interface DailySummaryPrintOptions {
  /** The interface language ("ar" / "en") — the paper follows the screen. */
  locale: string;
  /** The reading direction of the interface. */
  direction: "rtl" | "ltr";
  /** Fallback name for a shift with no signed user. */
  shiftFallback: (id: number) => string;
  /** The translated expense-status words. */
  statusLabels: ExpenseStatusLabels;
}

/**
 * The rules this document adds on top of the shared sheet.
 *
 * The engine owns the page shell, the theme values, the table rules and the
 * escaping. The close report only has to say which cells carry a number — a
 * currency string keeps its own direction inside an RTL table — and how the
 * KPI row is lettered.
 */
const SHEET_CSS = `
body{font-size:11px}
h2{text-transform:uppercase;letter-spacing:.08em;color:var(--print-muted)}
.stat-label{text-transform:uppercase;letter-spacing:.08em}
.stat-value{font-variant-numeric:tabular-nums}
.money{direction:ltr;unicode-bidi:isolate;text-align:end;font-variant-numeric:tabular-nums;white-space:nowrap}
tr{break-inside:avoid}
`;

/** The printable body of the sheet. */
export function buildDailySummaryPrintHtml(
  t: TFunction,
  data: DailySummaryData,
  options: DailySummaryPrintOptions,
): string {
  // The same figure the screen shows and the share-of-day bars divide by.
  const daySales = calcDaySales(data);
  const net = calcNetProfit(data);
  const shifts = data.shifts || [];
  const expenses = data.expenses || [];

  const title = t("daily.printTitle", { date: longDayLabel(data.date) });
  // The Intl locale decides the digits, so the paper keeps the Latin digits
  // the screen shows instead of Arabic-Indic ones.
  const stamp = t("daily.extractedAt", {
    date: data.summary?.generated_at
      ? new Date(data.summary.generated_at).toLocaleString(
          getIntlLocale(options.locale),
        )
      : new Date().toLocaleString(getIntlLocale(options.locale)),
  });

  const stats: [string, string][] = [
    [t("daily.statRevenue"), printMoney(daySales)],
    [t("daily.statExpenses"), printMoney(data.summary.total_expenses)],
    [t("daily.statNetProfit"), printMoney(net)],
    [t("daily.statInvoices"), printQty(data.summary.invoice_count)],
    [t("daily.statShifts"), printQty(data.summary.shift_count)],
  ];

  const shiftRows = shifts
    .map((shift) => {
      const sales = Number(shift.total_sales || 0);
      const share = daySales > 0 ? (sales / daySales) * 100 : 0;
      return `<tr><td>${escapeHtml(
        getShiftDisplayName(shift, options.shiftFallback(shift.id)),
      )}</td><td class="money">${escapeHtml(
        salonTime(shift.opened_at),
      )}</td><td class="money">${escapeHtml(
        shift.closed_at ? salonTime(shift.closed_at) : "—",
      )}</td><td class="money">${escapeHtml(
        printMoney(sales),
      )}</td><td class="money">${escapeHtml(
        printQty(shift.invoice_count),
      )}</td><td class="money">${escapeHtml(
        `${Math.round(share)}%`,
      )}</td></tr>`;
    })
    .join("");

  const expenseRows = expenses
    .map((expense) => {
      return `<tr><td>${escapeHtml(
        expense.description || t("daily.expenseFallback"),
      )}</td><td>${escapeHtml(
        expense.category || "—",
      )}</td><td>${escapeHtml(
        expense.payment_method || "—",
      )}</td><td>${escapeHtml(
        expenseStatusLabel(expense.status, options.statusLabels),
      )}</td><td class="money">${escapeHtml(
        printMoney(expense.amount),
      )}</td></tr>`;
    })
    .join("");

  const body = `<div class="stats">${stats
    .map(
      ([label, value]) =>
        `<div class="stat"><div class="stat-label">${escapeHtml(
          label,
        )}</div><div class="stat-value" dir="ltr">${escapeHtml(value)}</div></div>`,
    )
    .join("")}</div>

<h2>${escapeHtml(t("daily.shiftsTitle"))}</h2>
<table><thead><tr><th>${escapeHtml(
    t("daily.printColEmployee"),
  )}</th><th>${escapeHtml(t("daily.printColOpen"))}</th><th>${escapeHtml(
    t("daily.printColClose"),
  )}</th><th>${escapeHtml(t("daily.sales"))}</th><th>${escapeHtml(
    t("daily.invoices"),
  )}</th><th>${escapeHtml(t("daily.printColShare"))}</th></tr></thead><tbody>${shiftRows}</tbody><tfoot><tr><td colspan="3">${escapeHtml(
    t("daily.statRevenue"),
  )}</td><td class="money">${escapeHtml(
    printMoney(daySales),
  )}</td><td class="money">${escapeHtml(
    printQty(data.summary.invoice_count),
  )}</td><td class="money">100%</td></tr></tfoot></table>

<h2>${escapeHtml(t("daily.expensesTitle"))}</h2>
<table><thead><tr><th>${escapeHtml(
    t("daily.printColDescription"),
  )}</th><th>${escapeHtml(t("daily.printColCategory"))}</th><th>${escapeHtml(
    t("daily.printColMethod"),
  )}</th><th>${escapeHtml(t("daily.printColStatus"))}</th><th>${escapeHtml(
    t("daily.printColAmount"),
  )}</th></tr></thead><tbody>${expenseRows}</tbody><tfoot><tr><td colspan="4">${escapeHtml(
    t("daily.totalSpent"),
  )}</td><td class="money">${escapeHtml(
    printMoney(data.summary.total_expenses),
  )}</td></tr></tfoot></table>`;

  return buildA4Sheet({
    title,
    meta: `${longDayLabel(data.date)} · ${stamp}${
      data.summary?.currency ? ` · ${data.summary.currency}` : ""
    }`,
    body,
    locale: options.locale,
    direction: options.direction,
    extraCss: SHEET_CSS,
    footer: t("daily.printFooter"),
  });
}

/**
 * Prints the sheet as its own document.
 *
 * The frame is invisible and off-screen: the print dialog is driven against
 * the frame's window, so nothing of the app chrome — and nothing of the
 * scroll container that used to crop the report — reaches the paper.
 */
export function printDailySummary(
  t: TFunction,
  data: DailySummaryData,
  options: DailySummaryPrintOptions,
): void {
  // Let layout settle before invoking print — some engines drop the call
  // when the document has not finished its first paint.
  printA4Document(buildDailySummaryPrintHtml(t, data, options), {
    settleMs: 120,
  });
}

/**
 * The multi-day archive as its own sheet.
 *
 * Printing from the archive tab used to fall through to the single-day
 * sheet (the selected day), so the paper never matched the list on screen.
 * This prints the archive rows the tab actually fetched, oldest first.
 */
export function printDailyArchive(
  t: TFunction,
  rows: DailySummaryData[],
  options: { locale: string; direction: "rtl" | "ltr" },
): void {
  const chronological = [...rows].reverse();
  let totalSales = 0;
  let totalExpenses = 0;
  let totalNet = 0;
  let totalInvoices = 0;
  const bodyRows = chronological
    .map((day) => {
      const sales = calcDaySales(day);
      const net = calcNetProfit(day);
      const expenses = Number(day.summary?.total_expenses || 0);
      totalSales += sales;
      totalExpenses += expenses;
      totalNet += net;
      totalInvoices += Number(day.summary?.invoice_count || 0);
      return `<tr><td>${escapeHtml(longDayLabel(day.date))}</td><td class="money">${escapeHtml(
        printMoney(sales),
      )}</td><td class="money">${escapeHtml(
        printMoney(expenses),
      )}</td><td class="money">${escapeHtml(printMoney(net))}</td><td class="money">${escapeHtml(
        printQty(day.summary?.invoice_count || 0),
      )}</td><td class="money">${escapeHtml(
        printQty(day.shifts?.length || 0),
      )}</td></tr>`;
    })
    .join("");

  const first = chronological[0];
  const last = chronological[chronological.length - 1];
  const body = `<table><thead><tr><th>${escapeHtml(
    t("dailyFeature.cvs.date"),
  )}</th><th>${escapeHtml(t("daily.statRevenue"))}</th><th>${escapeHtml(
    t("daily.statExpenses"),
  )}</th><th>${escapeHtml(t("daily.statNetProfit"))}</th><th>${escapeHtml(
    t("daily.invoices"),
  )}</th><th>${escapeHtml(t("dailyFeature.cvs.shiftCount"))}</th></tr></thead><tbody>${bodyRows}</tbody><tfoot><tr><td>${escapeHtml(
    t("daily.totalSpent"),
  )}</td><td class="money">${escapeHtml(
    printMoney(totalSales),
  )}</td><td class="money">${escapeHtml(
    printMoney(totalExpenses),
  )}</td><td class="money">${escapeHtml(printMoney(totalNet))}</td><td class="money">${escapeHtml(
    printQty(totalInvoices),
  )}</td><td></td></tr></tfoot></table>`;

  printA4Document(
    buildA4Sheet({
      title: t("daily.archiveTitle"),
      meta:
        first && last
          ? `${longDayLabel(first.date)} — ${longDayLabel(last.date)}`
          : "",
      body,
      locale: options.locale,
      direction: options.direction,
      extraCss: SHEET_CSS,
      footer: t("daily.printFooter"),
    }),
    { settleMs: 120 },
  );
}
