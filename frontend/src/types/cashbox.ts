/**
 * Cashbox domain types — strict, professional. خزنة المحل المركزية (كاش + غير كاش)
 */

export type CashDirection = "in" | "out";
export type CashPaymentMethod = "cash" | "card" | "bank_transfer" | "wallet";
export type CashTransactionType =
  | "invoice_payment"
  | "expense_payment"
  | "manual_deposit"
  | "manual_withdraw"
  | "opening_balance"
  | "closing_balance"
  | "refund"
  | "payroll_payment"
  | "salary_advance"
  | string;

export interface CashboxSummary {
  total_in: number;
  total_out: number;
  cash_balance: number;
  today_sales: number;
  today_expenses: number;
  today_net: number;
  // فصل الكاش عن غير الكاش
  cash_in: number;
  cash_out: number;
  cash_balance_detail: number;
  non_cash_in: number;
  non_cash_out: number;
  non_cash_balance: number;
  cash_today_sales: number;
  cash_today_expenses: number;
  cash_today_net: number;
  non_cash_today_sales: number;
  non_cash_today_expenses: number;
  non_cash_today_net: number;
  drawer_balance: number;
  drawer_open_shifts: number;
  by_payment_method: Record<string, number>;
  // المدة (يوم/أسبوع/شهر/سنة) — حساب شخصي + تقرير حركة
  period_label: string;
  period_start: string | null;
  period_end: string | null;
  period_in: number;
  period_out: number;
  period_net: number;
  period_cash_in: number;
  period_cash_out: number;
  period_cash_net: number;
  period_non_cash_in: number;
  period_non_cash_out: number;
  period_non_cash_net: number;
}

export interface VaultUserBrief {
  id: number;
  username?: string | null;
  full_name?: string | null;
  role?: string | null;
  profile_image_url?: string | null;
}

export interface Transaction {
  id: number;
  transaction_no: string | null;
  reference_no: string | null;
  reference_type?: string | null;
  reference_id?: number | null;
  type: CashTransactionType;
  notes: string | null;
  payment_method: CashPaymentMethod | string | null;
  direction: CashDirection;
  is_voided: boolean | number;
  transaction_date: string;
  created_at: string;
  amount: number;
  balance_after: number | null;
  created_by_user_id?: number | null;
  user_id?: number | null;
  created_by_user?: VaultUserBrief | null;
  user?: VaultUserBrief | null;
  recipient_name?: string | null;
  void_reason?: string | null;
  voided_at?: string | null;
  voided_by?: number | null;
  voided_by_user?: VaultUserBrief | null;
}

export interface CashboxTrendPoint {
  date: string;
  label: string;
  in: number;
  out: number;
  net: number;
  cash_in?: number;
  non_cash_in?: number;
}

export interface CashboxTypeBreakdown {
  type: string;
  value: number;
}

export interface PaymentMethodBreakdown {
  method: string;
  value: number;
}

export interface CashboxStats {
  summary: CashboxSummary;
  trend: CashboxTrendPoint[];
  breakdown: CashboxTypeBreakdown[];
  by_method?: PaymentMethodBreakdown[];
  drawer?: { balance: number; open_shifts: number; expected_cash?: number | null; opening_cash?: number | null };
}

export interface CashboxInsightsPoint {
  day: string;
  net: number;
  moves_in: number;
  moves_out: number;
}

export interface CashboxInsightsOutflow {
  id: number;
  amount: number;
  type: string;
  notes: string | null;
  created_at: string | null;
}

export interface CashboxInsightsTypeRow {
  type: string;
  value: number;
}

export interface CashboxAnomaly {
  kind: "possible_duplicate" | "large_manual_withdraw" | "repeated_voids" | string;
  severity: "warning" | "danger" | string;
  amount?: number | null;
  count?: number | null;
  actor_user_id?: number | null;
  actor_name?: string | null;
  day?: string | null;
  occurred_at?: string | null;
  window_seconds?: number | null;
  transaction_ids: number[];
  transaction_nos: string[];
}

export interface CashboxInsights {
  days: number;
  total_in: number;
  total_out: number;
  net: number;
  moves_in: number;
  moves_out: number;
  active_days: number;
  avg_daily_net: number;
  best_day: CashboxInsightsPoint | null;
  worst_day: CashboxInsightsPoint | null;
  largest_outflow: CashboxInsightsOutflow | null;
  top_expense_types: CashboxInsightsTypeRow[];
  series: CashboxInsightsPoint[];
  anomalies: CashboxAnomaly[];
}

export interface CashboxBalanceResponse {
  balance: number;
  cash_balance: number;
  non_cash_balance: number;
  filtered_balance: number;
}

export interface CashboxListParams {
  q?: string;
  search?: string;
  direction?: CashDirection | "all";
  type?: string;
  payment_method?: string;
  is_voided?: boolean;
  from_date?: string;
  to_date?: string;
  limit?: number;
  offset?: number;
  page?: number;
}

export interface CashboxMonthDay {
  date: string;
  day: number;
  in: number;
  out: number;
  net: number;
  count: number;
}

export interface CashboxMonthTypeRow {
  type: string;
  value: number;
  count: number;
}

export interface CashboxMonthMethodRow {
  method: string;
  value: number;
  count: number;
}

export interface CashboxMonthClosure {
  id: number;
  year: number;
  month: number;
  opening_balance: number;
  total_in: number;
  total_out: number;
  closing_balance: number;
  cash_in: number;
  cash_out: number;
  non_cash_in: number;
  non_cash_out: number;
  transaction_count: number;
  notes: string | null;
  approved_at: string | null;
  approved_by_user_id: number | null;
  approved_by_name: string | null;
  snapshot: {
    days: CashboxMonthDay[];
    breakdown_in: CashboxMonthTypeRow[];
    breakdown_out: CashboxMonthTypeRow[];
    by_method_in: CashboxMonthMethodRow[];
    by_method_out: CashboxMonthMethodRow[];
  } | null;
}

export interface CashboxMonthVariance {
  total_in: number;
  total_out: number;
  net: number;
  closing_balance: number;
}

export interface CashboxMonthReport {
  year: number;
  month: number;
  start_date: string;
  end_date: string;
  is_current_month: boolean;
  is_future_month: boolean;
  can_approve: boolean;
  approved: boolean;
  opening_balance: number;
  total_in: number;
  total_out: number;
  net: number;
  closing_balance: number;
  cash_in: number;
  cash_out: number;
  cash_balance: number;
  non_cash_in: number;
  non_cash_out: number;
  non_cash_balance: number;
  transaction_count: number;
  days: CashboxMonthDay[];
  breakdown_in: CashboxMonthTypeRow[];
  breakdown_out: CashboxMonthTypeRow[];
  by_method_in: CashboxMonthMethodRow[];
  by_method_out: CashboxMonthMethodRow[];
  closure: CashboxMonthClosure | null;
  variance: CashboxMonthVariance | null;
  has_variance: boolean;
}

export interface CashboxMonthSummary {
  year: number;
  month: number;
  total_in: number;
  total_out: number;
  net: number;
  transaction_count: number;
  approved: boolean;
  approved_at: string | null;
}

export interface CashboxMonthsResponse {
  months: CashboxMonthSummary[];
  count: number;
  first: { year: number; month: number } | null;
  last: { year: number; month: number } | null;
  current_year: number;
  first_data_date: string | null;
  available_years: number[];
}

export interface CreateCashTransactionPayload {
  direction: CashDirection;
  amount: number;
  payment_method?: CashPaymentMethod | string;
  notes?: string;
  reference_no?: string | null;
  recipient_name?: string | null;
  /** Phase 0: retrying this submit replays the original movement. */
  idempotency_key?: string;
}
