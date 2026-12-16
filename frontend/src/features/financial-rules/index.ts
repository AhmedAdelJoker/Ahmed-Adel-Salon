// Public API of the financial-rules feature (cashbox/financial-reports
// convention): consumers import from here, never from feature internals.
export { default as useFinancialRules } from "./hooks/useFinancialRules";
export {
  useFinancialRulesHistory,
  useFinancialRulesPreview,
  useInvalidateFinancialRulesHistory,
  FINANCIAL_RULES_HISTORY_QUERY_KEY,
} from "./hooks/useFinancialRulesQuery";
export {
  DEFAULT_FINANCIAL_RULES,
  FINANCIAL_RULE_SECTIONS,
  FINANCIAL_RULES_STORAGE_KEY,
  FIELD_META,
  PAYMENT_METHOD_ORDER,
  paymentLabels,
  BOOLEAN_RULE_KEYS,
  SENSITIVE_RULE_KEYS,
  type PaymentMethodKey,
} from "./constants";
export {
  sanitizeFinancialRules,
  sensitiveRulesChanged,
  diffRuleKeys,
  bracketsAreInvalid,
  errorCodeOf,
  validateRulesForSave,
  normalizePayrollEffectiveFrom,
} from "./schema";
export {
  getFinancialRules,
  saveFinancialRules,
  getFinancialRulesHistory,
  restoreFinancialRules,
  previewFinancialRules,
  downloadFinancialRulesExport,
} from "./services/financialRulesService";
export {
  diffArrow,
  formatCurrency,
  formatDate,
  formatRuleValue,
  todayKey,
} from "./utils/format";
export { OverviewPanel } from "./components/OverviewPanel";
export { RulesPanel } from "./components/RulesPanel";
export { PaymentsPanel } from "./components/PaymentsPanel";
export { HistoryPanel, historyCsvCell } from "./components/HistoryPanel";
export { PreviewPanel } from "./components/PreviewPanel";
export { BracketsEditor } from "./components/BracketsEditor";
export { ToggleRule, NumberField } from "./components/primitives";
export type { FinancialRuleSectionId } from "./constants";
export type {
  AnyRecord,
  EnabledPaymentMethods,
  FinancialRuleUpdater,
  TranslateFn,
  FinancialRuleVersionRow,
  FinancialRules,
  FinancialRulesPreviewRequest,
  FinancialRulesPreviewResult,
  FinancialRulesResponse,
  FinancialRulesSyncStatus,
  IncomeTaxBracket,
} from "./types";
