import { describe, expect, it } from "vitest";
import { getDailySummaryLabels } from "@/features/daily-summary/labels";
import {
  aggregateSettlementStatus,
  buildCashSettlementCsv,
  buildSettlementSearchIndex,
  countSettlementApprovals,
  countSettlementStatuses,
  filterSettlementShifts,
  formatSettlementVariance,
  getSettlementApprovalStatus,
  getSettlementStatus,
  isShiftCounted,
  projectedSettlementVariance,
  settlementApprovalRequiresNote,
  settlementProgress,
  sortSettlementShifts,
} from "@/features/daily-summary/settlement";
import { buildCashSettlementPrintHtml } from "@/features/daily-summary/settlementPrint";
import type {
  CashSettlementAudit,
  CashSettlementRead,
  CashSettlementShiftRead,
} from "@/features/daily-summary/types";

const labels = getDailySummaryLabels(true);

function shift(overrides: Partial<CashSettlementShiftRead> = {}): CashSettlementShiftRead {
  return {
    id: 1,
    status: "closed",
    user: { full_name: "أحمد علي", username: "ahmed" },
    opened_at: "2026-10-05T07:00:00Z",
    closed_at: "2026-10-05T17:00:00Z",
    opening_cash: "200.00",
    expected_closing_cash: "500.00",
    actual_closing_cash: null,
    variance: null,
    total_sales: "300.00",
    invoice_count: 4,
    discount_total: "10.00",
    cash_in_total: "300.00",
    cash_out_total: "0",
    net_cash_flow: "300.00",
    movements: [],
    is_settled: false,
    settlement_audit: null,
    approval_audit: null,
    approval_status: "not_counted",
    ...overrides,
  };
}

function report(shifts: CashSettlementShiftRead[]): CashSettlementRead {
  return {
    date: "2026-10-05",
    shifts,
    summary: {
      total_expected: "1000.00",
      total_expected_counted: "1000.00",
      total_actual: "900.00",
      total_variance: "100.00",
      total_in: "300.00",
      total_out: "100.00",
      net_flow: "200.00",
      shift_count: shifts.length,
      settled_count: 1,
      shortage_count: 1,
      overage_count: 0,
      approved_count: 0,
      pending_approval_count: 0,
      legacy_settlement_count: 0,
    },
    can_settle: true,
    can_approve: true,
    can_reopen: true,
  };
}

function audit(
  action: CashSettlementAudit["action"],
  overrides: Partial<CashSettlementAudit> = {},
): CashSettlementAudit {
  return {
    action,
    expected_closing_cash: "500.00",
    actual_closing_cash: "499.98",
    variance: "0.02",
    note: `${action} note`,
    correction_transaction_id: action === "settled" ? 42 : null,
    created_at: "2026-10-05T18:05:00Z",
    created_by_user_id: 7,
    created_by_name: "مراجع الصندوق",
    created_by_username: "reviewer",
    ...overrides,
  };
}

describe("drawer settlement status", () => {
  it("keeps uncounted shifts distinct from balanced shifts", () => {
    expect(getSettlementStatus(shift())).toBe("unsettled");
    expect(getSettlementStatus(shift({ actual_closing_cash: "500", variance: "0" }))).toBe("settled");
    expect(isShiftCounted(shift({ actual_closing_cash: "400", variance: "100" }))).toBe(true);
  });

  it("never reports a balanced day when nothing was counted", () => {
    expect(aggregateSettlementStatus([], 0)).toBe("unsettled");
    expect(aggregateSettlementStatus([shift()], 0)).toBe("unsettled");
    expect(aggregateSettlementStatus([shift({ actual_closing_cash: "500", variance: "0" })], 0)).toBe("settled");
    expect(aggregateSettlementStatus([shift({ actual_closing_cash: "400", variance: "100" })], 100)).toBe("shortage");
    expect(aggregateSettlementStatus([shift({ actual_closing_cash: "600", variance: "-100" })], -100)).toBe("overage");
  });

  it("uses the backend tolerance without treating a counted shortage as unsettled", () => {
    expect(getSettlementStatus(shift({ actual_closing_cash: "499.99", variance: "0.01" }))).toBe("settled");
    expect(getSettlementStatus(shift({ actual_closing_cash: "499.98", variance: "0.02" }))).toBe("shortage");
    expect(getSettlementStatus(shift({ actual_closing_cash: "500.02", variance: "-0.02" }))).toBe("overage");
  });

  it("counts progress by recorded counts, not by zero variance", () => {
    const shifts = [
      shift(),
      shift({ id: 2, actual_closing_cash: "400", variance: "100" }),
      shift({ id: 3, actual_closing_cash: "500", variance: "0" }),
    ];
    expect(settlementProgress(shifts)).toEqual({ counted: 2, total: 3, percent: 67 });
    expect(countSettlementStatuses(shifts)).toEqual({
      unsettled: 1,
      shortage: 1,
      overage: 0,
      settled: 1,
    });
  });

  it("calculates an exact preview and rejects invalid counts", () => {
    expect(projectedSettlementVariance("500.00", "499.95")).toBe(0.05);
    expect(projectedSettlementVariance("500.00", "")).toBeNull();
    expect(projectedSettlementVariance("500.00", "-1")).toBeNull();
    expect(projectedSettlementVariance("500.00", "not-a-number")).toBeNull();
  });
});

describe("drawer settlement approval", () => {
  it("keeps legacy counted shifts pending until an approval audit exists", () => {
    const legacy = shift({ actual_closing_cash: "499.98", variance: "0.02" });
    expect(getSettlementApprovalStatus(legacy)).toBe("pending");
    expect(settlementApprovalRequiresNote(legacy)).toBe(true);
    expect(countSettlementApprovals([legacy, shift()])).toEqual({ approved: 0, pending: 1 });
  });

  it("derives approval from the immutable audit record", () => {
    const approved = shift({
      actual_closing_cash: "499.98",
      variance: "0.02",
      approval_status: "approved",
      approval_audit: audit("approved"),
      settlement_audit: audit("settled"),
    });
    expect(getSettlementApprovalStatus(approved)).toBe("approved");
    expect(countSettlementApprovals([approved])).toEqual({ approved: 1, pending: 0 });
  });

  it("does not require a reviewer note within the backend tolerance", () => {
    expect(settlementApprovalRequiresNote(shift({ actual_closing_cash: "499.99", variance: "0.01" }))).toBe(false);
    expect(settlementApprovalRequiresNote(shift({ actual_closing_cash: "499.98", variance: "0.02" }))).toBe(true);
  });
});

describe("drawer settlement workspace", () => {
  const shifts = [
    shift({
      id: 1,
      closed_at: "2026-10-05T12:00:00Z",
      actual_closing_cash: "450",
      variance: "50",
      movements: [{ direction: "in", type: "invoice_payment", amount: "50.00", reference_no: "INV-9" }],
    }),
    shift({
      id: 2,
      user: { full_name: "Sara Manager", username: "sara" },
      closed_at: "2026-10-05T18:00:00Z",
      expected_closing_cash: "800",
      actual_closing_cash: "850",
      variance: "-50",
    }),
    shift({ id: 3, user: { full_name: "محمد حسني", username: "mohamed" } }),
  ];

  it("searches employee, shift and movement references", () => {
    expect(filterSettlementShifts(shifts, "SARA", "all").map((row) => row.id)).toEqual([2]);
    expect(filterSettlementShifts(shifts, "INV-9", "all").map((row) => row.id)).toEqual([1]);
    expect(filterSettlementShifts(shifts, "محمد", "all").map((row) => row.id)).toEqual([3]);
  });

  it("uses a precomputed movement index without changing search results", () => {
    const searchIndex = buildSettlementSearchIndex(shifts);
    expect(searchIndex.get(1)).toContain("inv-9");
    expect(filterSettlementShifts(shifts, "INV-9", "all", searchIndex).map((row) => row.id)).toEqual([1]);
    expect(filterSettlementShifts(shifts, "sara", "all", searchIndex).map((row) => row.id)).toEqual([2]);
  });

  it("combines status filters with search", () => {
    expect(filterSettlementShifts(shifts, "", "shortage").map((row) => row.id)).toEqual([1]);
    expect(filterSettlementShifts(shifts, "", "overage").map((row) => row.id)).toEqual([2]);
    expect(filterSettlementShifts(shifts, "", "unsettled").map((row) => row.id)).toEqual([3]);
    expect(filterSettlementShifts(shifts, "Sara", "shortage")).toEqual([]);
  });

  it("sorts by latest close and by largest variance without mutating the source", () => {
    expect(sortSettlementShifts(shifts, "latest").map((row) => row.id)).toEqual([2, 3, 1]);
    expect(sortSettlementShifts(shifts, "shortage").map((row) => row.id)).toEqual([1, 3, 2]);
    expect(sortSettlementShifts(shifts, "overage").map((row) => row.id)).toEqual([2, 3, 1]);
    expect(shifts.map((row) => row.id)).toEqual([1, 2, 3]);
  });
});

describe("drawer settlement exports", () => {
  it("preserves exact source precision and escapes CSV content", () => {
    const row = shift({
      expected_closing_cash: "1234.5678",
      actual_closing_cash: "1200.1234",
      variance: "34.4444",
      user: { full_name: 'أحمد "المحاسب"' },
      movements: [
        {
          direction: "out",
          type: "expense_payment",
          amount: "34.4444",
          notes: 'سطر أول\nسطر "ثان"',
          reference_no: "EXP-7",
        },
      ],
    });
    const csv = buildCashSettlementCsv(report([row]), labels, (type) => type);
    expect(csv).toContain('"1234.5678"');
    expect(csv).toContain('"1200.1234"');
    expect(csv).toContain('"34.4444"');
    expect(csv).toContain('"أحمد ""المحاسب"""');
    expect(csv).toContain('"سطر أول\nسطر ""ثان"""');
  });

  it("neutralizes formula-leading text without changing raw numeric cells", () => {
    const row = shift({
      expected_closing_cash: "500.00",
      actual_closing_cash: "499.98",
      variance: "0.02",
      user: { full_name: "=HYPERLINK(\"https://example.invalid\",\"x\")" },
      settlement_audit: audit("settled", { note: "+SUM(A1:A2)" }),
      movements: [
        {
          direction: "out",
          type: "expense_payment",
          amount: "-0.02",
          reference_no: "-1+1",
          notes: "@SUM(A1:A2)",
        },
      ],
    });
    const csv = buildCashSettlementCsv(report([row]), labels, (type) => type);
    expect(csv).toContain("\"'=HYPERLINK");
    expect(csv).toContain("\"'+SUM(A1:A2)\"");
    expect(csv).toContain("\"'-1+1\"");
    expect(csv).toContain("\"'@SUM(A1:A2)\"");
    expect(csv).toContain("\"-0.02\"");
    expect(csv).not.toContain("\"'-0.02\"");
  });

  it("does not repeat shift totals on movement detail rows", () => {
    const row = shift({
      expected_closing_cash: "555.55",
      total_sales: "333.33",
      cash_in_total: "222.22",
      movements: [
        { direction: "in", type: "invoice_payment", amount: "100.00" },
        { direction: "in", type: "invoice_payment", amount: "200.00" },
      ],
    });
    const csv = buildCashSettlementCsv(report([row]), labels, (type) => type);
    expect(csv.match(/"555\.55"/g)).toHaveLength(1);
    expect(csv.match(/"333\.33"/g)).toHaveLength(1);
    expect(csv.match(/"222\.22"/g)).toHaveLength(1);
    expect(csv).toContain('"100.00"');
    expect(csv).toContain('"200.00"');
  });

  it("keeps cent-level variances exact on screen and paper", () => {
    expect(formatSettlementVariance("0.02")).toContain("0.02");
    expect(formatSettlementVariance("-0.02")).toContain("-0.02");
    const row = shift({ actual_closing_cash: "499.98", variance: "0.02" });
    const html = buildCashSettlementPrintHtml(report([row]), labels, {
      locale: "ar",
      direction: "rtl",
      typeLabel: (type) => type,
    });
    expect(html).toContain("0.02");
    expect(html).toContain("499.98");
  });

  it("includes settlement and approval accountability in CSV and print", () => {
    const row = shift({
      actual_closing_cash: "499.98",
      variance: "0.02",
      settlement_audit: audit("settled", { note: "تم العد نهاية الوردية" }),
      approval_audit: audit("approved", {
        created_at: "2026-10-05T18:10:00Z",
        note: "تمت مراجعة قيد التصحيح",
      }),
      approval_status: "approved",
    });
    const csv = buildCashSettlementCsv(report([row]), labels, (type) => type);
    expect(csv).toContain('"معتمد"');
    expect(csv).toContain('"مراجع الصندوق"');
    expect(csv).toContain('"2026-10-05T18:05:00Z"');
    expect(csv).toContain('"2026-10-05T18:10:00Z"');
    expect(csv).toContain('"تم العد نهاية الوردية"');
    expect(csv).toContain('"تمت مراجعة قيد التصحيح"');

    const html = buildCashSettlementPrintHtml(report([row]), labels, {
      locale: "ar",
      direction: "rtl",
      typeLabel: (type) => type,
    });
    expect(html).toContain(labels.settlementAuditTitle);
    expect(html).toContain("مراجع الصندوق");
    expect(html).toContain("تمت مراجعة قيد التصحيح");
    expect(html).toContain(labels.settlementPreparedBy);
    expect(html).toContain(labels.settlementApprovedBy);
  });

  it("builds a localized, escaped A4 report instead of printing app chrome", () => {
    const row = shift({
      user: { full_name: "<script>alert(1)</script>" },
      movements: [{ direction: "in", type: "invoice_payment", amount: "50", notes: "<b>note</b>" }],
    });
    const html = buildCashSettlementPrintHtml(report([row]), labels, {
      locale: "ar",
      direction: "rtl",
      typeLabel: (type) => type,
    });
    expect(html).toContain('lang="ar" dir="rtl"');
    expect(html).toContain("تقرير تسوية الدرج");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("&lt;b&gt;note&lt;/b&gt;");
    expect(html).not.toContain("<script>alert(1)</script>");
  });
});
