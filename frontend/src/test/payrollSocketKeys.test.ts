import { describe, expect, it } from "vitest";

import { keysForSocketEvent } from "@/lib/queryKeys";

describe("payroll socket events → query keys", () => {
  it("invalidates payroll + archive on a payment event", () => {
    const keys = keysForSocketEvent({ type: "payroll_paid", periodYear: 2026, periodMonth: 11 });
    expect(keys).toContainEqual(["payroll"]);
    expect(keys).toContainEqual(["payroll-archive"]);
    expect(keys).toContainEqual(["cashbox"]);
  });

  it("invalidates the period-lock slice on lock/unlock events", () => {
    for (const type of ["payroll_period_locked", "payroll_period_unlocked"]) {
      const keys = keysForSocketEvent({ type });
      expect(keys).toContainEqual(["payroll-period-lock"]);
      expect(keys).toContainEqual(["payroll"]);
    }
  });

  it("covers calculation, audit, edit, cancel and advance events", () => {
    for (const type of [
      "payroll_calculated",
      "payroll_audited",
      "payroll_updated",
      "payroll_cancelled",
      "payroll_advance_created",
      "payroll_advance_deleted",
      "payroll_bulk_paid",
      "payroll_bulk_cancelled",
    ]) {
      expect(keysForSocketEvent({ type }), type).toContainEqual(["payroll"]);
    }
  });

  it("still falls back to keyword matching for legacy shapes", () => {
    expect(keysForSocketEvent({ message: "تم صرف راتب الموظف" })).toContainEqual(["payroll"]);
  });
});
