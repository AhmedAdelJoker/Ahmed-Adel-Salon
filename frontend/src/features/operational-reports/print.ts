/**
 * The printable operational report.
 *
 * The project prints through a standalone document in a hidden iframe rather
 * than by printing the live page — the app chrome, the sidebar and the
 * filters are not part of the document, and the layout is sized for A4
 * instead of for a browser window.
 *
 * The document itself is assembled by the shared A4 engine
 * (`@/lib/print/a4`), which owns the page shell, the theme values, the HTML
 * escaping and the iframe. This file keeps only what is specific to the
 * operational report: its tables, its cards, its landscape page rule.
 *
 * This file uses literal colours on purpose: it is a document outside the app
 * CSS scope, and the design-token gate has an allowlist entry for it.
 */
import { toast } from "react-hot-toast";
import type { TFunction } from "i18next";

import { formatCurrency, formatNumber } from "@/lib/core/utils";
import { escapeHtml } from "@/lib/print/a4";
import { buildAndPrintSheet, reportMeta } from "@/lib/reporting/printSheet";

import type {
  AppointmentSummary,
  CashSummary,
  InvoiceSummary,
  SourceFailures,
} from "./types";
import { longDayLabel } from "./utils";

export interface OperationalPrintInput {
  rangeLabel: string;
  compareLabel: string;
  generatedAt: string;
  cash: CashSummary;
  invoices: InvoiceSummary;
  appointments: AppointmentSummary;
  /** The interface language — the paper follows the screen, not a fixed "ar". */
  locale?: string;
  /** The reading direction of the interface. */
  direction?: "rtl" | "ltr";
  /** Failed sources render as em dashes on paper too, never as confident zeros. */
  failures?: SourceFailures;
}

/** The rules this document adds on top of the shared sheet. */
const SHEET_CSS = `
@page{size:A4 landscape;margin:12mm}
body{font-size:11px}
h2{font-size:12px;margin:16px 0 6px;font-weight:900;color:#3f3f46}
.kpis{display:flex;gap:8px;flex-wrap:wrap;margin:10px 0 4px}
.kpi{border:1px solid #e4e4e7;border-radius:8px;padding:7px 10px;min-width:120px;background:#fafafa}
.kpi .l{font-size:9px;font-weight:700;color:#71717a}
.kpi .v{font-size:15px;font-weight:900;font-variant-numeric:tabular-nums;margin-top:2px}
table{width:100%;border-collapse:collapse;margin-top:4px}
th,td{border-bottom:1px solid #e4e4e7;padding:5px 8px;text-align:start}
th{background:#f4f4f5;font-size:9px;font-weight:900;color:#52525b}
tr:nth-child(even){background:#fafafa}
tr{break-inside:avoid}
.num{text-align:end;font-variant-numeric:tabular-nums}
.cols{display:flex;gap:14px;align-items:flex-start}
.cols>div{flex:1;min-width:0}
.defs{margin-top:14px;padding:8px 10px;border:1px solid #e4e4e7;border-radius:8px;font-size:9px;color:#52525b;background:#fafafa}
@media print{body{padding:0}}
`;

/** A value that failed to load is an em dash, on paper as on screen. */
function show(
  value: number | null | undefined,
  failed: boolean,
  formatter: (value: number) => string,
): string {
  if (failed || value === null || value === undefined || !Number.isFinite(value)) return "—";
  return formatter(value);
}

export function printOperationalReport(t: TFunction, input: OperationalPrintInput): void {
  const { cash, invoices, appointments } = input;
  const locale = input.locale ?? "ar";
  const direction = input.direction ?? "rtl";
  const failed = input.failures ?? { cash: false, invoices: false, appointments: false };
  const profit = !failed.cash && !failed.invoices ? invoices.revenue - cash.expenses : null;

  const cashRows = cash.timeline
    .map(
      (day) =>
        `<tr><td>${escapeHtml(longDayLabel(day.date))}</td><td class="num">${escapeHtml(
          show(day.income, failed.cash, formatCurrency),
        )}</td><td class="num">${escapeHtml(
          show(day.expenses, failed.cash, formatCurrency),
        )}</td><td class="num">${escapeHtml(
          show(day.net, failed.cash, formatCurrency),
        )}</td></tr>`,
    )
    .join("");

  const staffRows = invoices.staffRanking
    .map(
      (staff) =>
        `<tr><td>${escapeHtml(staff.name)}</td><td class="num">${escapeHtml(
          formatNumber(staff.services),
        )}</td><td class="num">${escapeHtml(formatNumber(staff.invoices))}</td><td class="num">${escapeHtml(
          formatCurrency(staff.revenue),
        )}</td><td class="num">${escapeHtml(formatCurrency(staff.commission))}</td><td class="num">${escapeHtml(
          formatCurrency(staff.avgTicket),
        )}</td></tr>`,
    )
    .join("");

  const serviceRows = invoices.serviceRanking
    .map(
      (service) =>
        `<tr><td>${escapeHtml(service.name)}</td><td class="num">${escapeHtml(
          formatNumber(service.count),
        )}</td><td class="num">${escapeHtml(formatCurrency(service.revenue))}</td></tr>`,
    )
    .join("");

  const expenseRows = cash.categories
    .filter((category) => category.value > 0)
    .map(
      (category) =>
        `<tr><td>${escapeHtml(t(category.labelKey))}</td><td class="num">${escapeHtml(
          formatCurrency(category.value),
        )}</td><td class="num">${escapeHtml(
          cash.expenses > 0 ? `${Math.round((category.value / cash.expenses) * 100)}%` : "0%",
        )}</td></tr>`,
    )
    .join("");

  const methodRows = cash.methods
    .map(
      (method) =>
        `<tr><td>${escapeHtml(t(method.labelKey))}</td><td class="num">${escapeHtml(
          formatCurrency(method.value),
        )}</td></tr>`,
    )
    .join("");

  const body = `<div class="kpis">
  <div class="kpi"><div class="l">${escapeHtml(t("opRep.stats.income"))}</div><div class="v">${escapeHtml(
    show(cash.income, failed.cash, formatCurrency),
  )}</div></div>
  <div class="kpi"><div class="l">${escapeHtml(t("opRep.stats.expenses"))}</div><div class="v">${escapeHtml(
    show(cash.expenses, failed.cash, formatCurrency),
  )}</div></div>
  <div class="kpi"><div class="l">${escapeHtml(t("opRep.stats.netProfit"))}</div><div class="v">${escapeHtml(
    show(cash.net, failed.cash, formatCurrency),
  )}</div></div>
  <div class="kpi"><div class="l">${escapeHtml(t("opRep.stats.accrualProfit"))}</div><div class="v">${escapeHtml(
    show(profit, failed.cash || failed.invoices, formatCurrency),
  )}</div></div>
  <div class="kpi"><div class="l">${escapeHtml(t("opRep.stats.revenue"))}</div><div class="v">${escapeHtml(
    show(invoices.revenue, failed.invoices, formatCurrency),
  )}</div></div>
  <div class="kpi"><div class="l">${escapeHtml(t("opRep.bridge.discount"))}</div><div class="v">${escapeHtml(
    show(invoices.discount, failed.invoices, formatCurrency),
  )}</div></div>
  <div class="kpi"><div class="l">${escapeHtml(t("opRep.stats.invoices"))}</div><div class="v">${escapeHtml(
    show(invoices.count, failed.invoices, formatNumber),
  )}</div></div>
  <div class="kpi"><div class="l">${escapeHtml(t("opRep.stats.avgTicket"))}</div><div class="v">${escapeHtml(
    show(invoices.avgTicket, failed.invoices, formatCurrency),
  )}</div></div>
  <div class="kpi"><div class="l">${escapeHtml(t("opRep.stats.completion"))}</div><div class="v">${escapeHtml(
    show(appointments.completionPct, failed.appointments, (value) => `${value.toFixed(1)}%`),
  )}</div></div>
</div>

<div class="cols">
  <div>
    <h2>${escapeHtml(t("opRep.print.dailyCashflow"))}</h2>
    <table><thead><tr><th>${escapeHtml(t("opRep.history.thDate"))}</th><th class="num">${escapeHtml(
      t("opRep.cashflow.income"),
    )}</th><th class="num">${escapeHtml(t("opRep.cashflow.expenses"))}</th><th class="num">${escapeHtml(
      t("opRep.print.net"),
    )}</th></tr></thead><tbody>${cashRows}</tbody></table>
  </div>
  <div>
    <h2>${escapeHtml(t("opRep.print.expenseBreakdown"))}</h2>
    <table><thead><tr><th>${escapeHtml(t("opRep.charts.category"))}</th><th class="num">${escapeHtml(
      t("opRep.history.thValue"),
    )}</th><th class="num">%</th></tr></thead><tbody>${expenseRows}</tbody></table>
  </div>
</div>

<h2>${escapeHtml(t("opRep.team.title"))}</h2>
<table><thead><tr><th>${escapeHtml(t("opRep.team.thEmployee"))}</th><th class="num">${escapeHtml(
  t("opRep.team.thServices"),
)}</th><th class="num">${escapeHtml(t("opRep.team.thInvoices"))}</th><th class="num">${escapeHtml(
  t("opRep.team.thRevenue"),
)}</th><th class="num">${escapeHtml(t("opRep.team.thCommission"))}</th><th class="num">${escapeHtml(
  t("opRep.team.thAvgTicket"),
)}</th></tr></thead><tbody>${staffRows}</tbody></table>

<div class="cols">
  <div>
    <h2>${escapeHtml(t("opRep.services.title"))}</h2>
    <table><thead><tr><th>${escapeHtml(t("opRep.print.service"))}</th><th class="num">${escapeHtml(
      t("opRep.print.executions"),
    )}</th><th class="num">${escapeHtml(t("opRep.print.revenue"))}</th></tr></thead><tbody>${serviceRows}</tbody></table>
  </div>
  <div>
    <h2>${escapeHtml(t("opRep.print.paymentMethods"))}</h2>
    <table><thead><tr><th>${escapeHtml(t("opRep.print.method"))}</th><th class="num">${escapeHtml(
      t("opRep.history.thValue"),
    )}</th></tr></thead><tbody>${methodRows}</tbody></table>
  </div>
</div>

<div class="defs">
  <b>${escapeHtml(t("opRep.definitions.title"))}</b> — ${escapeHtml(t("opRep.print.definitions"))}
</div>`;

  const result = buildAndPrintSheet({
    header: t("opRep.print.header"),
    title: t("opRep.print.title"),
    meta: reportMeta([input.rangeLabel, t("opRep.print.compare", { range: input.compareLabel }), input.generatedAt]),
    body,
    locale,
    direction,
    extraCss: SHEET_CSS,
    footer: t("opRep.print.footer"),
  });
  if (!result.ok) toast.error(t("opRep.print.failed"));
}
