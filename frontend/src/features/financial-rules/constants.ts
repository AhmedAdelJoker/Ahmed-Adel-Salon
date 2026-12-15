import type {
  EnabledPaymentMethods,
  FinancialRules,
  FinancialRulesSyncStatus,
} from "./types";

export const DEFAULT_FINANCIAL_RULES: FinancialRules = {
  cashierDiscountLimit: 50,
  requireDiscountReason: true,
  requireManagerApprovalAboveLimit: true,
  requireOpenShiftForInvoices: true,
  lockInvoicesAfterShiftClose: true,
  allowNegativeInventory: false,
  enableProductCostTracking: true,
  enableExpenseApproval: true,
  maxCashDiscrepancyWithoutNote: 0,
  // Matches the backend canonical default: a shop that has never set a VAT
  // rate must not silently gain 14% tax from a browser-side fallback.
  taxRate: 0,
  maxInvoiceWithoutApproval: 5000,
  enableSuspiciousDiscountAlerts: true,
  autoLockShiftHours: 24,
  shiftAutoCloseGracePeriod: 30,
  shiftCloseWarningMinutes: 15,
  enableAutoShiftClose: true,
  defaultPaymentMethod: "cash",
  payrollTaxEnabled: false,
  // Egypt-only market: the Egyptian statutory engine is the default.
  payrollTaxPlugin: "egypt",
  payrollEffectiveFrom: null,
  // Egyptian statutory defaults (Law 7/2024 brackets; NOSI 2026 caps).
  // The engine switch stays off until the owner enables it.
  socialInsuranceEmployeeRate: 11,
  socialInsuranceMonthlyCap: 16700,
  socialInsuranceMonthlyMin: 2700,
  incomeTaxAnnualExemption: 20000,
  incomeTaxBrackets: [
    { upTo: 40000, rate: 0 },
    { upTo: 55000, rate: 10 },
    { upTo: 70000, rate: 15 },
    { upTo: 200000, rate: 20 },
    { upTo: 400000, rate: 22.5 },
    { upTo: 1200000, rate: 25 },
    { upTo: null, rate: 27.5 },
  ],
  requireSecondApproverForSensitiveRules: false,
  serviceChargeRate: 0,
  serviceChargeTaxable: false,
  enabledPaymentMethods: {
    cash: true,
    card: true,
    wallet: true,
    instapay: true,
    mada: false,
  },
};

export const FINANCIAL_RULES_STORAGE_KEY = "financial.rules.settings";

export const DEFAULT_FINANCIAL_SYNC_STATUS: FinancialRulesSyncStatus = {
  rulesSource: "local",
  invoicesAvailable: true,
  expensesAvailable: true,
  shiftsAvailable: true,
  lastMessage: "",
  lastMessageTone: "info",
};

export const BOOLEAN_RULE_KEYS = [
  "requireDiscountReason",
  "requireManagerApprovalAboveLimit",
  "requireOpenShiftForInvoices",
  "lockInvoicesAfterShiftClose",
  "allowNegativeInventory",
  "enableProductCostTracking",
  "enableExpenseApproval",
  "enableSuspiciousDiscountAlerts",
  "enableAutoShiftClose",
  "payrollTaxEnabled",
  "requireSecondApproverForSensitiveRules",
  "serviceChargeTaxable",
] as const;

export type BooleanRuleKey = (typeof BOOLEAN_RULE_KEYS)[number];

// Keys whose change is sensitive for maker–checker. Mirrors
// SENSITIVE_RULE_KEYS in backend financial_rules.py — keep in sync.
export const SENSITIVE_RULE_KEYS = [
  "taxRate",
  "enabledPaymentMethods",
  "cashierDiscountLimit",
  "serviceChargeRate",
  "serviceChargeTaxable",
  "payrollTaxEnabled",
  "payrollTaxPlugin",
  "payrollEffectiveFrom",
  "socialInsuranceEmployeeRate",
  "socialInsuranceMonthlyCap",
  "socialInsuranceMonthlyMin",
  "incomeTaxAnnualExemption",
  "incomeTaxBrackets",
] as const;

export const PAYMENT_METHOD_ORDER = [
  "cash",
  "card",
  "wallet",
  "instapay",
  "mada",
] as const;

export type PaymentMethodKey = (typeof PAYMENT_METHOD_ORDER)[number];

export const paymentLabels: Record<string, string> = {
  cash: "finRulesHook.pay.cash",
  card: "finRulesHook.pay.card",
  wallet: "finRulesHook.pay.wallet",
  instapay: "finRulesHook.pay.instapay",
  mada: "finRulesHook.pay.mada",
};

/**
 * Where each rule lives in the UI, for the save dock's changed chips,
 * the protection deep links, and the history diff labels. Control ids
 * follow fr-switch-<key> / fr-num-<key> (see ToggleRule / NumberField).
 */
export const FIELD_META: Record<
  string,
  { tab: string; controlId?: string; labelKey: string; sensitive?: boolean }
> = {
  taxRate: { tab: "rules", controlId: "fr-num-taxRate", labelKey: "finRules.field.taxRate", sensitive: true },
  cashierDiscountLimit: { tab: "rules", controlId: "fr-num-cashierDiscountLimit", labelKey: "finRules.field.cashierLimit", sensitive: true },
  maxInvoiceWithoutApproval: { tab: "rules", controlId: "fr-num-maxInvoiceWithoutApproval", labelKey: "finRules.field.maxInvoice" },
  socialInsuranceEmployeeRate: { tab: "rules", controlId: "fr-num-socialInsuranceEmployeeRate", labelKey: "finRules.field.socialRate", sensitive: true },
  socialInsuranceMonthlyCap: { tab: "rules", controlId: "fr-num-socialInsuranceMonthlyCap", labelKey: "finRules.field.socialCap", sensitive: true },
  socialInsuranceMonthlyMin: { tab: "rules", controlId: "fr-num-socialInsuranceMonthlyMin", labelKey: "finRules.field.socialMin", sensitive: true },
  incomeTaxAnnualExemption: { tab: "rules", controlId: "fr-num-incomeTaxAnnualExemption", labelKey: "finRules.field.taxExemption", sensitive: true },
  incomeTaxBrackets: { tab: "rules", controlId: "fr-brackets-add", labelKey: "finRules.brackets.title", sensitive: true },
  serviceChargeRate: { tab: "rules", controlId: "fr-num-serviceChargeRate", labelKey: "finRules.field.serviceChargeRate", sensitive: true },
  serviceChargeTaxable: { tab: "rules", controlId: "fr-switch-serviceChargeTaxable", labelKey: "finRules.rulesPanel.serviceChargeTaxableTitle", sensitive: true },
  payrollTaxEnabled: { tab: "rules", controlId: "fr-switch-payrollTaxEnabled", labelKey: "finRules.rulesPanel.payrollTaxTitle", sensitive: true },
  payrollEffectiveFrom: { tab: "rules", controlId: "fr-payroll-effective-from", labelKey: "finRules.field.payrollEffectiveFrom", sensitive: true },
  payrollTaxPlugin: { tab: "rules", controlId: "fr-payroll-tax-plugin", labelKey: "finRules.field.payrollTaxPlugin", sensitive: true },
  enabledPaymentMethods: { tab: "payments", controlId: "fr-channel-card", labelKey: "finRules.cash.channelsTitle", sensitive: true },
  enableSuspiciousDiscountAlerts: { tab: "rules", controlId: "fr-switch-enableSuspiciousDiscountAlerts", labelKey: "finRules.check.suspicious" },
  requireDiscountReason: { tab: "rules", controlId: "fr-switch-requireDiscountReason", labelKey: "finRules.check.reason" },
  requireManagerApprovalAboveLimit: { tab: "rules", controlId: "fr-switch-requireManagerApprovalAboveLimit", labelKey: "finRules.check.managerApproval" },
  enableExpenseApproval: { tab: "rules", controlId: "fr-switch-enableExpenseApproval", labelKey: "finRules.check.expenseApproval" },
  enableProductCostTracking: { tab: "rules", controlId: "fr-switch-enableProductCostTracking", labelKey: "finRules.rulesPanel.costTitle" },
  allowNegativeInventory: { tab: "rules", controlId: "fr-switch-allowNegativeInventory", labelKey: "finRules.rulesPanel.negativeTitle" },
  requireSecondApproverForSensitiveRules: { tab: "rules", controlId: "fr-switch-requireSecondApproverForSensitiveRules", labelKey: "finRules.rulesPanel.secondApproverTitle" },
  requireOpenShiftForInvoices: { tab: "payments", controlId: "fr-switch-requireOpenShiftForInvoices", labelKey: "finRules.check.shiftBinding" },
  lockInvoicesAfterShiftClose: { tab: "payments", controlId: "fr-switch-lockInvoicesAfterShiftClose", labelKey: "finRules.check.lockClosed" },
  enableAutoShiftClose: { tab: "payments", controlId: "fr-switch-enableAutoShiftClose", labelKey: "finRules.autoClose.toggleTitle" },
  defaultPaymentMethod: {
    tab: "payments",
    labelKey: "finRules.pref.title",
    controlId: "fr-default-payment",
  },
  shiftAutoCloseGracePeriod: { tab: "payments", controlId: "fr-num-shiftAutoCloseGracePeriod", labelKey: "finRules.field.grace" },
  autoLockShiftHours: { tab: "payments", controlId: "fr-num-autoLockShiftHours", labelKey: "finRules.field.autoLock" },
  shiftCloseWarningMinutes: { tab: "payments", controlId: "fr-num-shiftCloseWarningMinutes", labelKey: "finRules.field.closeWarning" },
  maxCashDiscrepancyWithoutNote: { tab: "payments", controlId: "fr-num-maxCashDiscrepancyWithoutNote", labelKey: "finRules.field.discrepancy" },
};

/**
 * Section-save slices of the rules document, grouped by the Rules tab's
 * visible panels. A section save PUTs only its keys (the endpoint merges
 * partial writes), so one domain can be committed without touching
 * drafts in the others.
 */
export const FINANCIAL_RULE_SECTIONS = {
  discounts: {
    labelKey: "finRules.rulesPanel.groupDiscounts",
    keys: [
      "enableSuspiciousDiscountAlerts",
      "requireDiscountReason",
      "requireManagerApprovalAboveLimit",
      "cashierDiscountLimit",
      "maxInvoiceWithoutApproval",
    ],
  },
  inventory: {
    labelKey: "finRules.rulesPanel.groupInventory",
    keys: ["enableProductCostTracking", "allowNegativeInventory"],
  },
  approvals: {
    labelKey: "finRules.rulesPanel.groupApprovals",
    keys: ["enableExpenseApproval", "requireSecondApproverForSensitiveRules"],
  },
  taxes: {
    labelKey: "finRules.rulesPanel.groupTaxes",
    keys: ["taxRate", "serviceChargeRate", "serviceChargeTaxable"],
  },
  payroll: {
    labelKey: "finRules.rulesPanel.groupPayroll",
    keys: [
      "payrollTaxEnabled",
      "payrollTaxPlugin",
      "payrollEffectiveFrom",
      "socialInsuranceEmployeeRate",
      "socialInsuranceMonthlyCap",
      "socialInsuranceMonthlyMin",
      "incomeTaxAnnualExemption",
      "incomeTaxBrackets",
    ],
  },
} as const;

export type FinancialRuleSectionId = keyof typeof FINANCIAL_RULE_SECTIONS;

export type { EnabledPaymentMethods };
