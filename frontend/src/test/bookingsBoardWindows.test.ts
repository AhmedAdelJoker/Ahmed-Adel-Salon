import { describe, expect, it } from "vitest";
import { isoWeekBounds } from "@/features/bookings/utils/board";

/**
 * The browser's "this week" filter must match the server's `week_bounds`
 * (Monday..Sunday ISO week) instead of the old today..today+7 eight-day span.
 */
describe("isoWeekBounds", () => {
  it("returns Monday..Sunday for a mid-week day", () => {
    // 2026-12-24 is a Thursday.
    expect(isoWeekBounds("2026-12-24")).toEqual({
      start: "2026-12-21",
      end: "2026-12-27",
    });
  });

  it("keeps Monday and Sunday in the same week", () => {
    expect(isoWeekBounds("2026-12-21")).toEqual({
      start: "2026-12-21",
      end: "2026-12-27",
    });
    expect(isoWeekBounds("2026-12-27")).toEqual({
      start: "2026-12-21",
      end: "2026-12-27",
    });
  });

  it("moves to the next week on the following Monday", () => {
    expect(isoWeekBounds("2026-12-28")).toEqual({
      start: "2026-12-28",
      end: "2027-01-03",
    });
  });

  it("crosses a month boundary correctly", () => {
    // 2027-01-01 is a Friday; its week starts in December.
    expect(isoWeekBounds("2027-01-01")).toEqual({
      start: "2026-12-28",
      end: "2027-01-03",
    });
  });
});
