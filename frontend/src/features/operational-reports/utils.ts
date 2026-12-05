/**
 * Operational reports — pure helpers.
 *
 * The salon-local time primitives live in `@/lib/format/salonTime` and are
 * re-exported here, because the financial report needs exactly the same
 * calendar-day bucketing and two copies of a timezone rule are one bug away
 * from disagreeing.
 *
 * What stays here is what only this feature knows about: how a cashbox
 * movement is classified, how an invoice line's revenue is read, and how a
 * payment method or a transaction type is named.
 */

export {
  SALON_TIMEZONE,
  dayKeys,
  daySpan,
  longDayLabel,
  parseDayKey,
  parseHourOfDay,
  parseServerStamp,
  salonDayKey,
  salonHour,
  salonTime,
  shiftDayKey,
  shortDayLabel,
  toDayKey,
} from "@/lib/format/salonTime";

/** Numeric coercion that never yields `NaN`. */
export function safeNum(value: unknown, fallback = 0): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

/**
 * Cashbox movements that are balance movements, never revenue or cost.
 *
 * `salary_advance_reversal` is deliberately *not* here: it is the return of a
 * previously counted outflow, so it must reduce expenses rather than disappear
 * as an internal transfer. Deleting an advance used to leave the original
 * outflow counted and the reversal excluded, which inflated costs forever.
 */
export const INTERNAL_TRANSFER_TYPES = new Set([
  "manual_deposit",
  "manual_withdraw",
  "opening_balance",
  "settlement",
  "internal_transfer",
  "cash_transfer",
  "vault_transfer",
]);

export function isInternalTransfer(type: unknown): boolean {
  return INTERNAL_TRANSFER_TYPES.has(String(type ?? "").trim().toLowerCase());
}

export function isSalaryAdvanceReversal(type: unknown): boolean {
  return String(type ?? "").trim().toLowerCase() === "salary_advance_reversal";
}

export function isManualDeposit(type: unknown): boolean {
  return String(type ?? "").trim().toLowerCase() === "manual_deposit";
}

export function isManualWithdraw(type: unknown): boolean {
  return String(type ?? "").trim().toLowerCase() === "manual_withdraw";
}

/** A voided cashbox movement. */
export function isVoidedTxn(row: Record<string, unknown>): boolean {
  if (row == null) return false;
  if (row.is_voided === true) return true;
  if (typeof row.is_voided === "string") {
    const raw = row.is_voided.toLowerCase();
    return raw === "1" || raw === "true";
  }
  if (Number(row.is_voided) === 1) return true;
  const status = String(row.status ?? "").toLowerCase();
  return status === "voided" || status === "cancelled" || status === "canceled";
}

/**
 * A voided invoice.
 *
 * `is_closed` is the cancel/void flag on the invoice model — the backend
 * excludes `is_closed == True` from its own sales summary for exactly this
 * reason, so a report that counts them is inconsistent with the rest of the
 * product.
 */
export function isVoidedInvoice(row: Record<string, unknown>): boolean {
  if (row == null) return false;
  if (row.is_closed === true) return true;
  if (Number(row.is_closed) === 1) return true;
  const status = String(row.status ?? "").toLowerCase();
  return status === "closed" || status === "voided" || status === "cancelled" || status === "canceled";
}

/**
 * Line-item revenue.
 *
 * `total_price` is authoritative even when it is zero: a 100%-discounted line
 * is a free line, not a missing value. The old helper treated `0` as absent
 * and re-multiplied `unit_price × quantity`, turning every giveaway into
 * revenue. Only a genuinely missing field falls back to unit × quantity.
 */
export function itemRevenue(item: Record<string, unknown>): number {
  const total = item.total_price;
  if (total !== null && total !== undefined && total !== "") {
    return safeNum(total);
  }
  const unit = safeNum(item.unit_price);
  const qty = safeNum(item.quantity, 1);
  return unit * (qty > 0 ? qty : 1);
}

/** Line quantity, defaulting to one when the source omits or zeroes it. */
export function itemQuantity(item: Record<string, unknown>): number {
  const qty = safeNum(item.quantity, 1);
  return qty > 0 ? qty : 1;
}

export type InvoiceLineKind = "service" | "product";

/**
 * Service or product?
 *
 * `service_id` and `product_id` are the discriminator; the display name is
 * free text and cannot be trusted. A row with both ids is treated as a
 * service, and a row with neither keeps the legacy service behaviour so old
 * invoices still reconcile.
 */
export function invoiceLineKind(line: Record<string, unknown>): InvoiceLineKind {
  const productId = Number(line.product_id);
  const serviceId = Number(line.service_id);
  const hasProduct = Number.isFinite(productId) && productId > 0;
  const hasService = Number.isFinite(serviceId) && serviceId > 0;
  return hasProduct && !hasService ? "product" : "service";
}

export function invoiceLineId(line: Record<string, unknown>): number | null {
  const raw = invoiceLineKind(line) === "product" ? line.product_id : line.service_id;
  const id = Number(raw);
  return Number.isFinite(id) && id > 0 ? id : null;
}

/** Grouping key that survives spacing and diacritic drift in legacy names. */
export function normalizeServiceName(name: unknown): string {
  return String(name ?? "")
    .normalize("NFKC")
    .replace(/[\u064B-\u065F\u0670]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** Payment-method label keys, translated by the page. */
export const PAYMENT_METHOD_KEYS: Record<string, string> = {
  cash: "opRep.methods.cash",
  card: "opRep.methods.card",
  credit_card: "opRep.methods.card",
  visa: "opRep.methods.visa",
  mastercard: "opRep.methods.mastercard",
  wallet: "opRep.methods.wallet",
  instapay: "opRep.methods.instapay",
  bank_transfer: "opRep.methods.bankTransfer",
  bank_card: "opRep.methods.card",
  vodafone_cash: "opRep.methods.vodafoneCash",
  orange_money: "opRep.methods.orangeMoney",
  non_cash: "opRep.methods.nonCash",
};

/** Fallback key for an unknown payment method. */
export const PAYMENT_METHOD_FALLBACK_KEY = "opRep.methods.other";

export function paymentMethodKey(method: unknown): string {
  const raw = String(method ?? "").trim().toLowerCase();
  if (!raw) return PAYMENT_METHOD_FALLBACK_KEY;
  return PAYMENT_METHOD_KEYS[raw] ?? PAYMENT_METHOD_FALLBACK_KEY;
}

/**
 * How an invoice was actually paid.
 *
 * A split payment is stored in `invoice.payments[]`; the invoice-level
 * `payment_method` is only the primary method. Reading the primary method
 * alone put a 500 cash + 500 card ticket entirely on cash.
 */
export function invoicePaymentSplits(
  invoice: Record<string, unknown>,
): Array<{ method: string; amount: number }> {
  const payments = Array.isArray(invoice.payments) ? invoice.payments : [];
  const splits = payments
    .map((payment: Record<string, unknown>) => ({
      method: String(payment?.payment_method ?? payment?.method ?? "").trim(),
      amount: safeNum(payment?.amount),
    }))
    .filter((split) => split.amount > 0);
  if (splits.length) return splits;
  return [
    {
      method: String(invoice.payment_method ?? "cash"),
      amount: safeNum(invoice.total_amount ?? invoice.total ?? invoice.net_total),
    },
  ];
}

/**
 * Cashbox transaction type → label key.
 *
 * The movement carries a `type` (`invoice_payment`, `expense_payment`, …), not
 * a `category` — the old report read `t.category`, which is always undefined,
 * so every expense collapsed into a single "عام" slice.
 */
export const TRANSACTION_TYPE_KEYS: Record<string, string> = {
  invoice_payment: "opRep.types.invoicePayment",
  invoice: "opRep.types.invoicePayment",
  expense_payment: "opRep.types.expensePayment",
  expense: "opRep.types.expensePayment",
  payroll_payment: "opRep.types.payrollPayment",
  salary_payment: "opRep.types.payrollPayment",
  salary_advance: "opRep.types.salaryAdvance",
  salary_advance_reversal: "opRep.types.salaryAdvance",
  manual_deposit: "opRep.types.manualDeposit",
  manual_withdraw: "opRep.types.manualWithdraw",
  opening_balance: "opRep.types.openingBalance",
  settlement: "opRep.types.settlement",
  supplier_payment: "opRep.types.supplierPayment",
  rent: "opRep.types.rent",
  utilities: "opRep.types.utilities",
};

export const TRANSACTION_TYPE_FALLBACK_KEY = "opRep.types.other";

export function transactionTypeKey(type: unknown): string {
  const raw = String(type ?? "").trim().toLowerCase();
  if (!raw) return TRANSACTION_TYPE_FALLBACK_KEY;
  return TRANSACTION_TYPE_KEYS[raw] ?? TRANSACTION_TYPE_FALLBACK_KEY;
}

/** Appointment status → the four buckets the operations panel counts. */
export type AppointmentBucket = "completed" | "cancelled" | "noShow" | "scheduled";

const COMPLETED_STATUSES = new Set([
  "completed",
  "complete",
  "done",
  "finished",
  "invoiced",
  "served",
  "checked_out",
  "checked-out",
  "completed_unpaid",
  "ready_for_payment",
  "paid",
]);

const CANCELLED_STATUSES = new Set([
  "cancelled",
  "canceled",
  "auto_cancelled",
  "auto-cancelled",
  "autocancelled",
  "rejected",
  "declined",
  "expired",
  "void",
  "voided",
]);

const NO_SHOW_STATUSES = new Set(["no_show", "noshow", "no-show", "absent", "missed"]);

export function appointmentBucket(status: unknown): AppointmentBucket {
  const raw = String(status ?? "").trim().toLowerCase();
  if (COMPLETED_STATUSES.has(raw)) return "completed";
  if (CANCELLED_STATUSES.has(raw)) return "cancelled";
  if (NO_SHOW_STATUSES.has(raw)) return "noShow";
  return "scheduled";
}

/** Appointment status → a translated label key, including legacy variants. */
export function appointmentStatusKey(status: unknown): string {
  const raw = String(status ?? "").trim().toLowerCase();
  switch (raw) {
    case "scheduled":
    case "booked":
      return "opRep.status.scheduled";
    case "confirmed":
      return "opRep.status.confirmed";
    case "pending":
      return "opRep.status.pending";
    case "arrived":
    case "checked_in":
    case "checked-in":
      return "opRep.status.arrived";
    case "in_progress":
    case "in-progress":
      return "opRep.status.inProgress";
    case "completed":
    case "complete":
    case "done":
    case "finished":
    case "invoiced":
    case "served":
    case "checked_out":
    case "checked-out":
      return "opRep.status.completed";
    case "completed_unpaid":
      return "opRep.status.completedUnpaid";
    case "ready_for_payment":
      return "opRep.status.readyForPayment";
    case "cancelled":
    case "canceled":
      return "opRep.status.cancelled";
    case "auto_cancelled":
    case "auto-cancelled":
    case "autocancelled":
      return "opRep.status.autoCancelled";
    case "rejected":
    case "declined":
      return "opRep.status.rejected";
    case "expired":
      return "opRep.status.expired";
    case "no_show":
    case "noshow":
    case "no-show":
    case "absent":
      return "opRep.status.noShow";
    default:
      return "opRep.status.other";
  }
}

/**
 * Percentage change against a baseline; `null` when there is no baseline.
 *
 * A negative baseline is a real baseline — a month that lost 1,000 followed by
 * one that lost 500 is a 50% improvement, not "no comparison". The old helper
 * returned `null` for every `previous <= 0`, hiding exactly the periods an
 * owner needs to see.
 */
export function pctChange(current: number, previous: number): number | null {
  if (!Number.isFinite(current) || !Number.isFinite(previous) || previous === 0) return null;
  return ((current - previous) / Math.abs(previous)) * 100;
}
