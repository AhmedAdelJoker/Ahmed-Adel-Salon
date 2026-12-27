import type { Money } from "@/features/invoices/utils/invoice";

export type ArchiveMonthStatus = "open" | "partial" | "locked";

export interface ArchiveMonth {
  key: string;
  label: string;
  label_ar: string;
  year: number;
  month: number;
  invoice_count: number;
  draft_count: number;
  /** فواتير أُلغيت أو أُقفلت منفردة — ليست قفل الشهر. */
  voided_count: number;
  total_amount: Money;
  paid_count: number;
  /** الشهر مقفل في جدول `month_closures` (مصدر الحقيقة الوحيد). */
  is_locked: boolean;
  locked_at: string | null;
  reopen_deadline: string | null;
  reopen_allowed: boolean;
  status: ArchiveMonthStatus;
  change_percent: number | null;
}

export interface ArchiveSummary {
  totalRevenue: Money;
  totalInvoices: number;
  totalDrafts: number;
  totalVoidedInvoices: number;
  lockedMonths: number;
  partialMonths: number;
  avg: Money;
  avgInvoice: Money;
  voidRate: number;
  best: ArchiveMonth;
}

export interface ArchiveComparison {
  current: ArchiveMonth;
  previous: ArchiveMonth;
  diff: Money;
  pct: number | null;
  invDiff: number;
}

export interface MonthInvoice {
  id: string | number;
  invoice_no: string;
  customer_name: string;
  barber_name: string;
  created_at: string;
  payment_method: string;
  total_amount: Money;
  subtotal_amount?: Money;
  discount_amount?: Money;
  is_voided?: boolean;
  status?: string;
  items?: unknown[];
  [key: string]: unknown;
}

export interface MonthInvoicePage {
  items: MonthInvoice[];
  total: number;
}

/**
 * F-09: invoice status filter inside one archived month. Server mapping on
 * GET /invoices: "voided" → `status=voided` (is_voided=true); "final" → any
 * other non-empty status value (the server treats it as non-voided);
 * "all" → the parameter is omitted.
 */
export type MonthInvoiceStatusFilter = "all" | "final" | "voided";

/**
 * F-09: per-month invoice filter state. Dates are "YYYY-MM-DD" or "" (unset).
 * Clamped to the month boundaries client-side before being sent.
 */
export interface MonthInvoiceFilterState {
  status: MonthInvoiceStatusFilter;
  q: string;
  fromDate: string;
  toDate: string;
}
