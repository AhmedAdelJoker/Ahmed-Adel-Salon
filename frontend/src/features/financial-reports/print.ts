/**
 * The printable financial report.
 *
 * The project prints through a standalone document in a hidden iframe rather
 * than by printing the live page — the app chrome, the sidebar and the
 * filters are not part of the document, and the layout is sized for A4
 * instead of for a browser window. Printing the live page here printed the
 * whole shell (navigation, header, filter bar) around the report.
 *
 * The document itself is assembled by the shared A4 engine
 * (`@/lib/print/a4`), which owns the page shell, the theme values, the HTML
 * escaping and the iframe. This file keeps only what is specific to the
 * financial report: its tables, its cards and its rules.
 *
 * This file uses literal colours on purpose: it is a document outside the app
 * CSS scope, and the design-token gate has an allowlist entry for it.
 */
import { toast } from "react-hot-toast";
import type { TFunction } from "i18next";

import { formatCurrency, formatNumber } from "@/lib/core/utils";
import { escapeHtml } from "@/lib/print/a4";
import { buildAndPrintSheet, reportMeta } from "@/lib/reporting/printSheet";
import type { FinancialsState } from "@/types/reports";

import { paymentLabel } from "./utils";

export interface FinancialPrintInput {
  financials: FinancialsState;
  rangeLabel: string;
  compareLabel: string;
  generatedAt: string;
  /** The interface language — the paper follows the screen, not a fixed "ar". */
  locale?: string;
  /** The reading direction of the interface. */
  direction?: "rtl" | "ltr";
}

/** Signed percentage, e.g. "+12.4%" / "-3.1%". Zero carries no sign. */
function signedPct(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  if (value === 0) return "0.0%";
  return `${value > 0 ? "+" : ""}${value.toFixed(1)}%`;
}

/** The rules this document adds on top of the shared sheet. */
const SHEET_CSS = `
body{font-size:11px}
h2{font-size:11px;margin:14px 0 6px;text-transform:uppercase;letter-spacing:.08em;color:#3f3f46}
.kpis{display:flex;gap:8px;flex-wrap:wrap;margin:10px 0 4px}
.kpi{border:1px solid #e4e4e7;border-radius:8px;padding:7px 10px;min-width:118px;background:#fafafa}
.kpi .l{font-size:9px;text-transform:uppercase;letter-spacing:.1em;color:#71717a}
.kpi .v{font-size:15px;font-weight:900;font-variant-numeric:tabular-nums;margin-top:2px;direction:ltr;text-align:start}
.kpi .d{font-size:9px;font-weight:800;color:#52525b;margin-top:2px}
table{width:100%;border-collapse:collapse;margin-top:4px}
th,td{border-bottom:1px solid #e4e4e7;padding:5px 8px;text-align:start}
th{background:#f4f4f5;font-size:9px;text-transform:uppercase;letter-spacing:.1em;color:#52525b}
tr:nth-child(even){background:#fafafa}
tr{break-inside:avoid}
.num{text-align:left;font-variant-numeric:tabular-nums;direction:ltr}
.cols{display:flex;gap:14px;align-items:flex-start}
.cols>div{flex:1;min-width:0}
@media print{body{padding:0}}
`;

export function printFinancialReport(t: TFunction, input: FinancialPrintInput): void {
  const {
    financials,
    rangeLabel,
    compareLabel,
    generatedAt,
    locale = "ar",
    direction = "rtl",
  } = input;

  const dailyRows = financials.dailyTrends
    .map(
      (point) =>
        `<tr><td>${escapeHtml(point.date)}${
          point.isBucket && point.rangeEnd ? ` → ${escapeHtml(point.rangeEnd)}` : ""
        }</td><td class="num">${escapeHtml(formatCurrency(point.rev))}</td><td class="num">${escapeHtml(
          formatCurrency(point.exp),
        )}</td><td class="num">${escapeHtml(formatCurrency(point.net))}</td></tr>`,
    )
    .join("");

  const expenseRows = financials.expenseCategories
    .map(
      (category) =>
        `<tr><td>${escapeHtml(category.labelAr || category.name)}</td><td class="num">${escapeHtml(
          formatCurrency(category.value),
        )}</td><td class="num">${escapeHtml(
          financials.expenses > 0 ? `${Math.round((category.value / financials.expenses) * 100)}%` : "0%",
        )}</td></tr>`,
    )
    .join("");

  // Shares are of what was actually collected (the payment rows sum to
  // `collected`, which can lag charged revenue when invoices are unpaid).
  const paymentBase = financials.collected > 0 ? financials.collected : financials.revenue;
  const paymentRows = financials.payments
    .map(
      (payment) =>
        `<tr><td>${escapeHtml(paymentLabel(payment.name, t))}</td><td class="num">${escapeHtml(
          formatCurrency(payment.value),
        )}</td><td class="num">${escapeHtml(
          paymentBase > 0 ? `${Math.round((payment.value / paymentBase) * 100)}%` : "0%",
        )}</td></tr>`,
    )
    .join("");

  const growthRows = [
    `<tr><td>${escapeHtml(t("finRep.print.chargedRevenue"))}</td><td class="num">${escapeHtml(
      formatCurrency(financials.revenue),
    )}</td><td class="num">${escapeHtml(signedPct(financials.growth.revenue))}</td></tr>`,
    `<tr><td>${escapeHtml(t("finRep.print.netRevenue"))}</td><td class="num">${escapeHtml(
      formatCurrency(financials.netRevenue),
    )}</td><td class="num">${escapeHtml(signedPct(financials.growth.netRevenue ?? financials.growth.revenue))}</td></tr>`,
    `<tr><td>${escapeHtml(t("finRep.print.expenses"))}</td><td class="num">${escapeHtml(
      formatCurrency(financials.expenses),
    )}</td><td class="num">${escapeHtml(signedPct(financials.growth.expenses))}</td></tr>`,
    `<tr><td>${escapeHtml(t("finRep.print.net"))}</td><td class="num">${escapeHtml(
      formatCurrency(financials.operatingNet),
    )}</td><td class="num">${escapeHtml(signedPct(financials.growth.operatingNet ?? financials.growth.net))}</td></tr>`,
    `<tr><td>${escapeHtml(t("finRep.print.margin"))}</td><td class="num">${escapeHtml(
      `${financials.margin.toFixed(1)}%`,
    )}</td><td class="num">${escapeHtml(signedPct(financials.growth.marginDelta))}</td></tr>`,
  ].join("");

  const body = `<div class="kpis">
  <div class="kpi"><div class="l">${escapeHtml(t("finRep.print.chargedRevenue"))}</div><div class="v">${escapeHtml(
    formatCurrency(financials.revenue),
  )}</div><div class="d">${escapeHtml(signedPct(financials.growth.revenue))}</div></div>
  <div class="kpi"><div class="l">${escapeHtml(t("finRep.print.netRevenue"))}</div><div class="v">${escapeHtml(
    formatCurrency(financials.netRevenue),
  )}</div><div class="d">${escapeHtml(t("finRep.print.taxNote", { tax: formatCurrency(financials.taxAmount) }))}</div></div>
  <div class="kpi"><div class="l">${escapeHtml(t("finRep.print.expenses"))}</div><div class="v">${escapeHtml(
    formatCurrency(financials.expenses),
  )}</div><div class="d">${escapeHtml(signedPct(financials.growth.expenses))}</div></div>
  <div class="kpi"><div class="l">${escapeHtml(t("finRep.print.net"))}</div><div class="v">${escapeHtml(
    formatCurrency(financials.operatingNet),
  )}</div><div class="d">${escapeHtml(signedPct(financials.growth.operatingNet ?? financials.growth.net))}</div></div>
  <div class="kpi"><div class="l">${escapeHtml(t("finRep.print.margin"))}</div><div class="v">${escapeHtml(
    `${financials.margin.toFixed(1)}%`,
  )}</div><div class="d">${escapeHtml(signedPct(financials.growth.marginDelta))}</div></div>
  <div class="kpi"><div class="l">${escapeHtml(t("finRep.print.invoiceCount"))}</div><div class="v">${escapeHtml(
    formatNumber(financials.invoiceCount),
  )}</div><div class="d">${escapeHtml(t("finRep.print.avgTicket"))} ${escapeHtml(
    formatCurrency(financials.avgTicket),
  )}</div></div>
  <div class="kpi"><div class="l">${escapeHtml(t("finRep.print.expenseCount"))}</div><div class="v">${escapeHtml(
    formatNumber(financials.expenseCount),
  )}</div><div class="d">${escapeHtml(t("finRep.print.expenseRatio"))} ${escapeHtml(
    `${financials.expenseRatio.toFixed(1)}%`,
  )}</div></div>
</div>

<h2>${escapeHtml(t("finRep.print.comparison"))}</h2>
<table><thead><tr><th>${escapeHtml(t("finRep.print.indicator"))}</th><th class="num">${escapeHtml(
  t("finRep.print.currentPeriod"),
)}</th><th class="num">${escapeHtml(t("finRep.print.change"))}</th></tr></thead><tbody>${growthRows}</tbody></table>

<div class="cols">
  <div>
    <h2>${escapeHtml(t("finRep.print.daily"))}</h2>
    <table><thead><tr><th>${escapeHtml(t("finRep.print.thDate"))}</th><th class="num">${escapeHtml(
      t("finRep.print.revenue"),
    )}</th><th class="num">${escapeHtml(t("finRep.print.expenses"))}</th><th class="num">${escapeHtml(
      t("finRep.print.dailyNet"),
    )}</th></tr></thead><tbody>${dailyRows}</tbody></table>
  </div>
  <div>
    <h2>${escapeHtml(t("finRep.print.expenseBreakdown"))}</h2>
    <table><thead><tr><th>${escapeHtml(t("finRep.print.thCategory"))}</th><th class="num">${escapeHtml(
      t("finRep.print.thValue"),
    )}</th><th class="num">%</th></tr></thead><tbody>${expenseRows}</tbody></table>

    <h2>${escapeHtml(t("finRep.print.collection"))}</h2>
    <table><thead><tr><th>${escapeHtml(t("finRep.print.thMethod"))}</th><th class="num">${escapeHtml(
      t("finRep.print.thValue"),
    )}</th><th class="num">%</th></tr></thead><tbody>${paymentRows}</tbody></table>
  </div>
</div>`;

  const result = buildAndPrintSheet({
    header: "SALONPRO — FINANCE",
    title: t("finRep.print.title"),
    meta: reportMeta([rangeLabel, t("finRep.print.compare", { range: compareLabel }), generatedAt]),
    body,
    locale,
    direction,
    extraCss: SHEET_CSS,
    footer: t("finRep.print.footer"),
  });
  if (!result.ok) toast.error(t("finRep.print.failed"));
}
