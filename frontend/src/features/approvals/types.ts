/**
 * Approval Center row types.
 *
 * The queues come from four unrelated endpoints with different payloads.
 * These interfaces describe what each queue actually returns; `QueueRow`
 * is the normalized shape the shared table renders, so the UI never has to
 * branch on the source queue to draw a cell.
 */

export type QueueId = "adjustments" | "expenses" | "payroll" | "expenseEdits" | "discounts";

export type DecisionAction = "approve" | "reject";

export interface ApprovalRowBase {
  id: number;
  status?: string;
  created_at?: string | null;
  reason?: string | null;
  notes?: string | null;
  description?: string | null;
}

export interface AdjustmentRow extends ApprovalRowBase {
  invoice_id?: number;
  invoice_no?: string | null;
  request_type?: string;
  requested_by_name?: string | null;
  requested_values?: Record<string, unknown> | null;
  old_values?: Record<string, unknown> | null;
  requested_discount_amount?: number | string | null;
  decision_note?: string | null;
  reviewed_at?: string | null;
  approved_by_name?: string | null;
}

export interface ExpenseRow extends ApprovalRowBase {
  recipient_name?: string | null;
  amount?: number | string | null;
  category?: string | null;
  expense_date?: string | null;
}

export interface ExpenseEditRow extends ApprovalRowBase {
  expense_id?: number;
  expense_title?: string | null;
  requested_by_user_id?: number | string | null;
  requested_by_name?: string | null;
  requested_by_role?: string | null;
  requested_values?: Record<string, unknown> | null;
  old_values?: Record<string, unknown> | null;
  manager_reviewed_by_user_id?: number | string | null;
  manager_reviewed_by_name?: string | null;
  manager_reviewed_at?: string | null;
  manager_decision_note?: string | null;
  reviewed_at?: string | null;
}

export interface PayrollRow extends ApprovalRowBase {
  employee_name?: string | null;
  period_month?: number | string;
  period_year?: number | string;
  net_salary?: number | string | null;
  base_salary?: number | string | null;
}

export interface DiscountRow extends ApprovalRowBase {
  invoice_id?: number;
  invoice_no?: string | null;
  requested_discount_amount?: number | string | null;
  requested_by_name?: string | null;
  approved_by_name?: string | null;
  approved_at?: string | null;
  decision_note?: string | null;
}

export type ApprovalRow =
  | AdjustmentRow
  | ExpenseRow
  | ExpenseEditRow
  | PayrollRow
  | DiscountRow;

export interface TabState<Row extends ApprovalRowBase = ApprovalRow> {
  items: Row[];
  /** Unfiltered pending count from /approvals/summary (never the page's). */
  total: number;
  /** Filtered result count of the last list request (pagination uses it). */
  resultTotal: number;
  /** SLA-breached rows in the whole queue, not just this page. */
  overdue: number;
  /** Oldest pending row in the whole queue (ISO stamp), not just this page. */
  oldestAt: string | null;
  page: number;
  loaded: boolean;
  loading: boolean;
  error: boolean;
}

export type TabStates = {
  adjustments: TabState<AdjustmentRow>;
  expenses: TabState<ExpenseRow>;
  payroll: TabState<PayrollRow>;
  expenseEdits: TabState<ExpenseEditRow>;
  discounts: TabState<DiscountRow>;
};

/**
 * One row as the table sees it, whatever queue it came from.
 * `amount` stays numeric (null when the request carries no amount) so a
 * payment-method change can never leak "cash" into the money column.
 */
export interface QueueRow {
  key: string;
  queue: QueueId;
  id: number;
  reference: string;
  subject: string;
  context: string;
  amount: number | null;
  amountText: string;
  status: string;
  statusLabel: string;
  stageLabel: string | null;
  createdAt: string | null;
  raw: ApprovalRow;
}

export interface DecisionState {
  open: boolean;
  action: DecisionAction;
  rows: QueueRow[];
}

/** One decision recorded by any queue (backend `approval_events`). */
export interface ApprovalEvent {
  id: number;
  action: string;
  from_status?: string | null;
  to_status: string;
  actor_id?: number | null;
  actor_name?: string | null;
  note?: string | null;
  created_at: string;
}
