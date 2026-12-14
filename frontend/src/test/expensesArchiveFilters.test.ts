import { describe, expect, it } from "vitest";
import {
  buildCleanParams,
  buildExportParams,
  DEFAULT_FILTERS,
  filtersFromSearchParams,
  filtersToSearchParams,
  type ArchiveFilters,
} from "@/features/expenses/components/archive/archiveHelpers";

/**
 * The archive filters are URL state: a shared/refreshed link must restore
 * the exact filtered ledger. These tests pin the (de)serialization contract
 * — only non-default values are written back, everything else falls back.
 */
describe("filtersFromSearchParams", () => {
  it("returns the defaults for an empty query", () => {
    expect(filtersFromSearchParams(new URLSearchParams())).toEqual(
      DEFAULT_FILTERS,
    );
  });

  it("parses a full filter set", () => {
    const params = new URLSearchParams(
      "from=2026-11-01&to=2026-11-30&category=cash&payment=card&creator=7&q=راتب&page=3&limit=30&sort=amount&dir=asc",
    );
    expect(filtersFromSearchParams(params)).toEqual({
      start_date: "2026-11-01",
      end_date: "2026-11-30",
      category: "cash",
      payment_method: "card",
      created_by: "7",
      q: "راتب",
      page: 3,
      limit: 30,
      sortBy: "amount",
      sortDir: "asc",
    });
  });

  it("falls back to defaults for invalid page/limit/sort/dir", () => {
    const params = new URLSearchParams("page=-2&limit=999&sort=banana&dir=sideways");
    const filters = filtersFromSearchParams(params);
    expect(filters.page).toBe(1);
    expect(filters.limit).toBe(DEFAULT_FILTERS.limit);
    expect(filters.sortBy).toBe("date");
    expect(filters.sortDir).toBe("desc");
  });

  it("falls back to page 1 for a non-numeric page", () => {
    expect(
      filtersFromSearchParams(new URLSearchParams("page=abc")).page,
    ).toBe(1);
  });
});

describe("filtersToSearchParams", () => {
  it("serializes nothing for the default filters (short links)", () => {
    expect(filtersToSearchParams({ ...DEFAULT_FILTERS })).toEqual({});
  });

  it("serializes only non-default values", () => {
    const out = filtersToSearchParams({
      ...DEFAULT_FILTERS,
      start_date: "2026-11-01",
      category: "rent",
      page: 2,
      sortBy: "amount",
    });
    expect(out).toEqual({
      from: "2026-11-01",
      category: "rent",
      page: "2",
      sort: "amount",
    });
  });

  it("round-trips through filtersFromSearchParams", () => {
    const filters: ArchiveFilters = {
      start_date: "2026-01-01",
      end_date: "2026-03-31",
      category: "salaries",
      payment_method: "cash",
      created_by: "12",
      q: "كهرباء",
      page: 4,
      limit: 25,
      sortBy: "amount",
      sortDir: "asc",
    };
    const restored = filtersFromSearchParams(
      new URLSearchParams(filtersToSearchParams(filters)),
    );
    expect(restored).toEqual(filters);
  });
});

describe("buildCleanParams / buildExportParams", () => {
  const base: ArchiveFilters = {
    ...DEFAULT_FILTERS,
    q: "  إيجار  ",
    created_by: "9",
  };

  it("omits 'all' filters, trims search, numerizes creator", () => {
    expect(buildCleanParams(base)).toEqual({
      page: 1,
      limit: 20,
      sort_by: "date",
      sort_dir: "desc",
      created_by: 9,
      search: "إيجار",
    });
  });

  it("keeps explicit period/category/payment", () => {
    const params = buildCleanParams({
      ...base,
      start_date: "2026-11-01",
      end_date: "2026-11-30",
      category: "rent",
      payment_method: "wallet",
      q: "",
      created_by: "all",
    });
    expect(params).toMatchObject({
      start_date: "2026-11-01",
      end_date: "2026-11-30",
      category: "rent",
      payment_method: "wallet",
    });
    expect(params).not.toHaveProperty("search");
    expect(params).not.toHaveProperty("created_by");
  });

  it("export params drop pagination but keep the filters", () => {
    const params = buildExportParams({ ...base, page: 5, limit: 30 });
    expect(params).not.toHaveProperty("page");
    expect(params).not.toHaveProperty("limit");
    expect(params).toMatchObject({ created_by: 9, search: "إيجار" });
  });
});
