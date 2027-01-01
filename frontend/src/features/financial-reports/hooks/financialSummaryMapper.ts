/**
 * Server-response mapping for /reports/financial-summary.
 * One scope on the server, one mapper here — no client-side sums.
 */
import type { ExpenseSlice, FinancialsState, TrendPoint } from "@/types/reports";

export interface SummaryPayload {
  range: { from: string; to: string };
  previous: { from: string; to: string } | null;
  totals: {
    revenue: number;
    expenses: number;
    net: number;
    margin: number;
    invoice_count: number;
    expense_count: number;
    avg_ticket: number;
    expense_ratio: number;
    /* Decomposed money truth (2026-12 rebuild). Optional so older
       cached/mocked payloads still map — callers fall back to legacy bases. */
    gross_sales?: number;
    discounts?: number;
    tax_amount?: number;
    service_charge?: number;
    net_revenue?: number;
    operating_net?: number;
    collected?: number;
    outstanding?: number;
    collection_rate?: number;
    pending_expenses?: number;
    pending_expense_count?: number;
  };
  quality?: { sample_days?: number; active_days?: number };
  growth: {
    revenue: number | null;
    net_revenue?: number | null;
    expenses: number | null;
    net: number | null;
    operating_net?: number | null;
    margin_delta: number | null;
  };
  previous_totals: Record<string, number> | null;
  series: Array<{ date: string; label: string; revenue: number; expenses: number; net: number }>;
  previous_series: Array<{ date: string; label: string; revenue: number; expenses: number; net: number }> | null;
  payments: Array<{ method: string; amount: number; count: number; share: number }>;
  categories: Array<{ name: string; label_ar: string | null; amount: number; count: number; share: number }>;
  best_day: { date: string; label: string; revenue: number; expenses: number; net: number } | null;
}

export const EMPTY_SUMMARY: SummaryPayload = {
  range: { from: "", to: "" },
  previous: null,
  totals: { revenue: 0, expenses: 0, net: 0, margin: 0, invoice_count: 0, expense_count: 0, avg_ticket: 0, expense_ratio: 0 },
  growth: { revenue: null, expenses: null, net: null, margin_delta: null },
  previous_totals: null,
  series: [],
  previous_series: null,
  payments: [],
  categories: [],
  best_day: null,
};

export function safeNum(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

/** Signed number for the trend chip (the chip appends the % sign itself). */
export function formatSignedPct(v: number): string {
  const sign = v > 0 ? "+" : v < 0 ? "-" : "";
  return `${sign}${Math.abs(v).toFixed(1)}`;
}

function toPoint(row: SummaryPayload["series"][number]): TrendPoint {
  return {
    name: row.label,
    date: row.date,
    label: row.label,
    rev: safeNum(row.revenue),
    exp: safeNum(row.expenses),
    net: safeNum(row.net),
  };
}

export function toFinancials(summary: SummaryPayload): FinancialsState {
  const t = summary.totals;
  const payments = summary.payments.map((p) => ({ name: p.method, value: safeNum(p.amount) }));
  const categories: ExpenseSlice[] = summary.categories
    .filter((c) => safeNum(c.amount) > 0)
    .map((c) => ({
      name: c.label_ar || c.name,
      rawName: c.name,
      value: safeNum(c.amount),
      count: safeNum(c.count),
      labelAr: c.label_ar || c.name,
    }));
  const revenue = safeNum(t.revenue);
  // Fallbacks keep an older payload (or a test double) fully readable:
  // without the decomposition the page shows the legacy bases and simply
  // has no tax/collected split to disclose.
  const netRevenue = t.net_revenue !== undefined ? safeNum(t.net_revenue) : revenue - safeNum(t.tax_amount);
  const operatingNet = t.operating_net !== undefined ? safeNum(t.operating_net) : safeNum(t.net);
  const series = summary.series.map(toPoint);
  return {
    revenue,
    netRevenue,
    operatingNet,
    grossSales: safeNum(t.gross_sales),
    discounts: safeNum(t.discounts),
    taxAmount: safeNum(t.tax_amount),
    serviceCharge: safeNum(t.service_charge),
    collected: t.collected !== undefined ? safeNum(t.collected) : revenue,
    outstanding: safeNum(t.outstanding),
    collectionRate: t.collection_rate !== undefined ? safeNum(t.collection_rate) : revenue > 0 ? 100 : 0,
    expenses: safeNum(t.expenses),
    pendingExpenses: safeNum(t.pending_expenses),
    pendingExpenseCount: safeNum(t.pending_expense_count),
    netProfit: safeNum(t.net),
    margin: safeNum(t.margin),
    sampleDays: safeNum(summary.quality?.sample_days) || series.length,
    activeDays: safeNum(summary.quality?.active_days) || series.filter((p) => p.rev > 0).length,
    payments,
    expenseCategories: categories,
    dailyTrends: summary.series.map(toPoint),
    prevDailyTrends: (summary.previous_series || []).map(toPoint),
    invoiceCount: safeNum(t.invoice_count),
    expenseCount: safeNum(t.expense_count),
    avgTicket: safeNum(t.avg_ticket),
    expenseRatio: safeNum(t.expense_ratio),
    bestDay: summary.best_day ? toPoint(summary.best_day) : null,
    growth: {
      revenue: summary.growth.revenue,
      netRevenue: summary.growth.net_revenue ?? summary.growth.revenue,
      expenses: summary.growth.expenses,
      net: summary.growth.net,
      operatingNet: summary.growth.operating_net ?? summary.growth.net,
      marginDelta: summary.growth.margin_delta,
    },
    prevRange: summary.previous,
    totalInvoices: safeNum(t.invoice_count),
    // SQL aggregates cover every row: no browser-side cap, nothing truncated.
    truncated: false,
    invoiceRows: [],
    expenseRows: [],
  };
}
