/**
 * Golden values for the shared reporting range maths.
 *
 * The operational URL test only checks read() against presetRange() itself
 * (relational), so it cannot catch preset drift. These values pin the windows.
 */
import { describe, it, expect, vi } from "vitest";

import {
  clampRange,
  isCalendarDay,
  isDayKey,
  previousRangeOf,
  rangeLength,
  shiftDayKey,
} from "@/lib/reporting/range";
import { buildPresetRange, rangeBuilders } from "@/lib/reporting/presets";
import { presetRange as financialPresetRange } from "@/features/financial-reports/hooks/financialRange";

describe("reporting range primitives", () => {
  it("guards day keys by shape and by calendar", () => {
    expect(isDayKey("2026-12-18")).toBe(true);
    expect(isDayKey("2026-13-99")).toBe(true); // shape only
    expect(isDayKey("18/12/2026")).toBe(false);
    expect(isDayKey(null)).toBe(false);
    expect(isCalendarDay("2026-12-18")).toBe(true);
    expect(isCalendarDay("2026-13-99")).toBe(false);
  });

  it("shifts across month and year boundaries", () => {
    expect(shiftDayKey("2026-01-01", -1)).toBe("2025-12-31");
    expect(shiftDayKey("2026-02-28", 1)).toBe("2026-03-01");
    expect(shiftDayKey("not-a-day", 3)).toBe("not-a-day");
  });

  it("measures and clamps ranges inclusively", () => {
    expect(rangeLength({ from: "2026-12-01", to: "2026-12-07" })).toBe(7);
    expect(rangeLength({ from: "2026-12-07", to: "2026-12-07" })).toBe(1);
    expect(rangeLength({ from: "2026-12-07", to: "2026-12-01" })).toBe(0);
    expect(clampRange({ from: "2026-12-07", to: "2026-12-01" })).toEqual({
      from: "2026-12-01",
      to: "2026-12-07",
    });
  });

  it("treats shape-valid but calendar-invalid keys as invalid (old passthrough)", () => {
    // Date.UTC would normalise 2026-13-99 to 2027-04-09 - the old feature
    // helpers parsed them as Invalid Date and passed them through.
    expect(rangeLength({ from: "2026-13-99", to: "2026-13-99" })).toBe(0);
    expect(previousRangeOf({ from: "2026-13-99", to: "2026-13-99" })).toEqual({
      from: "2026-13-99",
      to: "2026-13-99",
    });
    expect(isCalendarDay("2026-02-30")).toBe(false);
    expect(isCalendarDay("2024-02-29")).toBe(true);
  });

  it("derives the previous window of the same length", () => {
    expect(previousRangeOf({ from: "2026-12-08", to: "2026-12-14" })).toEqual({
      from: "2026-12-01",
      to: "2026-12-07",
    });
    // Invalid inputs pass through unchanged (old behaviour).
    expect(previousRangeOf({ from: "x", to: "y" })).toEqual({ from: "x", to: "y" });
  });

  it("pins every preset window", () => {
    const today = "2026-12-18";
    expect(rangeBuilders.todayDay(today)).toEqual({ from: today, to: today });
    expect(rangeBuilders.lastDays(7)(today)).toEqual({ from: "2026-12-12", to: today });
    expect(rangeBuilders.lastDays(90)(today)).toEqual({ from: "2026-09-20", to: today });
    expect(rangeBuilders.monthToDate(today)).toEqual({ from: "2026-12-01", to: today });
    expect(rangeBuilders.lastMonth(today)).toEqual({ from: "2026-11-01", to: "2026-11-30" });
    expect(rangeBuilders.lastMonth("2026-01-15")).toEqual({ from: "2025-12-01", to: "2025-12-31" });
    expect(rangeBuilders.yearToDate("2026-03-05")).toEqual({ from: "2026-01-01", to: "2026-03-05" });
  });

  it("falls back to month-to-date for an unknown preset", () => {
    expect(
      buildPresetRange("bogus" as never, {}, "2026-12-18", rangeBuilders.monthToDate),
    ).toEqual({ from: "2026-12-01", to: "2026-12-18" });
  });

  it("financial presets keep their window lengths after delegation", () => {
    // financialRange reads the real clock, so pin it (midday, mid-month) and
    // assert the INVARIANTS instead of dates: today=1, week=7, quarter=90,
    // month = day-of-month, lastMonth fits a calendar month, ytd starts Jan 1.
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 6, 15, 12, 0, 0));
    try {
      const len = (id: "today" | "week" | "month" | "lastMonth" | "ytd" | "quarter") =>
        rangeLength(financialPresetRange(id));
      expect(len("today")).toBe(1);
      expect(len("week")).toBe(7);
      expect(len("quarter")).toBe(90);
      expect(len("month")).toBe(15);
      expect(len("lastMonth")).toBe(30); // June 2026
      expect(financialPresetRange("ytd").from).toBe("2026-01-01");
    } finally {
      vi.useRealTimers();
    }
  });
});
