import { describe, expect, it } from "vitest";
import {
  buildCashboxCsv,
  cashSettlementHrefForTransaction,
  formatMonthLabel,
  getPaymentLabel,
  monthDateRange,
  monthKey,
  shiftMonth,
} from "@/features/cashbox/utils/cashboxHelpers";
import type { Transaction } from "@/types/cashbox";

/**
 * The monthly statement and its ledger drill-in are date/currency heavy.
 * These guard the small pure pieces: a month shift that lands on the wrong
 * December silently moves every total one year, and an unlocalized CSV looks
 * correct in Arabic and ships English-only headings with Arabic rows.
 */

const en: Record<string, string> = {
  "cashbox.methodCash": "Cash",
  "cashbox.methodCard": "Card",
  "cashbox.typeInvoice": "Invoice payment",
  "cashbox.csvNo": "Transaction no.",
  "cashbox.csvDate": "Date",
  "cashbox.csvDirection": "Direction",
  "cashbox.csvType": "Type",
  "cashbox.csvAmount": "Amount",
  "cashbox.csvMethod": "Payment method",
  "cashbox.csvReference": "Reference",
  "cashbox.csvNotes": "Notes",
  "cashbox.csvBalanceAfter": "Balance after",
  "cashbox.csvStatus": "Status",
  "cashbox.csvIn": "In",
  "cashbox.csvOut": "Out",
  "cashbox.csvVoided": "Voided",
  "cashbox.csvApproved": "Approved",
};
const t = (key: string) => en[key] ?? key;

const row: Transaction = {
  id: 7,
  transaction_no: "CASH-0007",
  reference_no: "REF-7",
  type: "invoice_payment",
  notes: null,
  payment_method: "cash",
  direction: "in",
  is_voided: 0,
  transaction_date: "2026-10-05T10:00:00",
  created_at: "2026-10-05T10:00:00",
  amount: 250,
  balance_after: 1250,
};

describe("cashbox month helpers", () => {
  it("moves across December and January in both directions", () => {
    expect(shiftMonth(2026, 12, 1)).toEqual({ year: 2027, month: 1 });
    expect(shiftMonth(2026, 1, -1)).toEqual({ year: 2025, month: 12 });
    expect(shiftMonth(2026, 7, -19)).toEqual({ year: 2024, month: 12 });
    expect(shiftMonth(2026, 7, 18)).toEqual({ year: 2028, month: 1 });
  });

  it("builds stable month keys and localized month labels", () => {
    expect(monthKey(2026, 3)).toBe("2026-03");
    expect(formatMonthLabel(2026, 3, "en")).toMatch(/March/i);
    expect(formatMonthLabel(2026, 3, "ar")).toMatch(/مارس/);
  });

  it("covers complete calendar months including leap years", () => {
    expect(monthDateRange(2024, 2)).toEqual({
      start: "2024-02-01",
      end: "2024-02-29",
    });
    expect(monthDateRange(2026, 11)).toEqual({
      start: "2026-11-01",
      end: "2026-11-30",
    });
  });

  it("builds the same-day drawer settlement shortcut in salon time", () => {
    expect(cashSettlementHrefForTransaction(row)).toBe(
      "/owner/cashbox-settlement?date=2026-10-05&view=day&archiveMonth=2026-10",
    );
    // 22:30 UTC is already the next salon day in Africa/Cairo (UTC+2).
    expect(
      cashSettlementHrefForTransaction({
        transaction_date: "2026-10-05T22:30:00Z",
        created_at: "2026-10-05T22:30:00Z",
      }),
    ).toBe("/owner/cashbox-settlement?date=2026-10-06&view=day&archiveMonth=2026-10");
    expect(
      cashSettlementHrefForTransaction({ transaction_date: "not-a-date", created_at: "also-bad" }),
    ).toBeUndefined();
  });
});

describe("cashbox localized labels and CSV", () => {
  it("translates payment methods instead of leaking Arabic in English", () => {
    expect(getPaymentLabel("cash", t)).toBe("Cash");
    expect(getPaymentLabel("card", t)).toBe("Card");
    expect(getPaymentLabel("unknown_wallet", t)).toBe("unknown_wallet");
  });

  it("exports English headings and values when given an English translator", () => {
    const csv = buildCashboxCsv([row], t);
    expect(csv).toContain("Transaction no.");
    expect(csv).toContain("Invoice payment");
    expect(csv).toContain("Cash");
    expect(csv).toContain("Approved");
    expect(csv).not.toMatch(/[\u0600-\u06FF]/);
  });

  it("preserves source precision in CSV amounts and balances", () => {
    const csv = buildCashboxCsv(
      [{ ...row, amount: 1234.56, balance_after: 9876.5432 }],
      t,
      "EGP",
    );
    expect(csv).toContain('"1234.56"');
    expect(csv).toContain('"9876.5432"');
  });
});
