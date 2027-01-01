/**
 * Operational reports — shared value types.
 *
 * Every block is computed independently so that one failing source degrades a
 * single panel instead of the whole page. The page renders "unavailable" for a
 * block whose `failures` entry is true, exactly like the owner cockpit does.
 *
 * Naming rule for this feature: a figure says what it measures.
 *  - `income` / `expenses` / `net` are the *operating cash flow*: owner
 *    deposits, withdrawals, and internal transfers are reported separately and
 *    never mixed into them.
 *  - `revenue` is *net sales* (invoice total after discount and tax), while
 *    `grossRevenue` is the sum of the invoice lines before discount.
 */

import type { LucideIcon } from "lucide-react";

export type OpTabId = "overview" | "performance" | "operations" | "ledger" | "customers";
export type OpPresetId = "today" | "week" | "month" | "quarter" | "custom";

export interface OpRange {
  from: string;
  to: string;
}

/** The shareable state of the reports hub (kept in the URL). */
export interface OperationalUrlState {
  range: OpRange;
  preset: OpPresetId;
  tab: OpTabId;
}

export interface OpSummaryMetric {
  icon: LucideIcon;
  label: string;
  value: number | null;
  delta?: number | null;
  percent?: boolean;
  accent: "muted" | "accent" | "success" | "danger" | "warning";
  definition: string;
  series?: number[];
  hint?: string;
  /** Drill-down target tab when the tile is clicked. */
  tab?: OpTabId;
}

/** A cashbox movement, normalised for the ledger. */
export interface LedgerRow {
  id: number | string;
  date: string;
  time: string;
  note: string;
  category: string;
  type: string;
  typeLabelKey: string;
  direction: "in" | "out";
  amount: number;
  method: string;
  methodLabelKey: string;
  referenceNo: string;
  voided: boolean;
}

export interface CashDay {
  date: string;
  label: string;
  income: number;
  expenses: number;
  net: number;
}

export interface NamedAmount {
  key: string;
  labelKey: string;
  /** Pre-translated label, used for the synthetic "other" slice. */
  label?: string;
  value: number;
}

export interface CashSummary {
  /** Operating collections — internal and owner movements excluded. */
  income: number;
  /** Operating payments, net of deleted salary advances. */
  expenses: number;
  net: number;
  marginPct: number;
  /** Owner money that moved through the cashbox, reported but not earned. */
  ownerDeposits: number;
  ownerWithdrawals: number;
  /** Opening balances and settlements — balance movements, not revenue. */
  internalNet: number;
  voidedCount: number;
  voidedValue: number;
  timeline: CashDay[];
  categories: NamedAmount[];
  methods: NamedAmount[];
  rows: LedgerRow[];
  /** True when the range holds more movements than the client fetched. */
  truncated: boolean;
  /** Rows the client actually pulled from the server. */
  fetched: number;
  /** Total movements the server reported for the range. */
  total: number;
}

export interface ServiceRank {
  id: number | null;
  name: string;
  count: number;
  revenue: number;
}

export interface StaffRank {
  id: number | null;
  name: string;
  revenue: number;
  services: number;
  invoices: number;
  commission: number;
  avgTicket: number;
}

export interface InvoiceSummary {
  count: number;
  /** Net sales: the invoice total after discount and tax. */
  revenue: number;
  /** Sum of the invoice lines before discount. */
  grossRevenue: number;
  discount: number;
  tax: number;
  /** Products are reported separately and never counted as services. */
  productCount: number;
  productRevenue: number;
  /** Revenue that cannot be attributed to a performer (products, no barber). */
  unattributedRevenue: number;
  /** `grossRevenue - discount + tax - revenue`; non-zero means the source rows disagree. */
  bridgeDifference: number;
  avgTicket: number;
  customers: number;
  /** Service quantity, not invoice-line count; products excluded. */
  services: number;
  /** Invoices that were voided inside the range — reported, never counted. */
  voided: number;
  voidedValue: number;
  timeline: { date: string; label: string; revenue: number; count: number }[];
  serviceRanking: ServiceRank[];
  staffRanking: StaffRank[];
  paymentMethods: NamedAmount[];
  truncated: boolean;
  /** Invoices the client actually pulled from the server. */
  fetched: number;
  total: number;
}

export interface AppointmentSummary {
  booked: number;
  completed: number;
  cancelled: number;
  noShow: number;
  /** Bookings still waiting to happen or in progress. */
  scheduled: number;
  /** Completed / booked — the share of every booking that was served. */
  completionPct: number;
  /** Completed / (booked - cancelled) — attendance among live bookings. */
  attendancePct: number;
  cancelledPct: number;
  noShowPct: number;
  byHour: { hour: string; count: number }[];
  byStatus: { status: string; count: number }[];
  truncated: boolean;
}

export interface SourceFailures {
  cash: boolean;
  invoices: boolean;
  appointments: boolean;
}

/**
 * Zero-value sections for a degraded source.
 *
 * These lived in the browser-side aggregation module until Phase A/B moved
 * every figure to the server; only the empty shapes survived, because the
 * panels render "unavailable" from the failure flags, not from missing
 * numbers. Keep them next to the types they complete.
 */
export const EMPTY_CASH: CashSummary = {
  income: 0,
  expenses: 0,
  net: 0,
  marginPct: 0,
  ownerDeposits: 0,
  ownerWithdrawals: 0,
  internalNet: 0,
  voidedCount: 0,
  voidedValue: 0,
  timeline: [],
  categories: [],
  methods: [],
  rows: [],
  truncated: false,
  fetched: 0,
  total: 0,
};

export const EMPTY_INVOICES: InvoiceSummary = {
  count: 0,
  revenue: 0,
  grossRevenue: 0,
  discount: 0,
  tax: 0,
  productCount: 0,
  productRevenue: 0,
  unattributedRevenue: 0,
  bridgeDifference: 0,
  avgTicket: 0,
  customers: 0,
  services: 0,
  voided: 0,
  voidedValue: 0,
  timeline: [],
  serviceRanking: [],
  staffRanking: [],
  paymentMethods: [],
  truncated: false,
  fetched: 0,
  total: 0,
};

export const EMPTY_APPOINTMENTS: AppointmentSummary = {
  booked: 0,
  completed: 0,
  cancelled: 0,
  noShow: 0,
  scheduled: 0,
  completionPct: 0,
  attendancePct: 0,
  cancelledPct: 0,
  noShowPct: 0,
  byHour: [],
  byStatus: [],
  truncated: false,
};
