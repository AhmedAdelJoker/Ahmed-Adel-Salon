import { describe, expect, it } from "vitest";
import { localDayKey, presetRange } from "@/features/inventory-archive/periods";

describe("inventory archive date presets", () => {
  it("uses the shop's local calendar day, not the UTC day", () => {
    // 00:30 local time is still the previous UTC day in any positive-offset
    // zone (Cairo is UTC+2) -- the old toISOString() slicing returned the
    // wrong day for the first hours of every day.
    const justAfterMidnight = new Date(2026, 11, 8, 0, 30);
    expect(localDayKey(justAfterMidnight)).toBe("2026-12-08");
    expect(presetRange("today", justAfterMidnight)).toEqual({
      from: "2026-12-08",
      to: "2026-12-08",
    });
  });

  it("covers today and the six days before it for the week preset", () => {
    const today = new Date(2026, 11, 8, 13, 0);
    expect(presetRange("week", today)).toEqual({
      from: "2026-12-02",
      to: "2026-12-08",
    });
  });

  it("starts the month on day 1 and ends today", () => {
    const today = new Date(2026, 11, 8, 13, 0);
    expect(presetRange("month", today)).toEqual({
      from: "2026-12-01",
      to: "2026-12-08",
    });
  });

  it("covers the whole previous month, across a year boundary", () => {
    const january = new Date(2027, 0, 15, 9, 0);
    expect(presetRange("lastMonth", january)).toEqual({
      from: "2026-12-01",
      to: "2026-12-31",
    });
  });

  it("handles a leap February as the previous month", () => {
    const march = new Date(2028, 2, 10, 9, 0);
    expect(presetRange("lastMonth", march)).toEqual({
      from: "2028-02-01",
      to: "2028-02-29",
    });
  });
});
