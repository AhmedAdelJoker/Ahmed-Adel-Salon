/**
 * The daily-summary feature's public interface.
 *
 * Consumers import from here (`@/features/daily-summary`), never from the
 * feature's inner files. Only what a consumer actually uses is exported: an
 * export nobody imports is code the next reader has to keep reasoning about.
 */
export type {
  ApproveSettlementResult,
  CashSettlementAudit,
  CashSettlementMovement,
  CashSettlementRead,
  CashSettlementShiftRead,
  CashSettlementSummary,
  DailySummaryData,
  DailySummaryExpense,
  DailySummaryExpenseCreator,
  DailySummaryShift,
  DailySummaryTotals,
  DailySummaryUser,
  SettleShiftResult,
} from "./types";
export { DAILY_SUMMARY_LINKS } from "./constants";
export {
  todayKey,
  calcNetProfit,
  calcDaySales,
  countOpenShifts,
  calcExpenseSplitByMethod,
  calcHeadcount,
  calcDiscountsRefunds,
  expenseStatusLabels,
  buildDailySummaryCsv,
  downloadCsv,
} from "./utils";
export type { DailySummaryCsvLabels } from "./utils";
export { getDailySummaryLabels } from "./labels";
export type { DailySummaryLabels } from "./labels";
export { DateCommandBar } from "./DateCommandBar";
export { VerdictBand } from "./VerdictBand";
export { KpiTile } from "./KpiTile";
export { ShiftRow } from "./ShiftRow";
export { ShiftDetailTable } from "./ShiftDetailTable";
export { ArchiveView } from "./ArchiveView";
export { ExpenseRow } from "./ExpenseRow";
export { SummarySkeleton } from "./SummarySkeleton";
export { printDailySummary, printDailyArchive } from "./print";
export {
  buildCashSettlementCsv,
  buildSettlementSearchIndex,
  countSettlementApprovals,
  countSettlementStatuses,
  filterSettlementShifts,
  getSettlementApprovalStatus,
  getSettlementStatus,
  isShiftCounted,
  projectedSettlementVariance,
  settlementApprovalLabel,
  settlementApprovalRequiresNote,
  settlementApprovalTone,
  settlementProgress,
  settlementStatusLabel,
  settlementStatusTone,
  sortSettlementShifts,
} from "./settlement";
export type {
  SettlementApprovalStatus,
  SettlementSort,
  SettlementStatus,
  SettlementStatusFilter,
} from "./settlement";
export {
  buildCashSettlementPrintHtml,
  printCashSettlement,
} from "./settlementPrint";
