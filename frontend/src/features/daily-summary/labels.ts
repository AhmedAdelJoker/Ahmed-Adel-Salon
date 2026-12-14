import { formatCurrency } from "@/lib/core/utils";
import i18n from "@/i18n";

/**
 * Daily-summary / drawer-settlement labels.
 *
 * The strings live in the `daily` i18n namespace (locales/{ar,en}/daily.json)
 * like every other screen; this module only adapts them to the flat
 * `DailySummaryLabels` shape the components consume. Callers that already
 * hold a reactive `t` pass it in; without one, labels resolve through a
 * fixed-locale translator so explicit-locale callers (tests, print HTML)
 * keep their semantics.
 */

export interface DailySummaryLabels {
  closeReport: string;
  refresh: string;
  prevDay: string;
  nextDay: string;
  today: string;
  pickDate: string;
  dayVerdict: string;
  verdictProfit: string;
  verdictLoss: string;
  verdictInProgress: string;
  verdictNoActivity: string;
  daySubline: (invoiceCount: number, shiftCount: number) => string;
  expenseRatio: string;
  allShiftsClosed: string;
  shiftStillOpen: string;
  noShiftsRecorded: string;
  avgTicket: string;
  expenseLines: (n: number) => string;
  pendingExpensesLine: (count: number, total: number) => string;
  openClosedShort: (open: number, closed: number) => string;
  hoursAbbr: string;
  minutesAbbr: string;
  shareOfDay: string;
  by: string;
  loadErrorTitle: string;
  loadErrorHint: string;
  retry: string;
  emptyPickDate: string;
  headcount: string;
  cashVsNonCash: string;
  nonCash: string;
  discountsRefunds: string;
  openingCash: string;
  closingCash: string;
  surplus: string;
  shortage: string;
  dailyView: string;
  detailedShiftsView: string;
  archiveView: string;
  showDetails: string;
  hideDetails: string;
  unattributedSales: string;
  dayStateOpen: string;
  dayStateClosed: string;
  dayStateFuture: string;
  openShifts: string;
  generatedAt: string;
  timezone: string;
  currency: string;
  openedAt: string;
  closedAt: string;
  duration: string;
  invoices: string;
  cashDifference: string;
  discountTotal: string;
  employee: string;
  status: string;
  archiveTitle: string;
  archiveRange: string;
  archiveLoading: string;
  archiveEmpty: string;
  archiveError: string;
  archiveChartTitle: string;
  archiveChartSales: string;
  archiveChartNetProfit: string;
  compareTitle: string;
  compareSales: string;
  compareProfit: string;
  compareExpenses: string;
  compareInvoices: string;
  shiftDetailsTitle: string;
  settlementTitle: string;
  settlementSubtitle: string;
  settlementExpected: string;
  settlementExpectedCounted: string;
  settlementActual: string;
  settlementVariance: string;
  settlementNetFlow: string;
  settlementSettled: string;
  settlementShortage: string;
  settlementOverage: string;
  settlementUnsettled: string;
  settlementSettleButton: string;
  settlementCountedCash: string;
  settlementNote: string;
  settlementConfirm: string;
  settlementNoShifts: string;
  settlementDate: string;
  settlementEmployee: string;
  settlementOpened: string;
  settlementClosed: string;
  settlementDuration: string;
  settlementInvoices: string;
  settlementCashIn: string;
  settlementCashOut: string;
  settlementStatus: string;
  settlementMoveIn: string;
  settlementMoveOut: string;
  settlementMovementType: string;
  settlementMovementAmount: string;
  settlementMovementTime: string;
  settlementExport: string;
  settlementEyebrow: string;
  settlementPrint: string;
  settlementDaySummary: string;
  settlementCountedProgress: string;
  settlementProgress: (counted: number, total: number) => string;
  settlementPending: (count: number) => string;
  settlementSearchPlaceholder: string;
  settlementFilterStatus: string;
  settlementAllStatuses: string;
  settlementSort: string;
  settlementSortLatest: string;
  settlementSortVarianceDesc: string;
  settlementSortVarianceAsc: string;
  settlementResults: (shown: number, total: number) => string;
  settlementClearFilters: string;
  settlementShift: (id: number) => string;
  settlementShiftId: string;
  settlementDirection: string;
  settlementDetailsTitle: string;
  settlementDetailsHint: string;
  settlementSales: string;
  settlementMovements: string;
  settlementMovementsHint: string;
  settlementNoMovements: string;
  settlementReference: string;
  settlementNotes: string;
  settlementMethod: string;
  settlementRecorded: string;
  settlementRecordedHint: string;
  settlementPreviewVariance: string;
  settlementVarianceRule: string;
  settlementCountedHint: string;
  settlementCancel: string;
  settlementSaving: string;
  settlementSaved: string;
  settlementSaveError: string;
  settlementInvalidAmount: string;
  settlementAlreadyCounted: string;
  settlementExportEmpty: string;
  settlementExportSuccess: string;
  settlementExportError: string;
  settlementPrintError: string;
  settlementPrintTitle: (date: string) => string;
  settlementPrintFooter: string;
  settlementPreparedBy: string;
  settlementApprovedBy: string;
  settlementGeneratedAt: string;
  settlementLoadErrorTitle: string;
  settlementStalePreviousDayData: string;
  settlementStaleUpdateFailed: string;
  settlementNoMatch: string;
  settlementNoMatchHint: string;
  settlementNoShiftsHint: string;
  settlementCloseDetails: string;
  settlementApproval: string;
  settlementApproved: string;
  settlementPendingApproval: string;
  settlementApprovalProgress: string;
  settlementApprovalSummary: (approved: number, counted: number) => string;
  settlementAuditTitle: string;
  settlementSettledBy: string;
  settlementSettledAt: string;
  settlementApprovedAt: string;
  settlementLegacyAudit: string;
  settlementApproveButton: string;
  settlementApproveTitle: string;
  settlementApprovalNote: string;
  settlementApprovalNoteRequired: string;
  settlementApprovalHint: string;
  settlementApproving: string;
  settlementApprovalSaved: string;
  settlementApprovalSaveError: string;
  settlementAlreadyApproved: string;
  settlementApprovalRequiredNote: string;
  settlementPermissionDenied: string;
  settlementShowMoreMovements: (remaining: number) => string;
  settlementAllMovementsShown: string;
  settlementDayView: string;
  settlementArchiveView: string;
  settlementArchiveHint: string;
  settlementArchiveRange: (start: string, end: string) => string;
  settlementArchiveEmpty: string;
  settlementArchiveLoadError: string;
  settlementArchiveShifts: (count: number) => string;
  settlementArchiveDays: (count: number) => string;
  settlementArchiveCounted: (count: number) => string;
  settlementArchiveApproved: (count: number) => string;
  settlementArchiveOpenDay: string;
  settlementArchivePrevMonth: string;
  settlementArchiveNextMonth: string;
  settlementArchiveLegend: string;
  settlementCompareLedger: string;
  settlementCompareLedgerHint: string;
  settlementEmptyDayTitle: string;
  settlementEmptyDayHint: string;
  settlementGoToArchive: string;
  settlementKeyboardHint: string;
  settlementArchiveNoShifts: string;
  settlementArchiveUnsettled: string;
  settlementArchivePartial: string;
  settlementArchivePendingApproval: string;
  settlementUncounted: string;
  settlementDenominationsTitle: string;
  settlementDenominationsHint: string;
  settlementDenominationsTotal: string;
  settlementDenominationsClear: string;
  settlementDenominationsMismatch: string;
  settlementDenominationCount: string;
  settlementVarianceReason: string;
  settlementReasonCountingError: string;
  settlementReasonUnrecordedExpense: string;
  settlementReasonUnrecordedIncome: string;
  settlementReasonCashMissing: string;
  settlementReasonCashSurplus: string;
  settlementReasonOther: string;
  settlementReasonRequired: string;
  settlementReasonOtherNoteRequired: string;
  settlementReopenButton: string;
  settlementReopenTitle: string;
  settlementReopenReason: string;
  settlementReopenReasonRequired: string;
  settlementReopenHint: string;
  settlementReopened: string;
  settlementReopenSaveError: string;
  settlementReopening: string;
  settlementReopenedBy: string;
  settlementReopenedAt: string;
  settlementTabOverview: string;
  settlementTabLedgers: string;
  settlementExpenses: string;
  settlementNoInvoices: string;
  settlementNoExpenses: string;
}

export type DailySummaryTranslate = (
  key: string,
  options?: Record<string, unknown>,
) => string;

export function getDailySummaryLabels(
  isArabic: boolean,
  t?: DailySummaryTranslate,
): DailySummaryLabels {
  const translate: DailySummaryTranslate =
    t ??
    (i18n.getFixedT(
      isArabic ? "ar" : "en",
      "daily",
    ) as unknown as DailySummaryTranslate);
  const s = (key: string) => String(translate(`daily:${key}`));
  return {
    expenseLines: (n) => translate("daily:expenseLines", { count: n }),
    pendingExpensesLine: (count, total) =>
      translate("daily:pendingExpensesLine", {
        count,
        total: formatCurrency(total),
      }),
    closeReport: s("closeReport"),
    refresh: s("refresh"),
    prevDay: s("prevDay"),
    nextDay: s("nextDay"),
    today: s("today"),
    pickDate: s("pickDate"),
    dayVerdict: s("dayVerdict"),
    verdictProfit: s("verdictProfit"),
    verdictLoss: s("verdictLoss"),
    verdictInProgress: s("verdictInProgress"),
    verdictNoActivity: s("verdictNoActivity"),
    daySubline: (invoiceCount, shiftCount) =>
      translate("daily:daySubline", { invoiceCount, shiftCount }),
    expenseRatio: s("expenseRatio"),
    allShiftsClosed: s("allShiftsClosed"),
    shiftStillOpen: s("shiftStillOpen"),
    noShiftsRecorded: s("noShiftsRecorded"),
    avgTicket: s("avgTicket"),
    openClosedShort: (closed, open) =>
      translate("daily:openClosedShort", { closed, open }),
    hoursAbbr: s("hoursAbbr"),
    minutesAbbr: s("minutesAbbr"),
    shareOfDay: s("shareOfDay"),
    by: s("by"),
    loadErrorTitle: s("loadErrorTitle"),
    loadErrorHint: s("loadErrorHint"),
    retry: s("retry"),
    emptyPickDate: s("emptyPickDate"),
    headcount: s("headcount"),
    cashVsNonCash: s("cashVsNonCash"),
    nonCash: s("nonCash"),
    discountsRefunds: s("discountsRefunds"),
    openingCash: s("openingCash"),
    closingCash: s("closingCash"),
    surplus: s("surplus"),
    shortage: s("shortage"),
    dailyView: s("dailyView"),
    detailedShiftsView: s("detailedShiftsView"),
    archiveView: s("archiveView"),
    showDetails: s("showDetails"),
    hideDetails: s("hideDetails"),
    unattributedSales: s("unattributedSales"),
    dayStateOpen: s("dayStateOpen"),
    dayStateClosed: s("dayStateClosed"),
    dayStateFuture: s("dayStateFuture"),
    openShifts: s("openShifts"),
    generatedAt: s("generatedAt"),
    timezone: s("timezone"),
    currency: s("currency"),
    openedAt: s("openedAt"),
    closedAt: s("closedAt"),
    duration: s("duration"),
    invoices: s("invoices"),
    cashDifference: s("cashDifference"),
    discountTotal: s("discountTotal"),
    employee: s("employee"),
    status: s("status"),
    archiveTitle: s("archiveTitle"),
    archiveRange: s("archiveRange"),
    archiveLoading: s("archiveLoading"),
    archiveEmpty: s("archiveEmpty"),
    archiveError: s("archiveError"),
    archiveChartTitle: s("archiveChartTitle"),
    archiveChartSales: s("archiveChartSales"),
    archiveChartNetProfit: s("archiveChartNetProfit"),
    compareTitle: s("compareTitle"),
    compareSales: s("compareSales"),
    compareProfit: s("compareProfit"),
    compareExpenses: s("compareExpenses"),
    compareInvoices: s("compareInvoices"),
    shiftDetailsTitle: s("shiftDetailsTitle"),
    settlementTitle: s("settlementTitle"),
    settlementSubtitle: s("settlementSubtitle"),
    settlementExpected: s("settlementExpected"),
    settlementExpectedCounted: s("settlementExpectedCounted"),
    settlementActual: s("settlementActual"),
    settlementVariance: s("settlementVariance"),
    settlementNetFlow: s("settlementNetFlow"),
    settlementSettled: s("settlementSettled"),
    settlementShortage: s("settlementShortage"),
    settlementOverage: s("settlementOverage"),
    settlementUnsettled: s("settlementUnsettled"),
    settlementSettleButton: s("settlementSettleButton"),
    settlementCountedCash: s("settlementCountedCash"),
    settlementNote: s("settlementNote"),
    settlementConfirm: s("settlementConfirm"),
    settlementNoShifts: s("settlementNoShifts"),
    settlementDate: s("settlementDate"),
    settlementEmployee: s("settlementEmployee"),
    settlementOpened: s("settlementOpened"),
    settlementClosed: s("settlementClosed"),
    settlementDuration: s("settlementDuration"),
    settlementInvoices: s("settlementInvoices"),
    settlementCashIn: s("settlementCashIn"),
    settlementCashOut: s("settlementCashOut"),
    settlementStatus: s("settlementStatus"),
    settlementMoveIn: s("settlementMoveIn"),
    settlementMoveOut: s("settlementMoveOut"),
    settlementMovementType: s("settlementMovementType"),
    settlementMovementAmount: s("settlementMovementAmount"),
    settlementMovementTime: s("settlementMovementTime"),
    settlementExport: s("settlementExport"),
    settlementEyebrow: s("settlementEyebrow"),
    settlementPrint: s("settlementPrint"),
    settlementDaySummary: s("settlementDaySummary"),
    settlementCountedProgress: s("settlementCountedProgress"),
    settlementProgress: (counted, total) =>
      translate("daily:settlementProgress", { counted, total }),
    settlementPending: (count) =>
      translate("daily:settlementPending", { count }),
    settlementSearchPlaceholder: s("settlementSearchPlaceholder"),
    settlementFilterStatus: s("settlementFilterStatus"),
    settlementAllStatuses: s("settlementAllStatuses"),
    settlementSort: s("settlementSort"),
    settlementSortLatest: s("settlementSortLatest"),
    settlementSortVarianceDesc: s("settlementSortVarianceDesc"),
    settlementSortVarianceAsc: s("settlementSortVarianceAsc"),
    settlementResults: (shown, total) =>
      translate("daily:settlementResults", { shown, total }),
    settlementClearFilters: s("settlementClearFilters"),
    settlementShift: (id) => translate("daily:settlementShift", { id }),
    settlementShiftId: s("settlementShiftId"),
    settlementDirection: s("settlementDirection"),
    settlementDetailsTitle: s("settlementDetailsTitle"),
    settlementDetailsHint: s("settlementDetailsHint"),
    settlementSales: s("settlementSales"),
    settlementMovements: s("settlementMovements"),
    settlementMovementsHint: s("settlementMovementsHint"),
    settlementNoMovements: s("settlementNoMovements"),
    settlementReference: s("settlementReference"),
    settlementNotes: s("settlementNotes"),
    settlementMethod: s("settlementMethod"),
    settlementRecorded: s("settlementRecorded"),
    settlementRecordedHint: s("settlementRecordedHint"),
    settlementPreviewVariance: s("settlementPreviewVariance"),
    settlementVarianceRule: s("settlementVarianceRule"),
    settlementCountedHint: s("settlementCountedHint"),
    settlementCancel: s("settlementCancel"),
    settlementSaving: s("settlementSaving"),
    settlementSaved: s("settlementSaved"),
    settlementSaveError: s("settlementSaveError"),
    settlementInvalidAmount: s("settlementInvalidAmount"),
    settlementAlreadyCounted: s("settlementAlreadyCounted"),
    settlementExportEmpty: s("settlementExportEmpty"),
    settlementExportSuccess: s("settlementExportSuccess"),
    settlementExportError: s("settlementExportError"),
    settlementPrintError: s("settlementPrintError"),
    settlementPrintTitle: (date) =>
      translate("daily:settlementPrintTitle", { date }),
    settlementPrintFooter: s("settlementPrintFooter"),
    settlementPreparedBy: s("settlementPreparedBy"),
    settlementApprovedBy: s("settlementApprovedBy"),
    settlementGeneratedAt: s("settlementGeneratedAt"),
    settlementLoadErrorTitle: s("settlementLoadErrorTitle"),
    settlementStalePreviousDayData: s("settlementStalePreviousDayData"),
    settlementStaleUpdateFailed: s("settlementStaleUpdateFailed"),
    settlementNoMatch: s("settlementNoMatch"),
    settlementNoMatchHint: s("settlementNoMatchHint"),
    settlementNoShiftsHint: s("settlementNoShiftsHint"),
    settlementCloseDetails: s("settlementCloseDetails"),
    settlementApproval: s("settlementApproval"),
    settlementApproved: s("settlementApproved"),
    settlementPendingApproval: s("settlementPendingApproval"),
    settlementApprovalProgress: s("settlementApprovalProgress"),
    settlementApprovalSummary: (approved, counted) =>
      translate("daily:settlementApprovalSummary", { approved, counted }),
    settlementAuditTitle: s("settlementAuditTitle"),
    settlementSettledBy: s("settlementSettledBy"),
    settlementSettledAt: s("settlementSettledAt"),
    settlementApprovedAt: s("settlementApprovedAt"),
    settlementLegacyAudit: s("settlementLegacyAudit"),
    settlementApproveButton: s("settlementApproveButton"),
    settlementApproveTitle: s("settlementApproveTitle"),
    settlementApprovalNote: s("settlementApprovalNote"),
    settlementApprovalNoteRequired: s("settlementApprovalNoteRequired"),
    settlementApprovalHint: s("settlementApprovalHint"),
    settlementApproving: s("settlementApproving"),
    settlementApprovalSaved: s("settlementApprovalSaved"),
    settlementApprovalSaveError: s("settlementApprovalSaveError"),
    settlementAlreadyApproved: s("settlementAlreadyApproved"),
    settlementApprovalRequiredNote: s("settlementApprovalRequiredNote"),
    settlementPermissionDenied: s("settlementPermissionDenied"),
    settlementShowMoreMovements: (remaining) =>
      translate("daily:settlementShowMoreMovements", { remaining }),
    settlementAllMovementsShown: s("settlementAllMovementsShown"),
    settlementDayView: s("settlementDayView"),
    settlementArchiveView: s("settlementArchiveView"),
    settlementArchiveHint: s("settlementArchiveHint"),
    settlementArchiveRange: (end, start) =>
      translate("daily:settlementArchiveRange", { end, start }),
    settlementArchiveEmpty: s("settlementArchiveEmpty"),
    settlementArchiveLoadError: s("settlementArchiveLoadError"),
    settlementArchiveShifts: (count) =>
      translate("daily:settlementArchiveShifts", { count }),
    settlementArchiveDays: (count) =>
      translate("daily:settlementArchiveDays", { count }),
    settlementArchiveCounted: (count) =>
      translate("daily:settlementArchiveCounted", { count }),
    settlementArchiveApproved: (count) =>
      translate("daily:settlementArchiveApproved", { count }),
    settlementArchiveOpenDay: s("settlementArchiveOpenDay"),
    settlementArchivePrevMonth: s("settlementArchivePrevMonth"),
    settlementArchiveNextMonth: s("settlementArchiveNextMonth"),
    settlementArchiveLegend: s("settlementArchiveLegend"),
    settlementCompareLedger: s("settlementCompareLedger"),
    settlementCompareLedgerHint: s("settlementCompareLedgerHint"),
    settlementEmptyDayTitle: s("settlementEmptyDayTitle"),
    settlementEmptyDayHint: s("settlementEmptyDayHint"),
    settlementGoToArchive: s("settlementGoToArchive"),
    settlementKeyboardHint: s("settlementKeyboardHint"),
    settlementArchiveNoShifts: s("settlementArchiveNoShifts"),
    settlementArchiveUnsettled: s("settlementArchiveUnsettled"),
    settlementArchivePartial: s("settlementArchivePartial"),
    settlementArchivePendingApproval: s("settlementArchivePendingApproval"),
    settlementUncounted: s("settlementUncounted"),
    settlementDenominationsTitle: s("settlementDenominationsTitle"),
    settlementDenominationsHint: s("settlementDenominationsHint"),
    settlementDenominationsTotal: s("settlementDenominationsTotal"),
    settlementDenominationsClear: s("settlementDenominationsClear"),
    settlementDenominationsMismatch: s("settlementDenominationsMismatch"),
    settlementDenominationCount: s("settlementDenominationCount"),
    settlementVarianceReason: s("settlementVarianceReason"),
    settlementReasonCountingError: s("settlementReasonCountingError"),
    settlementReasonUnrecordedExpense: s("settlementReasonUnrecordedExpense"),
    settlementReasonUnrecordedIncome: s("settlementReasonUnrecordedIncome"),
    settlementReasonCashMissing: s("settlementReasonCashMissing"),
    settlementReasonCashSurplus: s("settlementReasonCashSurplus"),
    settlementReasonOther: s("settlementReasonOther"),
    settlementReasonRequired: s("settlementReasonRequired"),
    settlementReasonOtherNoteRequired: s("settlementReasonOtherNoteRequired"),
    settlementReopenButton: s("settlementReopenButton"),
    settlementReopenTitle: s("settlementReopenTitle"),
    settlementReopenReason: s("settlementReopenReason"),
    settlementReopenReasonRequired: s("settlementReopenReasonRequired"),
    settlementReopenHint: s("settlementReopenHint"),
    settlementReopened: s("settlementReopened"),
    settlementReopenSaveError: s("settlementReopenSaveError"),
    settlementReopening: s("settlementReopening"),
    settlementReopenedBy: s("settlementReopenedBy"),
    settlementReopenedAt: s("settlementReopenedAt"),
    settlementTabOverview: s("settlementTabOverview"),
    settlementTabLedgers: s("settlementTabLedgers"),
    settlementExpenses: s("settlementExpenses"),
    settlementNoInvoices: s("settlementNoInvoices"),
    settlementNoExpenses: s("settlementNoExpenses"),
  };
}
