import { describe, expect, it } from "vitest";
import {
  resolveScopeRange,
} from "@/features/cashbox/utils/cashboxHelpers";
import { salonDayKey } from "@/lib/format/salonTime";

describe("resolveScopeRange (unified cashbox scope)", () => {
  const anchor = { year: 2025, month: 11 };

  it("all → unbounded", () => {
    expect(resolveScopeRange("all", anchor)).toEqual({});
  });

  it("day → today only", () => {
    const today = salonDayKey(new Date());
    expect(resolveScopeRange("day", anchor)).toEqual({ from: today, to: today });
  });

  it("week → Monday of the salon week through today", () => {
    const todayKey = "2026-12-13"; // a Sunday
    const range = resolveScopeRange("week", anchor, undefined, undefined, todayKey);
    expect(range).toEqual({ from: "2026-12-07", to: "2026-12-13" });
  });

  it("month → the full anchored month, not the current one", () => {
    expect(resolveScopeRange("month", anchor)).toEqual({
      from: "2025-11-01",
      to: "2025-11-30",
    });
  });

  it("year → the anchored calendar year", () => {
    expect(resolveScopeRange("year", anchor)).toEqual({
      from: "2025-01-01",
      to: "2025-12-31",
    });
  });

  it("custom → the caller's bounds, blanks dropped", () => {
    expect(resolveScopeRange("custom", anchor, "2026-01-05", "2026-01-20")).toEqual({
      from: "2026-01-05",
      to: "2026-01-20",
    });
    expect(resolveScopeRange("custom", anchor, "", "")).toEqual({});
  });
});
