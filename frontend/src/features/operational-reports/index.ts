export {
  OP_PRESETS,
  presetRange,
  previousRangeOf,
  useOperationalReports,
} from "./hooks/useOperationalReports";
export {
  aggregateAppointments,
  aggregateCash,
  aggregateInvoices,
  EMPTY_APPOINTMENTS,
  EMPTY_CASH,
  EMPTY_INVOICES,
} from "./aggregate";
export type {
  CashFetchResult,
  InvoiceFetchResult,
  RangeLike,
} from "./aggregate";
export type {
  AppointmentSummary,
  CashDay,
  CashSummary,
  InvoiceSummary,
  LedgerRow,
  NamedAmount,
  OpPresetId,
  OpRange,
  OpSummaryMetric,
  OpTabId,
  ServiceRank,
  SourceFailures,
  StaffRank,
} from "./types";
export { OpHeader } from "./components/OpHeader";
export { OpOnboarding } from "./components/OpOnboarding";
export { OpSummaryBar } from "./components/OpSummaryBar";
export { printOperationalReport } from "./print";
export {
  appointmentBucket,
  appointmentStatusKey,
  isInternalTransfer,
  isSalaryAdvanceReversal,
  isVoidedInvoice,
  isVoidedTxn,
  itemRevenue,
  longDayLabel,
  normalizeServiceName,
  pctChange,
  paymentMethodKey,
} from "./utils";
export { OpHero } from "./components/OpHero";
export {
  OpEmpty,
  OpKpiCell,
  OpPanel,
  OpStatBar,
  OpTruncationNotice,
  RevenueBridge,
} from "./components/OpPrimitives";
export {
  CashflowChart,
  DemandByHour,
  MiniTrend,
  MixDonut,
  RankList,
  ServiceRanking,
} from "./components/OpCharts";
export { LedgerTable, StaffPerformanceTable } from "./components/OpTables";
export { SavedViewsMenu } from "./components/SavedViewsMenu";
export type { ReportsViewPayload } from "./hooks/useSavedViews";
