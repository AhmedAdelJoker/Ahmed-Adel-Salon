/**
 * Expenses domain types (moved from pages/owner/Expenses.tsx).
 */
export interface ExpenseCreator {
  id?: number | string;
  username?: string;
  full_name?: string;
  role?: string;
  profile_image_url?: string;
}

export interface ExpenseRecord {
  id?: number | string;
  title?: string;
  description?: string;
  amount?: number | string;
  category?: string;
  payment_method?: string;
  expense_date?: string;
  status?: string;
  invoice_image_url?: string;
  recipient_name?: string;
  reference_type?: string | null;
  reference_id?: number | string | null;
  internal_notes?: string | null;
  created_by_user_id?: number | string | null;
  created_by?: ExpenseCreator | null;
  created_by_user?: ExpenseCreator | null;
  created_at?: string;
  updated_at?: string;
  [key: string]: unknown;
}

export interface ExpenseCategorySlice {
  name: string;
  /** Arabic label provided by the backend (`expense_label_ar`). */
  label_ar?: string | null;
  value: number;
}

export interface ExpensePaymentSlice {
  method: string;
  amount: number;
  count: number;
}

export interface ExpenseTrendPoint {
  /** "YYYY-MM" */
  month: string;
  total: number;
  count: number;
}

/**
 * Real `/expenses/summary` payload. Money totals are approved-only; pending
 * is reported separately via pending_total/pending_count. `status_breakdown`
 * is the only field that includes rejected/pending amounts.
 */
export interface ExpenseSummary {
  total_amount: number;
  count: number;
  categories: ExpenseCategorySlice[];
  payment_breakdown: ExpensePaymentSlice[];
  pending_total: number;
  pending_count: number;
  today_total: number;
  month_total: number;
  year_total: number;
  top_category?: string | null;
  top_category_ar?: string | null;
  top_amount: number;
  status_breakdown: Record<string, { amount: number; count: number }>;
}

export interface ExpenseFormData {
  title: string;
  description: string;
  amount: string;
  category: string;
  payment_method: string;
  expense_date: string;
  status: string;
  invoice_image_url: string;
  recipient_name: string;
  reference_type: string;
  reference_id: string;
  internal_notes: string;
}

export type ExpenseEditStatus =
  | "pending_manager"
  | "pending_owner"
  | "pending"
  | "processing"
  | "approved"
  | "rejected";

export interface ExpenseEditRequest {
  id: number | string;
  expense_id: number;
  expense_title: string | null;
  reason: string;
  notes: string | null;
  old_values: Record<string, unknown>;
  requested_values: Record<string, unknown>;
  status: ExpenseEditStatus;
  requested_by_user_id: number | string;
  requested_by_name: string | null;
  requested_by_role: string | null;
  manager_reviewed_by_user_id?: number | string | null;
  manager_reviewed_by_name?: string | null;
  manager_reviewed_at?: string | null;
  manager_decision_note?: string | null;
  approved_by_user_id?: number | string | null;
  approved_by_name?: string | null;
  decision_note: string | null;
  created_at: string;
  reviewed_at: string | null;
}

export interface LockedExpenseMonth {
  year: number;
  month: number;
  key: string;
  closed_at?: string | null;
  closed_by_user_id?: number | null;
  closed_by_name?: string | null;
  reopen_deadline?: string | null;
  reopen_allowed?: boolean;
  invoice_count?: number;
  total_amount?: number;
}

export interface ExpenseCreatorOption {
  id: number;
  name: string;
  username: string;
  role: string;
  expense_count: number;
}

export interface ExpenseAnalyticsPeriod {
  key: string;
  start: string;
  end: string;
  amount: number;
  count: number;
  complete?: boolean;
  days?: number;
}

export interface ExpenseAnalyticsComparison extends ExpenseAnalyticsPeriod {
  current_period: ExpenseAnalyticsPeriod;
  change_amount: number;
  change_percent: number | null;
  comparable_days: number;
}

export interface ExpenseMonthlyAnalytics {
  month: string;
  as_of: string;
  days_elapsed: number;
  complete: boolean;
  current: ExpenseAnalyticsPeriod;
  comparisons: Record<"mom" | "qoq" | "yoy", ExpenseAnalyticsComparison>;
}

/** One period's own figure (a month, a quarter or a year). */
export interface ExpensePeriodStats {
  key: string;
  start: string;
  end: string;
  amount: number;
  count: number;
}

/** A period compared with an equivalent earlier window. */
export interface ExpensePeriodComparison extends ExpensePeriodStats {
  current_period: ExpensePeriodStats;
  change_amount: number;
  change_percent: number | null;
  comparable_days: number;
}

/** One calendar month inside the year view. */
export interface ExpenseYearMonthRow {
  key: string;
  start: string;
  end: string;
  amount: number;
  count: number;
  previous_year_amount: number | null;
  previous_year_count: number | null;
  change_percent: number | null;
  future: boolean;
  complete: boolean;
}

/** A self-contained view: current period + previous period + last year. */
export interface ExpensePeriodView {
  kind: "month" | "quarter" | "year";
  key: string;
  start: string;
  end: string;
  as_of: string;
  complete: boolean;
  days: number;
  current: ExpensePeriodStats;
  previous: ExpensePeriodComparison;
  year_ago: ExpensePeriodComparison;
  months?: ExpenseYearMonthRow[];
}

/** `/expenses/analytics/period` payload. */
export interface ExpensePeriodAnalytics {
  month: string;
  as_of: string;
  month_view: ExpensePeriodView;
  quarter_view: ExpensePeriodView;
  year_view: ExpensePeriodView;
}

export interface ExpenseHistoryRequest {
  id: number;
  status: ExpenseEditStatus;
  reason: string;
  notes: string | null;
  old_values: Record<string, unknown>;
  requested_values: Record<string, unknown>;
  requested_by_name: string | null;
  requested_by_role: string | null;
  created_at: string;
  manager_reviewed_by_name: string | null;
  manager_reviewed_at: string | null;
  manager_decision_note: string | null;
  approved_by_name: string | null;
  reviewed_at: string | null;
  decision_note: string | null;
}

export interface ExpenseHistoryEvent {
  id: string;
  action: string;
  entity_type: string;
  entity_id: number | null;
  actor_name: string | null;
  actor_role: string | null;
  at: string;
  details: Record<string, unknown> | string | null;
}

export interface ExpenseHistory {
  expense_id: number;
  month_locked: boolean;
  requests: ExpenseHistoryRequest[];
  events: ExpenseHistoryEvent[];
}

export interface ExpenseExportColumn {
  key: string;
  label: string;
}
