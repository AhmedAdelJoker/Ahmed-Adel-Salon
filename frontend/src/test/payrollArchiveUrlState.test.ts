import { describe, expect, it } from "vitest";

import {
  parseArchiveFilters,
  serializeArchiveFilters,
  type ArchiveFilters,
} from "@/features/payroll/archiveFilters";

const CURRENT_YEAR = 2026;

const defaults = (overrides: Partial<ArchiveFilters> = {}): ArchiveFilters => ({
  start_year: CURRENT_YEAR,
  end_year: "all",
  period_month: "all",
  status: "all",
  q: "",
  limit: 20,
  ...overrides,
});

describe("archive filter URL parsing", () => {
  it("opens on the current year with no params", () => {
    expect(parseArchiveFilters(new URLSearchParams(""), CURRENT_YEAR)).toEqual(defaults());
  });

  it("reads a full shared link", () => {
    const params = new URLSearchParams("from=2024&to=2025&month=3&status=paid&q=ahmed&limit=30");
    expect(parseArchiveFilters(params, CURRENT_YEAR)).toEqual(
      defaults({ start_year: 2024, end_year: 2025, period_month: 3, status: "paid", q: "ahmed", limit: 30 }),
    );
  });

  it("keeps an explicit from=all (every year) instead of the current-year default", () => {
    expect(parseArchiveFilters(new URLSearchParams("from=all"), CURRENT_YEAR).start_year).toBe("all");
  });

  it("rejects malformed values instead of guessing", () => {
    const params = new URLSearchParams("from=1999&to=soon&month=13&status=bogus&limit=7");
    expect(parseArchiveFilters(params, CURRENT_YEAR)).toEqual(defaults());
  });

  it("trims the search term", () => {
    expect(parseArchiveFilters(new URLSearchParams("q=%20ahmed%20"), CURRENT_YEAR).q).toBe("ahmed");
  });
});

describe("archive filter URL serialization", () => {
  it("writes only `from` for the default view", () => {
    expect(serializeArchiveFilters(defaults()).toString()).toBe("from=2026");
  });

  it("writes every non-default dimension", () => {
    const filters = defaults({
      start_year: 2024,
      end_year: 2025,
      period_month: 3,
      status: "paid",
      q: "ahmed",
      limit: 30,
    });
    expect(serializeArchiveFilters(filters).toString()).toBe(
      "from=2024&to=2025&month=3&status=paid&q=ahmed&limit=30",
    );
  });

  it("round-trips through parse (shared link lands on the same view)", () => {
    const filters = defaults({ start_year: "all", period_month: 12, status: "cancelled", q: "sara" });
    expect(parseArchiveFilters(serializeArchiveFilters(filters), CURRENT_YEAR)).toEqual(filters);
  });
});
