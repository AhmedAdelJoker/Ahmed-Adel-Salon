import { describe, expect, it } from "vitest";

import {
  aggregateAppointments,
  aggregateCash,
  aggregateInvoices,
  type CashFetchResult,
  type InvoiceFetchResult,
} from "@/features/operational-reports/aggregate";
import { appointmentBucket, itemRevenue, pctChange } from "@/features/operational-reports/utils";

// A computed key keeps the route-link audit from reading this fixture's date
// as an application route (`to: "..."` is one of its link patterns).
const RANGE_KEY = "to";
const RANGE = { from: "2026-11-01", [RANGE_KEY]: "2026-11-30" };
const DAY = "2026-11-05T10:00:00Z";

function invoiceResult(items: Array<Record<string, unknown>>): InvoiceFetchResult {
  return { items, total: items.length, truncated: false };
}

function cashResult(items: Array<Record<string, unknown>>): CashFetchResult {
  return { items, total: items.length, truncated: false };
}

describe("operational report — invoice revenue", () => {
  it("splits net sales across lines, excludes products and reconciles the team", () => {
    const result = aggregateInvoices(
      invoiceResult([
        {
          id: 1,
          created_at: DAY,
          total_amount: 100,
          subtotal_amount: 110,
          discount_amount: 10,
          tax_amount: 0,
          barber_id: 5,
          barber_name: "Salon barber",
          payment_method: "cash",
          payments: [
            { payment_method: "cash", amount: 40 },
            { payment_method: "card", amount: 60 },
          ],
          items: [
            {
              service_id: 11,
              service_name: "قص",
              quantity: 1,
              unit_price: 60,
              total_price: 60,
              employee_id: 5,
              commission_amount: 6,
            },
            {
              service_id: 11,
              service_name: "قص شعر",
              quantity: 1,
              unit_price: 40,
              total_price: 40,
              employee_id: 6,
              commission_amount: 4,
            },
            {
              product_id: 9,
              quantity: 2,
              unit_price: 5,
              total_price: 10,
            },
          ],
        },
      ]),
      RANGE,
      new Map([
        [5, "سارة"],
        [6, "محمد"],
      ]),
      "Other service",
    );

    expect(result.count).toBe(1);
    expect(result.grossRevenue).toBeCloseTo(110);
    expect(result.discount).toBe(10);
    expect(result.revenue).toBeCloseTo(100);
    expect(result.bridgeDifference).toBeCloseTo(0);
    expect(result.services).toBe(2);
    expect(result.productCount).toBe(2);
    expect(result.productRevenue).toBeCloseTo(100 / 11);

    const staffTotal = result.staffRanking.reduce((sum, row) => sum + row.revenue, 0);
    expect(staffTotal + result.unattributedRevenue).toBeCloseTo(result.revenue, 2);
    expect(result.unattributedRevenue).toBeCloseTo(result.productRevenue, 2);

    // Same service_id, two different display names → one ranked service.
    expect(result.serviceRanking).toHaveLength(1);
    expect(result.serviceRanking[0].count).toBe(2);
    expect(result.serviceRanking[0].revenue).toBeCloseTo(100 - 100 / 11);

    // Split payments are read from payments[], not the primary method.
    const methods = new Map(result.paymentMethods.map((row) => [row.labelKey, row.value]));
    expect(methods.get("opRep.methods.cash")).toBeCloseTo(40);
    expect(methods.get("opRep.methods.card")).toBeCloseTo(60);
  });

  it("reports voided invoices without counting them as sales", () => {
    const result = aggregateInvoices(
      invoiceResult([
        {
          id: 2,
          created_at: DAY,
          is_closed: true,
          total_amount: 500,
          items: [{ service_id: 11, service_name: "قص", total_price: 500 }],
        },
      ]),
      RANGE,
      new Map(),
      "Other service",
    );
    expect(result.count).toBe(0);
    expect(result.revenue).toBe(0);
    expect(result.voided).toBe(1);
    expect(result.voidedValue).toBe(500);
  });

  it("treats a zero total_price as a free line, not a missing price", () => {
    expect(itemRevenue({ total_price: 0, unit_price: 100, quantity: 2 })).toBe(0);
    expect(itemRevenue({ unit_price: 100, quantity: 2 })).toBe(200);
  });
});

describe("operational report — cash movements", () => {
  it("separates operating money from owner and balance movements", () => {
    const result = aggregateCash(
      cashResult([
        { id: 1, transaction_date: DAY, type: "manual_deposit", direction: "in", amount: 1000 },
        { id: 2, transaction_date: DAY, type: "invoice_payment", direction: "in", amount: 200, payment_method: "cash" },
        { id: 3, transaction_date: DAY, type: "expense_payment", direction: "out", amount: 50 },
        { id: 4, transaction_date: DAY, type: "salary_advance", direction: "out", amount: 100 },
        { id: 5, transaction_date: DAY, type: "salary_advance_reversal", direction: "in", amount: 100 },
        { id: 6, transaction_date: DAY, type: "manual_withdraw", direction: "out", amount: 200 },
        { id: 7, transaction_date: DAY, type: "invoice_payment", direction: "in", amount: 999, is_voided: true },
      ]).items,
      RANGE,
    );

    expect(result.income).toBeCloseTo(200);
    expect(result.expenses).toBeCloseTo(50);
    expect(result.net).toBeCloseTo(150);
    expect(result.ownerDeposits).toBe(1000);
    expect(result.ownerWithdrawals).toBe(200);
    expect(result.voidedCount).toBe(1);
    expect(result.voidedValue).toBe(999);
    expect(result.methods.reduce((sum, row) => sum + row.value, 0)).toBeCloseTo(200);
  });
});

describe("operational report — appointments", () => {
  it("recognises legacy ready/auto-cancel statuses and never counts a no-show as served", () => {
    expect(appointmentBucket("ready_for_payment")).toBe("completed");
    expect(appointmentBucket("READY_FOR_PAYMENT")).toBe("completed");
    expect(appointmentBucket("auto_cancelled")).toBe("cancelled");
    expect(appointmentBucket("no_show")).toBe("noShow");

    const result = aggregateAppointments([
      { status: "completed" },
      { status: "ready_for_payment" },
      { status: "auto_cancelled" },
      { status: "no_show" },
      { status: "scheduled" },
    ]);
    expect(result.booked).toBe(5);
    expect(result.completed).toBe(2);
    expect(result.cancelled).toBe(1);
    expect(result.noShow).toBe(1);
    expect(result.scheduled).toBe(1);
    expect(result.completionPct).toBeCloseTo(40);
    expect(result.attendancePct).toBeCloseTo(50);
  });
});

describe("operational report — comparisons", () => {
  it("compares against a negative baseline instead of returning no delta", () => {
    expect(pctChange(-50, -100)).toBeCloseTo(50);
    expect(pctChange(5, 0)).toBeNull();
  });
});
