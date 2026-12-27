import { describe, expect, it } from "vitest";

import {
  addMoney,
  centsToMoney,
  invoiceReturnableAmount,
  invoiceTotal,
  itemTotal,
  moneyToCents,
  moneyToNumber,
  subtractMoney,
  type InvoiceRecord,
} from "@/features/invoices";
import {
  partialReturnPreview,
  validatePartialReturn,
} from "@/features/invoices/utils/partialReturn";

/**
 * INV-14: invoice money crosses the API as decimal strings and the UI does
 * its arithmetic in integer minor units. These tests pin the conversion
 * helpers and the partial-return preview that mirrors the server's Decimal
 * rounding.
 */

describe("money helpers", () => {
  it("adds decimal strings exactly where float addition drifts", () => {
    expect(0.1 + 0.2).not.toBe(0.3);
    expect(addMoney("0.10", "0.20")).toBe("0.30");
    expect(addMoney("0.1", "0.2", "0.3")).toBe("0.60");
    expect(
      ["0.10", "0.20", "0.30", "0.40"].reduce(
        (sum, value) => addMoney(sum, value),
        "0.00",
      ),
    ).toBe("1.00");
  });

  it("subtracts and keeps the sign in minor units", () => {
    expect(subtractMoney("10.00", "0.10")).toBe("9.90");
    expect(subtractMoney("0.10", "0.30")).toBe("-0.20");
  });

  it("parses strings and legacy numbers into cents", () => {
    expect(moneyToCents("1234.56")).toBe(123456);
    expect(moneyToCents("0.005")).toBe(1);
    expect(moneyToCents("7")).toBe(700);
    expect(moneyToCents(1.1)).toBe(110);
    expect(moneyToCents("")).toBeNull();
    expect(moneyToCents("   ")).toBeNull();
    expect(moneyToCents("12,5")).toBeNull();
    expect(moneyToCents("abc")).toBeNull();
    expect(moneyToCents(null)).toBeNull();
    expect(moneyToCents(Number.NaN)).toBeNull();
  });

  it("renders cents back as a two-decimal string", () => {
    expect(centsToMoney(30)).toBe("0.30");
    expect(centsToMoney(123456)).toBe("1234.56");
    expect(centsToMoney(-60)).toBe("-0.60");
    expect(centsToMoney(0)).toBe("0.00");
  });

  it("exposes a display-only number conversion", () => {
    expect(moneyToNumber("12.34")).toBe(12.34);
    expect(moneyToNumber("bad")).toBe(0);
    expect(moneyToNumber(undefined)).toBe(0);
  });

  it("normalises invoice and item amounts without losing cents", () => {
    const invoice: InvoiceRecord = {
      total_amount: "100.10",
      subtotal_amount: "90",
      discount_amount: "9.90",
    };
    expect(invoiceTotal(invoice)).toBe("100.10");
    expect(invoiceTotal({ total_amount: 200 })).toBe("200.00");
    expect(invoiceTotal({})).toBe("0.00");
    expect(
      itemTotal({ unit_price: "33.33", quantity: 3 }),
    ).toBe("99.99");
    expect(
      itemTotal({ total_price: "0.1", quantity: 2 }),
    ).toBe("0.10");
  });

  it("caps a return at the net paid balance in cents", () => {
    const invoice: InvoiceRecord = {
      payments: [{ amount: "50.05" }],
      refunded_amount: "0.05",
    };
    expect(invoiceReturnableAmount(invoice)).toBe("50.00");
  });
});

describe("partial return preview rounding", () => {
  const invoice = (total: string, subtotal: string): InvoiceRecord => ({
    id: 1,
    subtotal_amount: subtotal,
    total_amount: total,
    items: [{ id: 11, unit_price: "0.01", quantity: 1 }],
  });
  const lines = [{ invoice_item_id: 11, quantity: 1 }];

  it("matches the server's half-to-even quantize on exact half cents", () => {
    // 0.15 × 0.01 / 0.10 = 0.015 → 1.5 cents; 1 is odd, so it rounds to 2.
    expect(partialReturnPreview(invoice("0.15", "0.10"), lines).refundTotal).toBe(
      "0.02",
    );
    // 0.05 × 0.01 / 0.10 = 0.005 → 0.5 cents; 0 is even, so it stays 0.
    expect(partialReturnPreview(invoice("0.05", "0.10"), lines).refundTotal).toBe(
      "0.00",
    );
  });

  it("reports the returned subtotal as money, not a float", () => {
    expect(
      partialReturnPreview(invoice("0.15", "0.10"), lines).returnedSubtotal,
    ).toBe("0.01");
  });

  it("compares the refund with the server cap as integer cents", () => {
    const check = validatePartialReturn(invoice("0.15", "0.10"), lines, {
      returnable_amount: "0.01",
    });
    expect(check.issue).toBe("exceedsReturnable");
    expect(check.refundTotal).toBe("0.02");
    expect(check.remainingAfter).toBe("-0.01");
  });
});
