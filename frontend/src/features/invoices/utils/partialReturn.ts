/**
 * Partial-return maths for the adjustment dialog.
 *
 * The server prices a return from the selected lines, not from an amount the
 * client sends: it scales the invoice total by returned_subtotal / subtotal.
 * These helpers mirror that formula so the cashier sees the same refund
 * before submitting, and cap it at what is actually still refundable
 * (payments - refunds already booked).
 */
import {
  centsToMoney,
  invoiceReturnableAmount,
  invoiceSubtotal,
  invoiceTotal,
  itemUnitPrice,
  moneyToCents,
  rowsFromInvoice,
  type InvoiceLine,
  type InvoiceRecord,
  type Money,
} from "@/features/invoices/utils/invoice";

/** A line as the adjustment endpoint expects it. */
export interface PartialReturnLine {
  invoice_item_id: number;
  quantity: number;
}

/** One line of GET /invoices/{id}/return-summary. */
export interface InvoiceReturnSummaryLine {
  invoice_item_id: number;
  quantity?: number;
  returned_quantity?: number;
  remaining_quantity?: number;
  unit_price?: Money;
}

/** Read-only return eligibility for one invoice, from the server. */
export interface InvoiceReturnSummary {
  invoice_id?: number;
  paid_amount?: Money;
  refunded_amount?: Money;
  returnable_amount?: Money;
  has_pending_request?: boolean;
  lines?: InvoiceReturnSummaryLine[];
}

export type PartialReturnIssue =
  | "noLines"
  | "lineQuantity"
  | "nothingToReturn"
  | "exceedsReturnable";

export interface PartialReturnCheck {
  issue: PartialReturnIssue | null;
  /** Refund the server would book for these lines, to the cent. */
  refundTotal: Money;
  /** Remaining refundable balance before this return. */
  returnable: Money;
  /** Remaining refundable balance after this return. */
  remainingAfter: Money;
}

/** Drop zero/blank rows and normalise ids/quantities to integers. */
export function returnQuantitiesToLines(
  quantities: Record<string, number | string> | null | undefined,
): PartialReturnLine[] {
  const lines: PartialReturnLine[] = [];
  for (const [rawId, rawQty] of Object.entries(quantities ?? {})) {
    const invoiceItemId = Number(rawId);
    const quantity = Math.floor(Number(rawQty));
    if (!Number.isInteger(invoiceItemId)) continue;
    if (!Number.isFinite(quantity) || quantity < 1) continue;
    lines.push({ invoice_item_id: invoiceItemId, quantity });
  }
  return lines;
}

function itemsById(invoice: InvoiceRecord): Map<string, InvoiceLine> {
  const map = new Map<string, InvoiceLine>();
  for (const item of rowsFromInvoice(invoice)) {
    if (item.id !== undefined && item.id !== null) map.set(String(item.id), item);
  }
  return map;
}

/**
 * Same pricing as the approval branch: refund = total × returned_subtotal /
 * subtotal, where subtotal/total are the invoice's current (post-return)
 * values and returned_subtotal uses each line's unit price. All amounts are
 * integer cents; the division rounds half-to-even like the server's Decimal
 * quantize.
 */
export function partialReturnPreview(
  invoice: InvoiceRecord | null | undefined,
  lines: PartialReturnLine[],
): { returnedSubtotal: Money; refundTotal: Money } {
  if (!invoice || lines.length === 0) {
    return { returnedSubtotal: "0.00", refundTotal: "0.00" };
  }
  const byId = itemsById(invoice);
  const returnedCents = lines.reduce(
    (sum, line) =>
      sum +
      (moneyToCents(itemUnitPrice(byId.get(String(line.invoice_item_id)))) ??
        0) *
        line.quantity,
    0,
  );
  const subtotalCents = moneyToCents(invoiceSubtotal(invoice)) ?? 0;
  const totalCents = moneyToCents(invoiceTotal(invoice)) ?? 0;
  return {
    returnedSubtotal: centsToMoney(returnedCents),
    refundTotal: centsToMoney(
      mulDivHalfEven(totalCents, returnedCents, subtotalCents),
    ),
  };
}

/**
 * `value × multiplier ÷ divisor` in integer cents, rounded half-to-even.
 * BigInt keeps the intermediate product exact; the server quantizes with
 * Decimal's default ROUND_HALF_EVEN, so the preview matches it to the cent.
 */
function mulDivHalfEven(
  value: number,
  multiplier: number,
  divisor: number,
): number {
  if (divisor <= 0) return 0;
  const product = BigInt(value) * BigInt(multiplier);
  const whole = BigInt(divisor);
  const quotient = product / whole;
  const remainder = product % whole;
  const twice = remainder * 2n;
  if (twice > whole) return Number(quotient + 1n);
  if (twice < whole) return Number(quotient);
  return Number(quotient % 2n === 0n ? quotient : quotient + 1n);
}

/**
 * Validate the return the cashier built against the server summary.
 *
 * Per-line caps come from the summary (already-returned quantities); when the
 * summary is unavailable the original quantity is the only local bound and
 * the server remains the final guard.
 */
export function validatePartialReturn(
  invoice: InvoiceRecord | null | undefined,
  lines: PartialReturnLine[],
  summary?: InvoiceReturnSummary | null,
): PartialReturnCheck {
  const returnableCents =
    summary?.returnable_amount !== undefined && summary?.returnable_amount !== null
      ? Math.max(moneyToCents(summary.returnable_amount) ?? 0, 0)
      : Math.max(moneyToCents(invoiceReturnableAmount(invoice)) ?? 0, 0);
  const returnable = centsToMoney(returnableCents);
  const base: PartialReturnCheck = {
    issue: null,
    refundTotal: "0.00",
    returnable,
    remainingAfter: returnable,
  };

  if (lines.length === 0) return { ...base, issue: "noLines" };

  const remainingById = new Map<string, number>();
  for (const line of summary?.lines ?? []) {
    remainingById.set(
      String(line.invoice_item_id),
      Math.max(Number(line.remaining_quantity) || 0, 0),
    );
  }
  for (const line of lines) {
    const cap = remainingById.get(String(line.invoice_item_id));
    if (cap !== undefined && line.quantity > cap) {
      return { ...base, issue: "lineQuantity" };
    }
  }

  const { refundTotal } = partialReturnPreview(invoice, lines);
  const refundCents = moneyToCents(refundTotal) ?? 0;
  const remainingAfter = centsToMoney(returnableCents - refundCents);
  if (!(refundCents > 0)) {
    return { ...base, issue: "nothingToReturn", refundTotal };
  }
  // Both sides are integer cents, so the cap is exact (no half-cent fudge).
  if (refundCents > returnableCents) {
    return { ...base, issue: "exceedsReturnable", refundTotal, remainingAfter };
  }
  return { issue: null, refundTotal, returnable, remainingAfter };
}
