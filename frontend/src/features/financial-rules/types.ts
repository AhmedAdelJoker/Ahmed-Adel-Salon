/**
 * Financial-rules domain types.
 *
 * Mirrors the backend pydantic payload (FinancialRulesPayload in
 * app/api/v1/endpoints/financial_rules.py) and the service defaults
 * (DEFAULT_FINANCIAL_RULES in app/services/financial_policy.py). When a
 * rule is added on the server, add it here, in constants.ts and in
 * schema.ts sanitization — the parity test in schema.test.ts guards the
 * frontend copies.
 */

export type AnyRecord = Record<string, any>;

/** Loose translator shape panels accept (i18next's TFunction satisfies it). */
export type TranslateFn = (
  key: string,
  options?: Record<string, unknown>,
) => string;

/** Setter passed from the page hook into every editable panel. */
export type FinancialRuleUpdater = (key: string, value: unknown) => void;

export interface IncomeTaxBracket {
  upTo: number | null;
  rate: number;
}

export interface EnabledPaymentMethods {
  cash: boolean;
  card: boolean;
  wallet: boolean;
  instapay: boolean;
  mada: boolean;
}

export interface FinancialRules {
  taxRate: number;
  cashierDiscountLimit: number;
  requireDiscountReason: boolean;
  requireManagerApprovalAboveLimit: boolean;
  requireOpenShiftForInvoices: boolean;
  lockInvoicesAfterShiftClose: boolean;
  allowNegativeInventory: boolean;
  enableProductCostTracking: boolean;
  enableExpenseApproval: boolean;
  enableSuspiciousDiscountAlerts: boolean;
  maxInvoiceWithoutApproval: number;
  maxCashDiscrepancyWithoutNote: number;
  enableAutoShiftClose: boolean;
  autoLockShiftHours: number;
  shiftAutoCloseGracePeriod: number;
  shiftCloseWarningMinutes: number;
  defaultPaymentMethod: string;
  enabledPaymentMethods: EnabledPaymentMethods;
  payrollTaxEnabled: boolean;
  /** Statutory engine selection (backend payroll_plugins registry). */
  payrollTaxPlugin: string;
  payrollEffectiveFrom: string | null;
  socialInsuranceEmployeeRate: number;
  socialInsuranceMonthlyCap: number;
  socialInsuranceMonthlyMin: number;
  incomeTaxAnnualExemption: number;
  incomeTaxBrackets: IncomeTaxBracket[];
  requireSecondApproverForSensitiveRules: boolean;
  serviceChargeRate: number;
  serviceChargeTaxable: boolean;
}

/** GET / PUT response: the policy document plus its optimistic-lock version. */
export interface FinancialRulesResponse extends FinancialRules {
  version: number;
}

/** One immutable row from GET /financial-rules/history. */
export interface FinancialRuleVersionRow {
  id: number;
  version: number;
  changed_by_id: number | null;
  changed_by_name: string | null;
  reason: string | null;
  old_values: Partial<FinancialRules> | null;
  new_values: Partial<FinancialRules> | null;
  created_at: string;
}

export interface FinancialRulesPreviewRequest {
  policy?: Partial<FinancialRules> | null;
  subtotal: number;
  discountAmount: number;
  paymentMethod: string;
  role: string;
}

/** POST /financial-rules/preview (snake_case on the wire, by design there). */
export interface FinancialRulesPreviewResult {
  tax_rate: number;
  taxable_amount: number;
  tax_amount: number;
  final_total: number;
  discount_cap: number;
  discount_within_cap: boolean;
  discount_reason_required: boolean;
  manager_approval_required: boolean;
  payment_method_enabled: boolean;
  policy?: FinancialRules;
}

export interface FinancialRulesSyncStatus {
  rulesSource: string;
  invoicesAvailable: boolean;
  expensesAvailable: boolean;
  shiftsAvailable: boolean;
  lastMessage: string;
  lastMessageTone: "info" | "warning";
}
