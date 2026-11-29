export interface DailySummaryUser {
  full_name?: string | null;
  username?: string | null;
}

export interface DailySummaryShift {
  id: number;
  status: string;
  opened_at: string;
  closed_at?: string | null;
  total_sales: number | string;
  invoice_count: number;
  user?: DailySummaryUser | null;
  /** Optional cash-drawer figures — rendered when the payload carries them. */
  opening_cash?: number | null;
  actual_closing_cash?: number | null;
  expected_closing_cash?: number | null;
  /** expected − actual; rendered when both are present. */
  cash_difference?: number | null;
  /** Discount applied within the shift. */
  discount_total?: number | string | null;
  /** P1-3: shift opens one calendar day and closes another. */
  spans_midnight?: boolean;
}

export interface DailySummaryExpenseCreator {
  id?: number;
  full_name?: string | null;
  username?: string | null;
  role?: string | null;
}

export interface DailySummaryExpense {
  id: number;
  description?: string | null;
  category?: string | null;
  amount: number | string;
  /**
   * Lifecycle state from the backend: `pending_audit`, `approved`,
   * `rejected` or `recorded`. Only the approved ones are counted in
   * `total_expenses`, so the row has to say which state it is in.
   */
  status?: string | null;
  /** Free-text method from the backend (defaults to "cash"). */
  payment_method?: string | null;
  /** Free-text note from the backend (an explanation, a recipient, …). */
  internal_notes?: string | null;
  created_by_user?: DailySummaryExpenseCreator | null;
  /** Alias the backend also exposes. */
  created_by?: DailySummaryExpenseCreator | null;
  /** P1-4: which shift drawer + which cash_transactions row it produced. */
  shift_id?: number | null;
  cash_transaction_id?: number | null;
}

export interface DailySummaryTotals {
  total_sales: number | string;
  invoice_count: number;
  total_expenses: number | string;
  // Cash / non-cash split on the same basis as total_expenses (approved /
  // recorded only). Pending rows are reported separately.
  cash_expenses?: number | string;
  non_cash_expenses?: number | string;
  pending_expenses_total?: number | string;
  pending_expenses_count?: number;
  refunds_total?: number | string;
  discount_approvals_total?: number | string;
  shift_count: number;
  // Canonical ledger revenue — one figure every tile traces back to.
  ledger_total_sales?: number | string;
  gross_sales?: number | string;
  discount_total?: number | string;
  tax_total?: number | string;
  net_sales?: number | string;
  cash_sales?: number | string;
  card_sales?: number | string;
  split_sales?: number | string;
  attributed_sales?: number | string;
  unattributed_sales?: number | string;
  open_shift_count?: number;
  timezone?: string;
  currency?: string;
  generated_at?: string;
  day_state?: "open" | "closed" | "future";
  /** P1-4: reconciliation vs the cashbox ledger (cash_transactions). */
  cash_in_total?: number | string;
  cash_out_total?: number | string;
  net_cash_flow?: number | string;
}

export interface DailySummaryData {
  date: string;
  shifts: DailySummaryShift[];
  expenses: DailySummaryExpense[];
  summary: DailySummaryTotals;
}

export interface CashSettlementMovement {
  direction: string;
  type: string;
  amount: number | string | null;
  payment_method?: string | null;
  reference_type?: string | null;
  reference_id?: number | null;
  reference_no?: string | null;
  notes?: string | null;
  transaction_date?: string | null;
}

export interface CashSettlementShiftRead {
  id: number;
  status: string;
  user?: { full_name?: string | null; username?: string | null } | null;
  opened_at?: string | null;
  closed_at?: string | null;
  opening_cash: number | string | null;
  expected_closing_cash: number | string | null;
  actual_closing_cash: number | string | null;
  variance: number | string | null;
  total_sales: number | string | null;
  invoice_count: number;
  discount_total: number | string | null;
  cash_in_total: number | string | null;
  cash_out_total: number | string | null;
  net_cash_flow: number | string | null;
  movements: CashSettlementMovement[];
  is_settled: boolean;
}

export interface CashSettlementSummary {
  total_expected: number | string | null;
  total_actual: number | string | null;
  total_variance: number | string | null;
  total_in: number | string | null;
  total_out: number | string | null;
  net_flow: number | string | null;
  shift_count: number;
  settled_count: number;
  overage_count: number;
  shortage_count: number;
}

export interface CashSettlementRead {
  date: string;
  shifts: CashSettlementShiftRead[];
  summary: CashSettlementSummary;
}
