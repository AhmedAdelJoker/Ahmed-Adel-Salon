import { describe, expect, it } from "vitest";

import { isWithinWorkingHours } from "@/features/pos/domain/workingHours";

const at = (dayIndex: number, hour: number, minute = 0) => {
  const date = new Date(2026, 0, 4 + dayIndex, hour, minute, 0, 0);
  return date;
};
// 2026-01-04 is a Sunday.
const SUNDAY = 0;

describe("isWithinWorkingHours", () => {
  it("is open inside the configured window and closed outside it", () => {
    const hours = {
      sunday: { is_open: true, open_time: "10:00", close_time: "22:00" },
    };
    expect(isWithinWorkingHours(hours, at(SUNDAY, 12))).toBe(true);
    expect(isWithinWorkingHours(hours, at(SUNDAY, 9))).toBe(false);
    expect(isWithinWorkingHours(hours, at(SUNDAY, 23))).toBe(false);
  });

  it("is closed on a day marked closed or missing", () => {
    const hours = {
      sunday: { is_open: false, open_time: "10:00", close_time: "22:00" },
    };
    expect(isWithinWorkingHours(hours, at(SUNDAY, 12))).toBe(false);
    expect(isWithinWorkingHours({}, at(SUNDAY, 12))).toBe(false);
  });

  it("supports overnight windows past midnight", () => {
    const hours = {
      sunday: { is_open: true, open_time: "18:00", close_time: "02:00" },
    };
    expect(isWithinWorkingHours(hours, at(SUNDAY, 19))).toBe(true);
    expect(isWithinWorkingHours(hours, at(SUNDAY, 1))).toBe(true);
    expect(isWithinWorkingHours(hours, at(SUNDAY, 3))).toBe(false);
    expect(isWithinWorkingHours(hours, at(SUNDAY, 12))).toBe(false);
  });

  it("reads as open when nothing is configured", () => {
    expect(isWithinWorkingHours(null, at(SUNDAY, 3))).toBe(true);
    expect(isWithinWorkingHours(undefined, at(SUNDAY, 3))).toBe(true);
    expect(
      isWithinWorkingHours(
        { sunday: { is_open: true } },
        at(SUNDAY, 3),
      ),
    ).toBe(true);
  });
});
