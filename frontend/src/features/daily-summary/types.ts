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
