/**
 * Financial reports domain types (moved from pages/owner/FinancialReports.tsx).
 */

/** Generic row type for API responses that may contain any fields. */
export type RawRow = Record<string, any>;
export interface PaymentSlice {
  name: string;
  value: number;
}

export interface TrendPoint {
  name: string;
  date: string;
  label: string;
  rev: number;
  exp: number;
  net: number;
  /** True when this point aggregates several days (ranges > 45 days are bucketed weekly). */
  isBucket?: boolean;
  /** Inclusive end date (YYYY-MM-DD) when isBucket is true. */
  rangeEnd?: string;
}

export interface ExpenseSlice {
  name: string;
  /** Raw category key from the server (drill-down filters on this, not the label). */
  rawName?: string;
  value: number;
  count?: number;
  labelAr?: string;
}

export interface GrowthDelta {
  /** % change vs previous equal-length period, null when no baseline. */
  revenue: number | null;
  /** Ex-VAT earned revenue growth (preferred basis when present). */
  netRevenue?: number | null;
  expenses: number | null;
  net: number | null;
  /** Operating (ex-VAT) result growth. */
  operatingNet?: number | null;
  /** Margin change in percentage points, null when no baseline. */
  marginDelta: number | null;
}

export interface DateRange {
  from: string;
  to: string;
}

export interface FinancialsState {
  /** Customer-charged total (VAT-inclusive `Invoice.total_amount`) — legacy basis. */
  revenue: number;
  /** Earned revenue ex-VAT: the salon's income before expenses. */
  netRevenue: number;
  /** Operating result: netRevenue − approved expenses. Margin runs on this. */
  operatingNet: number;
  grossSales: number;
  discounts: number;
  taxAmount: number;
  serviceCharge: number;
  /** Received against this period's invoices (payment rows, invoice fallback). */
  collected: number;
  outstanding: number;
  collectionRate: number;
  expenses: number;
  /** Approved-pending expenses disclosed beside the headline, never in it. */
  pendingExpenses: number;
  pendingExpenseCount: number;
  netProfit: number;
  margin: number;
  /** Sample quality from the server ({points, activeDays} of the series). */
  sampleDays: number;
  activeDays: number;
  payments: PaymentSlice[];
  expenseCategories: ExpenseSlice[];
  dailyTrends: TrendPoint[];
  prevDailyTrends: TrendPoint[];
  invoiceCount: number;
  expenseCount: number;
  avgTicket: number;
  expenseRatio: number;
  bestDay?: TrendPoint | null;
  growth: GrowthDelta;
  prevRange: DateRange | null;
  /** Server-side total invoices (may exceed fetched rows). */
  totalInvoices: number;
  /** True when rows were capped for performance. */
  truncated: boolean;
  /** Full invoice rows for drill-down (last fetch). */
  invoiceRows: RawRow[];
  /** Full expense rows for drill-down (last fetch). */
  expenseRows: RawRow[];
}
