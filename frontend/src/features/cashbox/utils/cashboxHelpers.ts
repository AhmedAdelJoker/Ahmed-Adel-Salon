import type { CashboxSummary, Transaction } from "@/types/cashbox";
import { chartColor } from "@/lib/core/chart";
import { getCurrency } from "@/lib/core/currency";
import { daySpan, longDayLabel, parseServerStamp, salonDayKey, salonTime } from "@/lib/format/salonTime";

export const TYPE_LABELS: Record<string, string> = {
  invoice_payment: "تحصيل فاتورة",
  expense_payment: "دفع مصروف",
  manual_deposit: "إيداع يدوي",
  manual_withdraw: "سحب يدوي",
  opening_balance: "رصيد افتتاحي",
  closing_balance: "رصيد إغلاق",
  refund: "استرداد",
  payroll_payment: "صرف راتب",
  salary_advance: "سلفة",
  settlement_correction: "تسوية درج",
};

/** Transaction type → owner namespace key. UI code passes `t` to localize. */
export const TYPE_LABEL_KEYS: Record<string, string> = {
  invoice_payment: "typeInvoice",
  expense_payment: "typeExpense",
  manual_deposit: "typeDeposit",
  manual_withdraw: "typeWithdraw",
  opening_balance: "typeOpening",
  closing_balance: "typeClosing",
  refund: "typeRefund",
  payroll_payment: "typePayroll",
  salary_advance: "typeAdvance",
  settlement_correction: "typeCorrection",
};

/** Payment method → owner namespace key. */
export const METHOD_LABEL_KEYS: Record<string, string> = {
  cash: "methodCash",
  card: "methodCard",
  bank_transfer: "methodBank",
  wallet: "methodWallet",
  non_cash: "methodNonCash",
};

type Translator = (key: string) => string;

/**
 * Accent colour per cashbox transaction type.
 *
 * Money-in is green, money-out is red, and the opening/closing balances fall
 * back to the brand and muted text. These were raw Tailwind hex, so the red for
 * withdrawals was not the theme's danger red and the pairs did not match the
 * charts on the same page.
 */
export const TYPE_COLORS: Record<string, string> = {
  manual_deposit: "var(--chart-3)",
  invoice_payment: "var(--chart-2)",
  manual_withdraw: "var(--chart-7)",
  expense_payment: "var(--chart-4)",
  refund: "var(--chart-6)",
  payroll_payment: "var(--chart-5)",
  salary_advance: "var(--warning)",
  opening_balance: "var(--primary)",
  closing_balance: "var(--text-content-secondary)",
};

export const PAYMENT_LABELS: Record<string, string> = {
  cash: "نقدي",
  card: "بطاقة",
  bank_transfer: "تحويل بنكي",
  wallet: "محفظة",
};

export function isVoided(row: Transaction): boolean {
  const v = (row as unknown as { is_voided?: unknown }).is_voided;
  return Number(v ?? 0) === 1 || v === true;
}

export function getTypeLabel(type?: string | null, t?: Translator): string {
  if (!type) return t ? t("cashbox.unspecified") : "غير محدد";
  const key = TYPE_LABEL_KEYS[type];
  if (key && t) return t(`cashbox.${key}`);
  return TYPE_LABELS[type] ?? type;
}

/** Localized payment-method label; falls back to the raw method key. */
export function getPaymentLabel(method?: string | null, t?: Translator): string {
  const key = String(method ?? "cash").trim().toLowerCase();
  const labelKey = METHOD_LABEL_KEYS[key];
  if (labelKey && t) return t(`cashbox.${labelKey}`);
  return PAYMENT_LABELS[key] ?? key;
}

export function getTypeColor(type?: string | null, idx = 0): string {
  if (type && TYPE_COLORS[type]) return TYPE_COLORS[type];
  // Unknown types fall back to the theme-aware chart palette instead of a
  // generated random hue (which produced off-palette colours per session).
  return chartColor(idx);
}

export function formatDateTimeLocal(value?: string | null): string {
  if (!value) return "\u2014";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, "0");
  const mi = String(d.getMinutes()).padStart(2, "0");
  return `${dd}/${mm}/${yyyy} ${hh}:${mi}`;
}

/**
 * Date + time of a stored server stamp on the salon's own clock.
 *
 * Stored timestamps are naive UTC; `new Date(value)` reads them in the
 * browser's zone, so an approval made at 23:30 UTC showed up 2-3 hours early
 * in Cairo (and a day early around midnight). Use this for anything the
 * server wrote, and keep `formatDateTimeLocal` only where a value is already
 * salon-local by contract.
 */
export function formatSalonDateTime(value?: string | null): string {
  const parsed = parseServerStamp(value ?? null);
  if (!parsed) return value ? String(value) : "\u2014";
  return `${salonDayKey(parsed)} ${salonTime(parsed)}`;
}

/**
 * The label of a day the endpoint bucketed.
 *
 * The insights endpoint groups by the stored date and sends "YYYY-MM-DD".
 * Parsing that with `new Date()` reads it as UTC midnight, which lands on the
 * previous day in any negative offset — the best day was printed a day late.
 * A plain day key is therefore kept as it is, and a full timestamp is folded
 * into the salon-local day first.
 */
export function salonDayLabel(day?: string | null): string {
  const raw = String(day ?? "").trim();
  if (!raw) return "";
  const key = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : salonDayKey(raw);
  return key ? longDayLabel(key) : raw;
}

/**
 * Direct cashbox → drawer-settlement shortcut for the salon-local day a
 * movement belongs to. The settlement page reads `date` as the day view and
 * `archiveMonth` so returning to the archive lands in the same month.
 */
export function cashSettlementHrefForTransaction(
  row: Pick<Transaction, "transaction_date" | "created_at">,
): string | undefined {
  const day = salonDayKey(row.transaction_date ?? row.created_at);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return undefined;
  return `/owner/cashbox-settlement?date=${day}&view=day&archiveMonth=${day.slice(0, 7)}`;
}

export function escapeCsvCell(value: unknown): string {
  const s = String(value ?? "");
  // Formula-injection guard for free-text cells (notes, references).
  const safe = typeof value === "string" && /^[\s\uFEFF]*[=+\-@|]/.test(s) ? `'${s}` : s;
  const escaped = safe.replace(/"/g, '""');
  return `"${escaped}"`;
}

/**
 * The cashbox ledger as a CSV.
 *
 * The file states its currency: a spreadsheet full of bare numbers says
 * nothing about the unit they are in, and the salon can change the currency
 * in its settings at any time.
 */
export function buildCashboxCsv(rows: Transaction[], t?: Translator, currency = getCurrency()): string {
  const tr = (key: string, fallback: string) => {
    if (!t) return fallback;
    const value = t(`cashbox.${key}`);
    // A key the locale does not carry yet comes back as the key itself, so the
    // export keeps its own wording instead of printing "cashbox.csvCurrency".
    return value && value !== `cashbox.${key}` ? value : fallback;
  };
  const headers = [
    tr("csvNo", "Transaction no."),
    tr("csvDate", "Date"),
    tr("csvDirection", "Direction"),
    tr("csvType", "Type"),
    tr("csvAmount", "Amount"),
    tr("csvMethod", "Payment method"),
    tr("csvReference", "Reference"),
    tr("csvNotes", "Notes"),
    tr("csvBalanceAfter", "Balance after"),
    tr("csvStatus", "Status"),
    tr("csvCurrency", "Currency"),
  ];
  const lines = rows.map((r) =>
    [
      escapeCsvCell(r.transaction_no ?? `#${r.id}`),
      escapeCsvCell(formatDateTimeLocal(r.transaction_date ?? r.created_at)),
      escapeCsvCell(r.direction === "in" ? tr("csvIn", "In") : tr("csvOut", "Out")),
      escapeCsvCell(getTypeLabel(r.type, t)),
      escapeCsvCell(r.amount),
      escapeCsvCell(getPaymentLabel(r.payment_method, t)),
      escapeCsvCell(r.reference_no ?? ""),
      escapeCsvCell((r.notes ?? "").replace(/\r?\n/g, " ")),
      escapeCsvCell(r.balance_after ?? ""),
      escapeCsvCell(isVoided(r) ? tr("csvVoided", "Voided") : tr("csvApproved", "Approved")),
      escapeCsvCell(currency),
    ].join(","),
  );
  return ["\uFEFF" + headers.join(","), ...lines].join("\n");
}

export function emptySummary(): CashboxSummary {
  return {
    total_in: 0,
    total_out: 0,
    cash_balance: 0,
    today_sales: 0,
    today_expenses: 0,
    today_net: 0,
    cash_in: 0,
    cash_out: 0,
    cash_balance_detail: 0,
    non_cash_in: 0,
    non_cash_out: 0,
    non_cash_balance: 0,
    cash_today_sales: 0,
    cash_today_expenses: 0,
    cash_today_net: 0,
    non_cash_today_sales: 0,
    non_cash_today_expenses: 0,
    non_cash_today_net: 0,
    drawer_balance: 0,
    drawer_open_shifts: 0,
    by_payment_method: {},
    period_label: "الكل",
    period_start: null,
    period_end: null,
    period_in: 0,
    period_out: 0,
    period_net: 0,
    period_cash_in: 0,
    period_cash_out: 0,
    period_cash_net: 0,
    period_non_cash_in: 0,
    period_non_cash_out: 0,
    period_non_cash_net: 0,
  };
}

/**
 * Translate the backend's Arabic period label (all/today/week/month/year/custom)
 * so the vault screen never shows "الكل" in English mode.
 */
export function translatePeriodLabel(raw: string | null | undefined, t: (key: string) => string): string {
  const map: Record<string, string> = {
    الكل: "periodAll",
    اليوم: "periodDay",
    "هذا الأسبوع": "periodWeek",
    "هذا الشهر": "periodMonth",
    "هذه السنة": "periodYear",
    مخصص: "custom",
  };
  const trimmed = (raw ?? "").trim();
  return map[trimmed] ? t(`cashbox.${map[trimmed]}`) : trimmed;
}

export type VaultPeriod = "all" | "day" | "week" | "month" | "year" | "custom";

/**
 * How many days the ledger pulse should look back for the selected period.
 *
 * The pulse used to ask for 30 days whatever the page was showing, so the
 * screen carried three windows at once (all-time KPIs, today's net, and a
 * 30-day pulse). Deriving the window from the period keeps every figure on
 * the page talking about the same slice of the vault. The endpoint caps the
 * window at 365 days, which is also the closest it can get to "everything".
 */
export function insightsDaysFor(period: VaultPeriod, from?: string, to?: string): number {
  if (period === "day") return 1;
  if (period === "week") return 7;
  if (period === "month") return 30;
  if (period === "year") return 365;
  if (period === "custom" && from && to) {
    const span = daySpan(from, to);
    if (span > 0) return Math.min(365, span);
  }
  // "All" is a recent-activity pulse, not a lifetime average: a 365-day mean
  // hid the salon's current run-rate behind last year's numbers.
  return 30;
}

/** One explicit date window for the whole cashbox page. */
export interface ScopeRange {
  from?: string;
  to?: string;
}

/**
 * Resolve the page scope (preset + anchor month + custom dates) into the
 * single explicit range every surface consumes — summary, insights, ledger,
 * recent movements and CSV export all slice the same window.
 *
 * The range is sent to the backend as from_date/to_date rather than as a
 * preset name: the backend's own "month"/"year" presets mean month/year
 * *to date* for the current calendar period, which cannot express an
 * archived anchor month. Explicit bounds keep the summary figures and the
 * ledger rows describing exactly the same slice.
 */
export function resolveScopeRange(
  period: VaultPeriod,
  anchor: { year: number; month: number },
  customFrom?: string,
  customTo?: string,
  todayKey: string = salonDayKey(new Date()),
): ScopeRange {
  const fmt = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  switch (period) {
    case "day":
      return { from: todayKey, to: todayKey };
    case "week": {
      const [y, m, d] = todayKey.split("-").map(Number);
      const today = new Date(y, m - 1, d);
      const monday = new Date(today);
      monday.setDate(today.getDate() - ((today.getDay() + 6) % 7));
      return { from: fmt(monday), to: todayKey };
    }
    case "month": {
      const { start, end } = monthDateRange(anchor.year, anchor.month);
      return { from: start, to: end };
    }
    case "year":
      return { from: `${anchor.year}-01-01`, to: `${anchor.year}-12-31` };
    case "custom":
      return { from: customFrom || undefined, to: customTo || undefined };
    case "all":
    default:
      return {};
  }
}

/** Stable key for a calendar month, used to match a report to a month row. */
export function monthKey(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, "0")}`;
}

/** Move a (year, month) pair by a signed number of months. */
export function shiftMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const index = year * 12 + (month - 1) + delta;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

/** Inclusive salon-date bounds for a complete calendar month. */
export function monthDateRange(year: number, month: number): { start: string; end: string } {
  const start = new Date(year, month - 1, 1);
  const end = new Date(year, month, 0);
  const fmt = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  return { start: fmt(start), end: fmt(end) };
}

/** Full month name in the interface language, e.g. "أكتوبر ٢٠٢٦". */
// One formatter per locale, not one per call: the rail formats a label for
// every month chip and row on each render.
const MONTH_FORMATTERS = new Map<string, Intl.DateTimeFormat>();
export function formatMonthLabel(year: number, month: number, language: string): string {
  const locale = language === "ar" ? "ar-EG" : "en-US";
  let formatter = MONTH_FORMATTERS.get(locale);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" });
    MONTH_FORMATTERS.set(locale, formatter);
  }
  return formatter.format(new Date(year, month - 1, 1));
}

/** Weekday label for a `YYYY-MM-DD` key without UTC date-shift surprises. */
export function weekdayLabel(dateKey: string, language: string, width: "short" | "long" = "short"): string {
  const [year, month, day] = String(dateKey).split("-").map(Number);
  if (!year || !month || !day) return dateKey;
  const locale = language === "ar" ? "ar-EG" : "en-US";
  return new Intl.DateTimeFormat(locale, { weekday: width }).format(new Date(year, month - 1, day));
}

export function getRoleMeta(role?: string | null): { label: string; color: string; bg: string } {
  const r = String(role ?? "").toLowerCase();
  if (["owner", "admin"].includes(r)) return { label: "مالك", color: "text-content-accent", bg: "bg-accent-subtle border-line-accent text-content-accent" };
  if (r === "manager") return { label: "مدير", color: "text-info-content", bg: "bg-info-bg border-info-line text-info-content" };
  if (r === "accountant") return { label: "محاسب", color: "text-warning-content", bg: "bg-warning-bg border-warning-line text-warning-content" };
  if (r === "cashier") return { label: "كاشير", color: "text-success-content", bg: "bg-success-bg border-success-line text-success-content" };
  if (r === "barber") return { label: "حلاق", color: "text-content-secondary", bg: "bg-sunken border-line text-content-secondary" };
  return { label: role || "مستخدم", color: "text-content-secondary", bg: "bg-sunken border-line text-content-secondary" };
}

export function getCreator(tx: Transaction): { name: string; role?: string | null; avatar?: string | null } {
  const u = tx.created_by_user ?? tx.user;
  if (u) {
    const name = (u.full_name || u.username || "مستخدم") as string;
    return { name, role: u.role ?? null, avatar: u.profile_image_url ?? null };
  }
  return { name: "النظام", role: null, avatar: null };
}

export function getLinkedEntity(tx: Transaction): { label: string; href?: string } | null {
  const t = String(tx.reference_type ?? "").toLowerCase();
  const id = tx.reference_id;
  const no = tx.reference_no;
  if (t === "invoice" && id) return { label: `فاتورة ${no || `#${id}`}`, href: `/invoices` };
  if (t === "expense" && id) return { label: `مصروف ${no || `#${id}`}`, href: `/expenses` };
  if (t === "payroll" && id) return { label: `راتب #${id}`, href: `/owner/payroll` };
  if (t === "pos_shift" && id) return { label: `وردية #${id}`, href: `/pos` };
  if (t === "manual" || !t) return null;
  if (no) return { label: `${t} ${no}` };
  if (id) return { label: `${t} #${id}` };
  return null;
}
