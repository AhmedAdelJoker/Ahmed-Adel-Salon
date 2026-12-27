import { describe, expect, it } from "vitest";
import { buildOccurrenceDates, MAX_OCCURRENCES } from "@/features/bookings/utils/recurrence";

describe("buildOccurrenceDates", () => {
  it("returns the single date when there is no repetition", () => {
    expect(buildOccurrenceDates("2026-12-14", "none", 5)).toEqual(["2026-12-14"]);
  });

  it("steps weekly and biweekly", () => {
    expect(buildOccurrenceDates("2026-12-14", "weekly", 3)).toEqual([
      "2026-12-14",
      "2026-12-21",
      "2026-12-28",
    ]);
    expect(buildOccurrenceDates("2026-12-14", "biweekly", 2)).toEqual([
      "2026-12-14",
      "2026-12-28",
    ]);
  });

  it("steps monthly across a year boundary", () => {
    expect(buildOccurrenceDates("2026-12-14", "monthly", 3)).toEqual([
      "2026-12-14",
      "2027-01-14",
      "2027-02-14",
    ]);
  });

  it("caps the number of occurrences", () => {
    expect(buildOccurrenceDates("2026-12-14", "weekly", 999)).toHaveLength(
      MAX_OCCURRENCES,
    );
  });
});
