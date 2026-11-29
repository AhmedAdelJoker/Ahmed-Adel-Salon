/**
 * Literal UI strings for the daily-summary close report.
 *
 * The owner locale files are the source of truth for shared strings; anything
 * only this page needs ships here as an ar/en pair so the screen stays fully
 * bilingual without touching the locked locale files. Arabic is the default,
 * matching the rest of the product.
 */
import { formatCurrency } from "@/lib/core/utils";
export interface DailySummaryLabels {
  /** Eyebrow above the date readout. */
  closeReport: string;
  /** aria-label for the icon-only refresh button. */
  refresh: string;
  /** aria-label for the previous-day stepper button. */
  prevDay: string;
  /** aria-label for the next-day stepper button. */
  nextDay: string;
  /** "Today" jump button (also used as the today chip). */
  today: string;
  /** aria-label for the date input. */
  pickDate: string;
  /** Eyebrow over the day verdict. */
  dayVerdict: string;
  verdictProfit: string;
  verdictLoss: string;
  verdictInProgress: string;
  verdictNoActivity: string;
  /** e.g. "12 invoices • 3 shifts". */
  daySubline: (invoiceCount: number, shiftCount: number) => string;
  /** Caption for the expenses-vs-revenue meter. */
  expenseRatio: string;
  allShiftsClosed: string;
  shiftStillOpen: string;
  noShiftsRecorded: string;
  /** Label for the average-ticket figure. */
  avgTicket: string;
  expenseLines: (n: number) => string;
  /** Sub-line: count + amount of expenses awaiting approval. */
  pendingExpensesLine: (count: number, total: number) => string;
  openClosedShort: (open: number, closed: number) => string;
  hoursAbbr: string;
  minutesAbbr: string;
  /** Share of the day's revenue attributed to one shift. */
  shareOfDay: string;
  by: string;
  loadErrorTitle: string;
  loadErrorHint: string;
  retry: string;
  /** Hint appended to section empty-state messages. */
  emptyPickDate: string;

  // ——— Page-local strings (not in the locked locale files) ———
  /** KPI tile: number of distinct people on shifts this day. */
  headcount: string;
  /** KPI tile label: the cash-out / non-cash-out split of expenses. */
  cashVsNonCash: string;
  /** Sub-line of the cash-vs-non-cash KPI: the non-cash share. */
  nonCash: string;
  /** KPI tile label — the backend does not track discounts/refunds yet. */
  discountsRefunds: string;
  /** Shift card: cash drawn at shift start (when the payload carries it). */
  openingCash: string;
  /** Shift card: cash held at shift close (when the payload carries it). */
  closingCash: string;
  /** Surplus badge: closing cash above the expected amount. */
  surplus: string;
  /** Shortage badge: closing cash below the expected amount. */
  shortage: string;
  // ——— View modes, detailed shifts & archive (professional redesign) ———
  /** Toggle: compact shift rows. */
  dailyView: string;
  /** Toggle: detailed per-shift table. */
  detailedShiftsView: string;
  /** Toggle: multi-day archive. */
  archiveView: string;
  /** Show a shift's full details. */
  showDetails: string;
  /** Hide a shift's full details. */
  hideDetails: string;
  /** Line: revenue not attached to any shift. */
  unattributedSales: string;
  /** Badge label for day state. */
  dayStateOpen: string;
  dayStateClosed: string;
  dayStateFuture: string;
  /** Count of currently-open shifts. */
  openShifts: string;
  /** Timestamp the report was generated. */
  generatedAt: string;
  /** Salon timezone. */
  timezone: string;
  /** Currency unit. */
  currency: string;
  /** Shift detail: opening time. */
  openedAt: string;
  /** Shift detail: closing time. */
  closedAt: string;
  /** Shift detail: duration. */
  duration: string;
  /** Shift detail: invoices. */
  invoices: string;
  /** Shift detail: cash difference. */
  cashDifference: string;
  /** Shift detail: discount. */
  discountTotal: string;
  /** Shift detail: employee. */
  employee: string;
  /** Shift detail: status. */
  status: string;
  /** Archive: heading. */
  archiveTitle: string;
  /** Archive: range hint. */
  archiveRange: string;
  /** Archive: loading. */
  archiveLoading: string;
  /** Archive: empty. */
  archiveEmpty: string;
  /** Archive: error. */
  archiveError: string;
  /** Section heading for the detailed shifts table. */
  shiftDetailsTitle: string;
  // ——— Cashbox settlement ———
  settlementTitle: string;
  settlementSubtitle: string;
  settlementExpected: string;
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
}

const AR: DailySummaryLabels = {
  closeReport: "تقرير إغلاق اليومية",
  refresh: "تحديث البيانات",
  prevDay: "اليوم السابق",
  nextDay: "اليوم التالي",
  today: "اليوم",
  pickDate: "اختر التاريخ",
  dayVerdict: "خلاصة اليوم",
  verdictProfit: "يوم رابح",
  verdictLoss: "يوم بخسارة",
  verdictInProgress: "اليوم قيد العمل",
  verdictNoActivity: "لا توجد أنشطة هذا اليوم",
  daySubline: (invoiceCount, shiftCount) =>
    `${invoiceCount} فاتورة • ${shiftCount} وردية`,
  expenseRatio: "المصروفات من الإيرادات",
  allShiftsClosed: "أُغلقت جميع الورديات",
  shiftStillOpen: "وردية ما زالت مفتوحة",
  noShiftsRecorded: "لا توجد ورديات",
  avgTicket: "متوسط الفاتورة",
  expenseLines: (n) => `${n} بند مصروفي`,
  pendingExpensesLine: (count, total) =>
    `${count} بند بانتظار الاعتماد · ${formatCurrency(total)}`,
  openClosedShort: (open, closed) => `${open} نشطة • ${closed} مغلقة`,
  hoursAbbr: "س",
  minutesAbbr: "د",
  shareOfDay: "من إيراد اليوم",
  by: "بواسطة",
  loadErrorTitle: "تعذر تحميل الملخص",
  loadErrorHint: "تحقق من الاتصال بالخادم ثم حاول مرة أخرى.",
  retry: "إعادة المحاولة",
  emptyPickDate: "استخدم شريط التاريخ أعلاه للانتقال إلى يوم آخر.",
  headcount: "عدد الموظفين",
  cashVsNonCash: "النقدية مقابل غير النقدية",
  nonCash: "غير نقدية",
  discountsRefunds: "الخصومات والاستردادات",
  openingCash: "النقدية عند الافتتاح",
  closingCash: "النقدية عند الإغلاق",
  surplus: "فائض",
  shortage: "عجز",
  dailyView: "الملخص",
  detailedShiftsView: "تفاصيل الورديات",
  archiveView: "الأرشيف",
  showDetails: "عرض التفاصيل",
  hideDetails: "إخفاء التفاصيل",
  unattributedSales: "فاتورة خارج أي وردية",
  dayStateOpen: "مفتوح",
  dayStateClosed: "مغلق",
  dayStateFuture: "مستقبلي",
  openShifts: "وردية مفتوحة",
  generatedAt: "آخر تحديث",
  timezone: "التوقيت",
  currency: "العملة",
  openedAt: "بداية",
  closedAt: "نهاية",
  duration: "المدة",
  invoices: "الفواتير",
  cashDifference: "فرق نقدية",
  discountTotal: "خصم",
  employee: "الموظف",
  status: "الحالة",
  archiveTitle: "أرشيف الأيام",
  archiveRange: "آخر ٣٠ يومًا · كل يوم يفتح على تفاصيله ووردياته",
  archiveLoading: "جارٍ تحميل الأرشيف…",
  archiveEmpty: "لا توجد أيام في هذا النطاق",
  archiveError: "تعذّر تحميل الأرشيف",
  shiftDetailsTitle: "تفاصيل كل ورديات اليوم",
  settlementTitle: "تسوية الدرج",
  settlementSubtitle: "تسوية الدرج اليومي مقابل دفتر الصندوق — 예상 مقابل الفعلي، وفارق، وتسوية.",
  settlementExpected: "المتوقع",
  settlementActual: "المحصول عليه",
  settlementVariance: "الفارق",
  settlementNetFlow: "صافي تدفق النقدية",
  settlementSettled: "مُسوّى",
  settlementShortage: "عجز",
  settlementOverage: "فائض",
  settlementUnsettled: "غير مُسوّى",
  settlementSettleButton: "تسوية",
  settlementCountedCash: "النقدية المحصاة",
  settlementNote: "ملاحظة التسوية",
  settlementConfirm: "تأكيد",
  settlementNoShifts: "لا توجد ورديات لهذا اليوم",
  settlementDate: "التاريخ",
  settlementEmployee: "الموظف",
  settlementOpened: "الفتح",
  settlementClosed: "الإغلاق",
  settlementDuration: "المدة",
  settlementInvoices: "الفواتير",
  settlementCashIn: "داخل",
  settlementCashOut: "خارج",
  settlementStatus: "الحالة",
  settlementMoveIn: "داخل",
  settlementMoveOut: "خارج",
  settlementMovementType: "النوع",
  settlementMovementAmount: "المبلغ",
  settlementMovementTime: "الوقت",
  settlementExport: "تصدير CSV",
};

const EN: DailySummaryLabels = {
  closeReport: "Daily close report",
  refresh: "Refresh data",
  prevDay: "Previous day",
  nextDay: "Next day",
  today: "Today",
  pickDate: "Pick date",
  dayVerdict: "Day verdict",
  verdictProfit: "Profitable day",
  verdictLoss: "Day in the red",
  verdictInProgress: "Day still in progress",
  verdictNoActivity: "No activity this day",
  daySubline: (invoiceCount, shiftCount) =>
    `${invoiceCount} invoices • ${shiftCount} shifts`,
  expenseRatio: "Expenses / revenue",
  allShiftsClosed: "All shifts closed",
  shiftStillOpen: "A shift is still open",
  noShiftsRecorded: "No shifts recorded",
  avgTicket: "Avg. ticket",
  expenseLines: (n) => `${n} expense ${n === 1 ? "line" : "lines"}`,
  pendingExpensesLine: (count, total) =>
    `${count} expense ${count === 1 ? "line" : "lines"} pending approval · ${formatCurrency(total)}`,
  openClosedShort: (open, closed) => `${open} open • ${closed} closed`,
  hoursAbbr: "h",
  minutesAbbr: "m",
  shareOfDay: "of day sales",
  by: "by",
  loadErrorTitle: "Couldn't load the summary",
  loadErrorHint: "Check the server connection, then try again.",
  retry: "Try again",
  emptyPickDate: "Use the date bar above to jump to another day.",
  headcount: "Headcount",
  cashVsNonCash: "Cash vs non-cash",
  nonCash: "Non-cash",
  discountsRefunds: "Discounts / refunds",
  openingCash: "Opening cash",
  closingCash: "Closing cash",
  surplus: "Surplus",
  shortage: "Shortage",
  dailyView: "Summary",
  detailedShiftsView: "Shift details",
  archiveView: "Archive",
  showDetails: "Show details",
  hideDetails: "Hide details",
  unattributedSales: "Invoice outside any shift",
  dayStateOpen: "Open",
  dayStateClosed: "Closed",
  dayStateFuture: "Future",
  openShifts: "Open shifts",
  generatedAt: "Last updated",
  timezone: "Timezone",
  currency: "Currency",
  openedAt: "Opened",
  closedAt: "Closed",
  duration: "Duration",
  invoices: "Invoices",
  cashDifference: "Cash difference",
  discountTotal: "Discount",
  employee: "Employee",
  status: "Status",
  archiveTitle: "Day archive",
  archiveRange: "Last 30 days · each day opens to its details and shifts",
  archiveLoading: "Loading archive…",
  archiveEmpty: "No days in this range",
  archiveError: "Couldn't load the archive",
  shiftDetailsTitle: "All shifts for the day, in detail",
  settlementTitle: "Drawer Settlement",
  settlementSubtitle: "Settle the drawer against the cashbook ledger — expected vs actual, variance, and settlement.",
  settlementExpected: "Expected",
  settlementActual: "Actual",
  settlementVariance: "Variance",
  settlementNetFlow: "Net cash flow",
  settlementSettled: "Settled",
  settlementShortage: "Shortage",
  settlementOverage: "Overage",
  settlementUnsettled: "Unsettled",
  settlementSettleButton: "Settle",
  settlementCountedCash: "Counted cash",
  settlementNote: "Settlement note",
  settlementConfirm: "Confirm",
  settlementNoShifts: "No shifts for this day",
  settlementDate: "Date",
  settlementEmployee: "Employee",
  settlementOpened: "Opened",
  settlementClosed: "Closed",
  settlementDuration: "Duration",
  settlementInvoices: "Invoices",
  settlementCashIn: "In",
  settlementCashOut: "Out",
  settlementStatus: "Status",
  settlementMoveIn: "In",
  settlementMoveOut: "Out",
  settlementMovementType: "Type",
  settlementMovementAmount: "Amount",
  settlementMovementTime: "Time",
  settlementExport: "Export CSV",
};

export function getDailySummaryLabels(isArabic: boolean): DailySummaryLabels {
  return isArabic ? AR : EN;
}
