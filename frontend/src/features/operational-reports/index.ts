export {
  useOperationalReports,
} from "./hooks/useOperationalReports";
export { OP_PRESETS, presetRange, previousRangeOf } from "./presets";
export { EMPTY_APPOINTMENTS, EMPTY_CASH, EMPTY_INVOICES } from "./types";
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
export { DataQualityStrip } from "./components/DataQualityStrip";
export { DemandHeatmapPanel } from "./components/DemandHeatmapPanel";
export { CohortRetentionPanel } from "./components/CohortRetentionPanel";
export {
  OperationalInsights,
  buildOperationalInsights,
  type OperationalInsight,
  type OperationalInsightsInput,
} from "./components/OperationalInsights";
export { DayInvoicesDialog } from "./components/DayInvoicesDialog";
export { ReportsExportMenu } from "./components/ExportMenu";
export {
  readOperationalUrl,
  writeOperationalUrl,
  buildReportsPath,
  isDayKey,
  isOpTabId,
} from "./urlState";
export type { ReportsHubView } from "./urlState";
export type { OperationalUrlState } from "./types";
export type { ReportsViewPayload } from "./hooks/useSavedViews";
