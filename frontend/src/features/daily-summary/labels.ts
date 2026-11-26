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
};

export function getDailySummaryLabels(isArabic: boolean): DailySummaryLabels {
  return isArabic ? AR : EN;
}
