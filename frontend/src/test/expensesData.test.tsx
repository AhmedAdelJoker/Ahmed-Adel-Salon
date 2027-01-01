import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter, useLocation } from "react-router-dom";

import i18n from "@/i18n";
import { useExpensesData } from "@/features/expenses";
import type { ExpenseBulkDecisionResult, ExpenseRecord, ExpenseSummary } from "@/types/expenses";

/**
 * Characterization suite for `useExpensesData` — the expenses ledger facade.
 *
 * These tests pin the CURRENT behaviour of the ~89-key contract, the fetch
 * pipeline (params, pagination headers, race guard, skeleton gate), the URL
 * sync, the filters/quick-range math, the bulk-decision vocabulary and the
 * saved-view/clear contracts. They are the safety net for the behaviour-
 * preserving split of the orchestrator into focused sub-hooks (Stages A–C):
 * the file is FROZEN during the refactor — a test that starts failing means
 * the refactor changed behaviour, and a test that cannot pass against the
 * current code means a latent bug was found (surface it, do not paper over it).
 *
 * House style follows `expensesArchivePage.test.tsx` (renderHook + MemoryRouter
 * + LocationProbe + mocked api). One deviation is required: `useExpensesData`
 * imports its own feature barrel, which pulls in components whose hooks import
 * `{ api }` NAMED (useExpenseReceipt), so the api mock must expose both
 * `default` and `api` (the `financialRegressions.test.tsx` precedent), and the
 * toast mock must be callable (bulkDecideExpenses calls `toast(msg, {icon})`).
 */

// --- api mock (dual default + named) -------------------------------------
const mockGet = vi.fn();
const mockPost = vi.fn();
const mockPut = vi.fn();
const mockDelete = vi.fn();
const mockPatch = vi.fn();
const mockRequest = vi.fn();

vi.mock("@/services/api", () => {
  const client = {
    get: (...args: unknown[]) => mockGet(...args),
    post: (...args: unknown[]) => mockPost(...args),
    put: (...args: unknown[]) => mockPut(...args),
    delete: (...args: unknown[]) => mockDelete(...args),
    patch: (...args: unknown[]) => mockPatch(...args),
    request: (...args: unknown[]) => mockRequest(...args),
  };
  return { default: client, api: client, staticURL: "" };
});

// --- toast mock (callable + .success/.error) -----------------------------
// `vi.hoisted` initialises the mock during the hoisting phase, before the
// (also hoisted) vi.mock factory runs — so the factory can reference
// `toastMock` eagerly (`{ toast: toastMock }`) without a TDZ ReferenceError.
// (The api mock above needs no hoisting: its factory only builds lazy
// closures over `mockGet`, which are not invoked until the tests run.)
const { toastMock } = vi.hoisted(() => ({
  toastMock: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
}));
vi.mock("react-hot-toast", () => ({ toast: toastMock, default: toastMock }));

// --- fixtures -------------------------------------------------------------
const ROWS: ExpenseRecord[] = [
  { id: 1, title: "إيجار", amount: 5000, category: "rent", status: "approved", expense_date: "2026-12-10", payment_method: "card" },
  { id: 2, title: "كهرباء", amount: 1200, category: "utilities", status: "pending_audit", expense_date: "2026-12-12", payment_method: "cash" },
];

const SUMMARY: ExpenseSummary = {
  total_amount: 5000,
  count: 2,
  categories: [
    { name: "rent", label_ar: "إيجار", value: 5000 },
    { name: "utilities", label_ar: "خدمات", value: 1200 },
  ],
  payment_breakdown: [{ method: "card", amount: 5000, count: 1 }],
  pending_total: 1200,
  pending_count: 1,
  today_total: 0,
  month_total: 6200,
  year_total: 6200,
  top_category: "rent",
  top_category_ar: "إيجار",
  top_amount: 5000,
  status_breakdown: { approved: { amount: 5000, count: 1 }, pending_audit: { amount: 1200, count: 1 } },
};

interface MockOverrides {
  /** The `/expenses` list response (data + headers). */
  list?: { data: unknown; headers?: Record<string, string> };
  /** The filtered `/expenses/summary` response (fetchData); `null` → empty. */
  summary?: ExpenseSummary | null;
  /** Force the `/expenses/summary` list call to reject (fetch-failure tests). */
  listFails?: boolean;
  /** Creators catalogue rows. */
  creators?: unknown[];
  /** Category-catalogue rows (`/expenses/categories`). */
  categories?: unknown[];
}

/**
 * Route the mocked api. `/expenses/summary` is called twice on a mount: once
 * unfiltered (the category-catalog seeding chain) and once with the active
 * filters (fetchData) — the two are told apart by the presence of `config`.
 */
function mockApiResponses(overrides: MockOverrides = {}) {
  mockGet.mockImplementation((url: string, config?: { params?: Record<string, unknown> }) => {
    if (url === "/expenses") {
      if (overrides.listFails) return Promise.reject(new Error("network"));
      return Promise.resolve(
        overrides.list ?? { data: ROWS, headers: { "x-total-count": "2", "x-page-size": "20" } },
      );
    }
    if (url === "/expenses/summary") {
      if (config?.params) {
        return Promise.resolve({ data: overrides.summary === undefined ? SUMMARY : overrides.summary, headers: {} });
      }
      return Promise.resolve({ data: { categories: (overrides.summary ?? SUMMARY).categories }, headers: {} });
    }
    if (url === "/expenses/creators") return Promise.resolve({ data: overrides.creators ?? [], headers: {} });
    if (url === "/expenses/categories") return Promise.resolve({ data: overrides.categories ?? [], headers: {} });
    if (url === "/expenses/analytics/period") return Promise.resolve({ data: null, headers: {} });
    if (url === "/expense-edit-requests") return Promise.resolve({ data: [], headers: {} });
    if (url === "/expenses/months/locked") return Promise.resolve({ data: [], headers: {} });
    return Promise.resolve({ data: [], headers: {} });
  });
  mockPost.mockImplementation(() => Promise.resolve({ data: null }));
  mockPut.mockImplementation(() => Promise.resolve({ data: null }));
  mockDelete.mockImplementation(() => Promise.resolve({ data: null }));
  mockPatch.mockImplementation(() => Promise.resolve({ data: null }));
  mockRequest.mockImplementation(() => Promise.resolve({ data: null }));
}

/** Capture the router's current search string so URL-sync can be asserted. */
let currentSearch = "";
function LocationProbe() {
  currentSearch = useLocation().search;
  return null;
}
function wrapperWithRoute(initialEntry: string) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <MemoryRouter initialEntries={[initialEntry]}>
        <LocationProbe />
        {children}
      </MemoryRouter>
    );
  };
}

function listCallParams(): Record<string, unknown> | undefined {
  const call = mockGet.mock.calls.find(([url]) => url === "/expenses");
  return (call?.[1] as { params?: Record<string, unknown> } | undefined)?.params;
}

beforeEach(() => {
  // Pin the salon clock so `salonToday()` is deterministic (Africa/Cairo, no
  // DST in December) while setTimeout/waitFor stay real.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-15T12:00:00Z"));
  mockGet.mockReset();
  mockPost.mockReset();
  mockPut.mockReset();
  mockDelete.mockReset();
  mockPatch.mockReset();
  mockRequest.mockReset();
  toastMock.mockReset();
  toastMock.success.mockReset();
  toastMock.error.mockReset();
  currentSearch = "";
});

afterEach(() => {
  vi.useRealTimers();
});

describe("useExpensesData — contract & initial fetch", () => {
  it("a1: returns the stable 89-key contract", async () => {
    mockApiResponses();
    const { result } = renderHook(() => useExpensesData(true), {
      wrapper: wrapperWithRoute("/expenses"),
    });
    await waitFor(() => expect(result.current.loading).toBe(false));

    const keys = Object.keys(result.current).sort();
    expect(keys).toHaveLength(89);
    // Spot-check the contract surface the page and the bulk workflow depend on.
    for (const key of [
      "expenses", "summary", "loading", "loadError", "fetchData", "currentPage", "totalPages",
      "categoryData", "paymentData", "pageTotal", "hasActiveFilters", "savedViewPayload",
      "bulkDecideExpenses", "toggleExpenseSelection", "applySavedView", "clearAllFilters",
      "pendingTotal", "pendingCount", "categoryCatalog", "creators",
    ]) {
      expect(keys).toContain(key);
    }
  });

  it("a2: boots with the default salon-month window and empty filters", async () => {
    mockApiResponses();
    const { result } = renderHook(() => useExpensesData(true), {
      wrapper: wrapperWithRoute("/expenses"),
    });
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.currentPage).toBe(1);
    expect(result.current.quickRange).toBe("thisMonth");
    expect(result.current.sort).toBe("-expense_date");
    expect(result.current.categoryFilter).toBe("all");
    expect(result.current.paymentFilter).toBe("all");
    expect(result.current.statusFilter).toBe("all");
    expect(result.current.createdByFilter).toBe("all");
    expect(result.current.dateFrom).toBe("2026-12-01");
    expect(result.current.dateTo).toBe("2026-12-15");
    expect(result.current.expenseRows).toHaveLength(2);
  });

  it("b1: fetches the list and summary with the two distinct filter vocabularies", async () => {
    mockApiResponses();
    const { result } = renderHook(() => useExpensesData(true), {
      wrapper: wrapperWithRoute("/expenses"),
    });
    await waitFor(() => expect(result.current.loading).toBe(false));

    // List vocabulary: date_from/date_to + sort + limit/skip; no empty filters.
    expect(listCallParams()).toEqual({
      limit: 20,
      skip: 0,
      date_from: "2026-12-01",
      date_to: "2026-12-15",
      sort: "-expense_date",
    });

    // Summary vocabulary: from_date/to_date only (no sort, no limit/skip) —
    // note the summary window keys differ from the list's date_from/date_to.
    const summaryCall = mockGet.mock.calls.find(
      ([url, config]) => url === "/expenses/summary" && (config as { params?: unknown })?.params,
    );
    expect(summaryCall?.[1]).toEqual({ params: { from_date: "2026-12-01", to_date: "2026-12-15" } });
  });
});

describe("useExpensesData — pagination headers, validation & loading lifecycle", () => {
  it("c1: adopts X-Total-Count / X-Page-Size and pages by the served size", async () => {
    mockApiResponses({ list: { data: ROWS, headers: { "x-total-count": "57", "x-page-size": "12" } } });
    const { result } = renderHook(() => useExpensesData(true), {
      wrapper: wrapperWithRoute("/expenses"),
    });
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.totalCount).toBe(57);
    expect(result.current.pageSize).toBe(12);
    expect(result.current.totalPages).toBe(5); // ceil(57 / 12)

    mockGet.mockClear();
    act(() => {
      result.current.setCurrentPage(2);
    });
    await waitFor(() => expect(listCallParams()).toBeDefined());
    // skip follows the SERVED page size (12), not the client constant (20).
    expect(listCallParams()).toMatchObject({ skip: 12, limit: 20 });
  });

  it("c2: falls back to a best-effort estimate with no headers (pins the page-3 over-count)", async () => {
    // No x-total-count / x-page-size headers → the estimate branch runs.
    const fiveRows = Array.from({ length: 5 }, (_, i) => ({ id: i + 1, amount: 100, status: "approved" }));
    mockApiResponses({ list: { data: fiveRows, headers: {} } });
    const { result } = renderHook(() => useExpensesData(true), {
      wrapper: wrapperWithRoute("/expenses?page=3"),
    });
    await waitFor(() => expect(result.current.loading).toBe(false));

    // 5 items on page 3: `5 < PAGE_SIZE` but `currentPage !== 1`, so the
    // estimate is `5 + (3 - 1) * 20 = 45` — an over-count. This is the CURRENT
    // behaviour, pinned deliberately so a refactor cannot change it silently.
    expect(result.current.totalCount).toBe(45);
  });

  it("d: a reversed date range is a validation state, not a failed request", async () => {
    mockApiResponses();
    const { result } = renderHook(() => useExpensesData(true), {
      wrapper: wrapperWithRoute("/expenses?date_from=2026-12-10&date_to=2026-12-01"),
    });
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.dateRangeInvalid).toBe(true);
    expect(result.current.loadError).toBe(false); // must NOT read as a failed load
    expect(result.current.expenseRows).toEqual([]);
    expect(result.current.summary).toBeNull();
    expect(result.current.totalCount).toBe(0);
    // No list fetch fired for the reversed range…
    expect(mockGet.mock.calls.find(([url]) => url === "/expenses")).toBeUndefined();
    // …but the independent seeding chains still ran.
    expect(mockGet).toHaveBeenCalledWith("/expenses/creators");

    // Repairing the range resumes the fetch.
    act(() => {
      result.current.setDateFrom("2026-12-01");
      result.current.setDateTo("2026-12-15");
    });
    await waitFor(() => expect(listCallParams()).toBeDefined());
    expect(result.current.dateRangeInvalid).toBe(false);
  });

  it("o: a background refetch (page turn) does not re-show the skeleton", async () => {
    mockApiResponses();
    const { result } = renderHook(() => useExpensesData(true), {
      wrapper: wrapperWithRoute("/expenses"),
    });
    await waitFor(() => expect(result.current.loading).toBe(false));

    mockGet.mockClear();
    act(() => {
      result.current.setCurrentPage(2);
    });
    // A page turn is a background refresh: rows stay on screen, no skeleton.
    expect(result.current.loading).toBe(false);
    await waitFor(() => expect(listCallParams()).toMatchObject({ skip: 20 }));
    expect(result.current.loading).toBe(false);
  });

  it("o: a failed first load sets loadError; a successful retry clears it", async () => {
    mockApiResponses({ listFails: true });
    const { result } = renderHook(() => useExpensesData(true), {
      wrapper: wrapperWithRoute("/expenses"),
    });
    await waitFor(() => expect(result.current.loadError).toBe(true));
    expect(result.current.loading).toBe(false);
    expect(result.current.expenseRows).toEqual([]);
    expect(result.current.summary).toBeNull();
    expect(toastMock.error).toHaveBeenCalled();

    mockApiResponses(); // endpoint recovered
    await act(async () => {
      await result.current.fetchData();
    });
    expect(result.current.loadError).toBe(false);
    expect(result.current.expenseRows).toHaveLength(2);
  });
});

describe("useExpensesData — race guard, URL sync & debounce", () => {
  it("e: a stale response is ignored (fetchRequestIdRef guard)", async () => {
    // Defer the two list responses so resolution order is under our control.
    let resolveA: (v: unknown) => void = () => {};
    let resolveB: (v: unknown) => void = () => {};
    let listCalls = 0;
    mockGet.mockImplementation((url: string) => {
      if (url === "/expenses") {
        listCalls += 1;
        if (listCalls === 1) return new Promise((res) => { resolveA = res; });
        return new Promise((res) => { resolveB = res; });
      }
      return Promise.resolve({ data: [], headers: {} });
    });

    const { result } = renderHook(() => useExpensesData(true), {
      wrapper: wrapperWithRoute("/expenses"),
    });
    await waitFor(() => expect(listCalls).toBe(1)); // request A (mount)
    act(() => {
      result.current.setCategoryFilter("rent");
    });
    await waitFor(() => expect(listCalls).toBe(2)); // request B (filter change)

    // Resolve the NEWER request first, then the stale one.
    await act(async () => {
      resolveB({ data: [{ id: 99, amount: 1 }], headers: { "x-total-count": "1" } });
    });
    await act(async () => {
      resolveA({ data: [{ id: 1, amount: 5000 }], headers: { "x-total-count": "99" } });
    });

    // B's payload wins; A's stale payload never lands.
    expect(result.current.expenseRows).toEqual([{ id: 99, amount: 1 }]);
    expect(result.current.totalCount).toBe(1);
  });

  it("f1: rewrites the expected params, deletes empty filters, preserves foreign ones", async () => {
    mockApiResponses();
    const { result } = renderHook(() => useExpensesData(true), {
      wrapper: wrapperWithRoute("/expenses?tab=approvals"),
    });
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(currentSearch).toContain("date_from=2026-12-01");
    expect(currentSearch).toContain("date_to=2026-12-15");
    expect(currentSearch).toContain("range=thisMonth");
    expect(currentSearch).toContain("sort=-expense_date");
    expect(currentSearch).toContain("page=1");
    // Empty filters are deleted, not written as "all".
    expect(currentSearch).not.toContain("category=");
    expect(currentSearch).not.toContain("q=");
    // A foreign param (the active tab) survives every sync.
    expect(currentSearch).toContain("tab=approvals");

    act(() => {
      result.current.setStatusFilter("pending_audit");
    });
    await waitFor(() => expect(currentSearch).toContain("status=pending_audit"));
  });

  it("f2: initialises filter state from a deep-linked URL and carries it into the request", async () => {
    mockApiResponses();
    const { result } = renderHook(() => useExpensesData(true), {
      wrapper: wrapperWithRoute("/expenses?category=rent&status=pending_audit&sort=-amount&created_by=7&q=tools"),
    });
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.categoryFilter).toBe("rent");
    expect(result.current.statusFilter).toBe("pending_audit");
    expect(result.current.sort).toBe("-amount");
    expect(result.current.createdByFilter).toBe("7");
    expect(result.current.searchTerm).toBe("tools");
    // No range/date params → the default thisMonth window.
    expect(result.current.quickRange).toBe("thisMonth");
    // The first list request carries ALL deep-linked filters including q —
    // `debouncedSearch` is seeded from the URL (deep-link fix, tests g2/g3).
    expect(listCallParams()).toMatchObject({
      category: "rent",
      status: "pending_audit",
      sort: "-amount",
      created_by: 7,
      q: "tools",
    });
  });

  it("g1: the search debounce applies q and resets to page 1 after ~400ms", async () => {
    mockApiResponses();
    const { result } = renderHook(() => useExpensesData(true), {
      wrapper: wrapperWithRoute("/expenses"),
    });
    await waitFor(() => expect(result.current.loading).toBe(false));

    mockGet.mockClear();
    act(() => {
      result.current.setCurrentPage(3);
    });
    await waitFor(() => expect(listCallParams()).toMatchObject({ skip: 40 }));

    mockGet.mockClear();
    act(() => {
      result.current.setSearchTerm("tools");
    });
    // The debounce has not fired yet: still on page 3, no q in the URL.
    expect(currentSearch).not.toContain("q=tools");

    // Wait for the 400 ms debounce tick by polling rather than a fixed sleep
    // (a 450 ms sleep leaves only a 50 ms margin under CPU contention).
    await waitFor(() => expect(result.current.currentPage).toBe(1));
    // After the debounce: q applied, page reset to 1, refetched from the top.
    expect(result.current.searchTerm).toBe("tools");
    await waitFor(() => expect(listCallParams()).toMatchObject({ q: "tools", skip: 0 }));
    expect(currentSearch).toContain("q=tools");
    expect(currentSearch).toContain("page=1");
  });

  it("g2: a deep-linked page is honoured — the mount debounce does not reset it", async () => {
    mockApiResponses();
    const { result } = renderHook(() => useExpensesData(true), {
      wrapper: wrapperWithRoute("/expenses?page=3"),
    });
    await waitFor(() => expect(result.current.loading).toBe(false));

    // Outlast the old 400 ms mount-debounce window with generous margin: it
    // must be skipped so a shared ?page=3 link stays on page 3 (no transient
    // refetch from the top), even under heavy CPU contention.
    await new Promise((resolve) => setTimeout(resolve, 650));
    expect(result.current.currentPage).toBe(3);
    expect(currentSearch).toContain("page=3");
    expect(currentSearch).not.toContain("page=1");
    const listCalls = mockGet.mock.calls.filter(([url]) => url === "/expenses");
    expect(listCalls).toHaveLength(1);
    expect(listCallParams()).toMatchObject({ skip: 40 });
  });

  it("g3: a deep-linked ?q= is applied on the first fetch with no transient unfiltered request", async () => {
    mockApiResponses();
    const { result } = renderHook(() => useExpensesData(true), {
      wrapper: wrapperWithRoute("/expenses?q=tools&page=3"),
    });
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.searchTerm).toBe("tools");
    expect(result.current.currentPage).toBe(3);
    expect(result.current.hasActiveFilters).toBe(true);

    const listCalls = mockGet.mock.calls.filter(([url]) => url === "/expenses");
    expect(listCalls).toHaveLength(1);
    expect(listCalls[0][1]).toMatchObject({ params: { q: "tools", skip: 40 } });

    // The summary and analytics slices see the same deep-linked query on call 1.
    const summaryCall = mockGet.mock.calls.find(
      ([url, config]) => url === "/expenses/summary" && (config as { params?: unknown })?.params,
    );
    expect(summaryCall?.[1]).toMatchObject({ params: { q: "tools" } });
    expect(mockGet).toHaveBeenCalledWith("/expenses/analytics/period", {
      params: { q: "tools", month: "2026-12" },
    });
    expect(currentSearch).toContain("q=tools");
    expect(currentSearch).toContain("page=3");
  });
});

describe("useExpensesData — bulk decisions & selection", () => {
  it("i1: bulk approve success toasts the count and refetches the ledger", async () => {
    mockApiResponses();
    mockPost.mockImplementation((url: string) =>
      url === "/expenses/bulk-decision"
        ? Promise.resolve({
            data: { action: "approve", decided_ids: [1, 2], decided_count: 2, skipped: [], total_requested: 2 },
          })
        : Promise.resolve({ data: null }),
    );
    const { result } = renderHook(() => useExpensesData(true), { wrapper: wrapperWithRoute("/expenses") });
    await waitFor(() => expect(result.current.loading).toBe(false));

    mockGet.mockClear();
    let out: ExpenseBulkDecisionResult | null = null;
    await act(async () => {
      out = await result.current.bulkDecideExpenses("approve", [1, 2]);
    });
    expect(out).toMatchObject({ decided_count: 2, skipped: [] });
    expect(toastMock.success).toHaveBeenCalledWith(
      i18n.t("expenses.bulkApproveSuccess", { ns: "owner", count: 2 }),
    );
    expect(mockGet).toHaveBeenCalledWith("/expenses", expect.anything());
    expect(result.current.bulkBusy).toBe(false);
  });

  it("i2: a partial bulk decision uses the callable toast with the warning icon", async () => {
    mockApiResponses();
    mockPost.mockImplementation((url: string) =>
      url === "/expenses/bulk-decision"
        ? Promise.resolve({
            data: { action: "approve", decided_ids: [1], decided_count: 1, skipped: [{ id: 2, detail: "locked" }], total_requested: 2 },
          })
        : Promise.resolve({ data: null }),
    );
    const { result } = renderHook(() => useExpensesData(true), { wrapper: wrapperWithRoute("/expenses") });
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.bulkDecideExpenses("approve", [1, 2]);
    });
    // skipped > 0 → the callable toast (not .success) carries the ⚠️ icon + counts.
    expect(toastMock).toHaveBeenCalledWith(
      i18n.t("expenses.bulkPartial", { ns: "owner", decided: 1, skipped: 1 }),
      { icon: "⚠️" },
    );
    expect(toastMock.success).not.toHaveBeenCalled();
  });

  it("i3: a bulk error surfaces the API detail and does not refetch", async () => {
    mockApiResponses();
    mockPost.mockImplementation((url: string) =>
      url === "/expenses/bulk-decision"
        ? Promise.reject({ response: { data: { detail: "الشهر مقفول" } } })
        : Promise.resolve({ data: null }),
    );
    const { result } = renderHook(() => useExpensesData(true), { wrapper: wrapperWithRoute("/expenses") });
    await waitFor(() => expect(result.current.loading).toBe(false));

    mockGet.mockClear();
    let out: ExpenseBulkDecisionResult | null = { decided_count: -1, decided_ids: [], skipped: [], action: "approve", total_requested: 0 };
    await act(async () => {
      out = await result.current.bulkDecideExpenses("approve", [1]);
    });
    expect(out).toBeNull();
    expect(toastMock.error).toHaveBeenCalledWith("الشهر مقفول");
    expect(mockGet.mock.calls.find(([u]) => u === "/expenses")).toBeUndefined();
    expect(result.current.bulkBusy).toBe(false);
  });

  it("i4: bulk input coercion — invalid/empty ids make no request; duplicates dedupe", async () => {
    mockApiResponses();
    const { result } = renderHook(() => useExpensesData(true), { wrapper: wrapperWithRoute("/expenses") });
    await waitFor(() => expect(result.current.loading).toBe(false));

    mockPost.mockClear();
    let out: ExpenseBulkDecisionResult | null = { decided_count: -1, decided_ids: [], skipped: [], action: "approve", total_requested: 0 };
    await act(async () => {
      out = await result.current.bulkDecideExpenses("approve", ["abc"]);
    });
    expect(out).toBeNull();
    expect(mockPost).not.toHaveBeenCalled();

    out = { decided_count: -1, decided_ids: [], skipped: [], action: "approve", total_requested: 0 };
    await act(async () => {
      out = await result.current.bulkDecideExpenses("approve", []);
    });
    expect(out).toBeNull();
    expect(mockPost).not.toHaveBeenCalled();

    mockPost.mockImplementation(() =>
      Promise.resolve({ data: { decided_ids: [1, 2], decided_count: 2, skipped: [], total_requested: 2 } }),
    );
    await act(async () => {
      await result.current.bulkDecideExpenses("approve", [1, 1, "2"]);
    });
    expect(mockPost).toHaveBeenCalledWith("/expenses/bulk-decision", { action: "approve", ids: [1, 2] });
  });

  it("j: selection is string-keyed and idempotent, and a refetch clears it", async () => {
    mockApiResponses();
    const { result } = renderHook(() => useExpensesData(true), { wrapper: wrapperWithRoute("/expenses") });
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => {
      result.current.toggleExpenseSelection(5, true);
    });
    expect(result.current.selectedExpenseIds).toEqual(["5"]);
    act(() => {
      result.current.toggleExpenseSelection(5, true); // idempotent
    });
    expect(result.current.selectedExpenseIds).toEqual(["5"]);
    act(() => {
      result.current.toggleExpenseSelection(5, false);
    });
    expect(result.current.selectedExpenseIds).toEqual([]);

    act(() => {
      result.current.toggleExpenseSelection(7, true);
      result.current.toggleExpenseSelection(8, true);
    });
    expect(result.current.selectedExpenseIds).toEqual(["7", "8"]);
    act(() => {
      result.current.clearExpenseSelection();
    });
    expect(result.current.selectedExpenseIds).toEqual([]);

    // A refetch clears stale selections so ids from a different filtered set
    // can never be decided by accident.
    act(() => {
      result.current.toggleExpenseSelection(7, true);
    });
    expect(result.current.selectedExpenseIds).toEqual(["7"]);
    mockGet.mockClear();
    act(() => {
      result.current.setCurrentPage(2);
    });
    await waitFor(() => expect(result.current.selectedExpenseIds).toEqual([]));
  });
});

describe("useExpensesData — quick ranges, saved views, catalog & derived values", () => {
  it("h: quick-range presets compute the right salon-month windows (clock pinned 2026-12-15)", async () => {
    mockApiResponses();
    const { result } = renderHook(() => useExpensesData(true), { wrapper: wrapperWithRoute("/expenses") });
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => {
      result.current.onQuickRange("lastMonth");
    });
    expect(result.current.dateFrom).toBe("2026-11-01");
    expect(result.current.dateTo).toBe("2026-11-30");
    expect(result.current.quickRange).toBe("lastMonth");
    expect(result.current.currentPage).toBe(1);

    act(() => {
      result.current.onQuickRange("thisYear");
    });
    expect(result.current.dateFrom).toBe("2026-01-01");
    expect(result.current.dateTo).toBe("2026-12-15");

    act(() => {
      result.current.onQuickRange("all");
    });
    expect(result.current.dateFrom).toBe("");
    expect(result.current.dateTo).toBe("");

    act(() => {
      result.current.onQuickRange("thisMonth");
    });
    expect(result.current.dateFrom).toBe("2026-12-01");
    expect(result.current.dateTo).toBe("2026-12-15");

    // "custom" leaves the dates exactly as typed (no chip stays lit).
    act(() => {
      result.current.setDateFrom("2026-03-03");
      result.current.setDateTo("2026-03-05");
    });
    act(() => {
      result.current.onQuickRange("custom");
    });
    expect(result.current.dateFrom).toBe("2026-03-03");
    expect(result.current.dateTo).toBe("2026-03-05");
    expect(result.current.quickRange).toBe("custom");
  });

  it("k1: applySavedView with a custom range sets every state verbatim", async () => {
    mockApiResponses();
    const { result } = renderHook(() => useExpensesData(true), { wrapper: wrapperWithRoute("/expenses") });
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => {
      result.current.applySavedView({
        q: "إيجار", category: "rent", payment_method: "card", status: "approved",
        created_by: "3", date_from: "2026-05-01", date_to: "2026-05-31",
        range: "custom", sort: "title", analytics_month: "2026-05",
      });
    });
    expect(result.current.searchTerm).toBe("إيجار");
    expect(result.current.categoryFilter).toBe("rent");
    expect(result.current.paymentFilter).toBe("card");
    expect(result.current.statusFilter).toBe("approved");
    expect(result.current.createdByFilter).toBe("3");
    expect(result.current.dateFrom).toBe("2026-05-01");
    expect(result.current.dateTo).toBe("2026-05-31");
    expect(result.current.quickRange).toBe("custom");
    expect(result.current.sort).toBe("title");
    expect(result.current.analyticsMonth).toBe("2026-05");
    expect(result.current.currentPage).toBe(1);
  });

  it("k2: applySavedView with a preset range computes dates relative to today, ignoring frozen dates", async () => {
    mockApiResponses();
    const { result } = renderHook(() => useExpensesData(true), { wrapper: wrapperWithRoute("/expenses") });
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => {
      result.current.applySavedView({
        q: "", category: "all", payment_method: "all", status: "all", created_by: "all",
        date_from: "2020-01-01", date_to: "2020-12-31", // frozen — ignored for presets
        range: "lastMonth", sort: "banana", analytics_month: "",
      });
    });
    // Preset → dates relative to the pinned today (2026-12-15), payload dates dropped.
    expect(result.current.dateFrom).toBe("2026-11-01");
    expect(result.current.dateTo).toBe("2026-11-30");
    expect(result.current.quickRange).toBe("lastMonth");
    // Invalid sort falls back to the default.
    expect(result.current.sort).toBe("-expense_date");
  });

  it("k3: clearAllFilters resets every filter to its default", async () => {
    mockApiResponses();
    const { result } = renderHook(() => useExpensesData(true), { wrapper: wrapperWithRoute("/expenses") });
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => {
      result.current.setCategoryFilter("rent");
      result.current.setStatusFilter("approved");
      result.current.setSearchTerm("x");
      result.current.setCurrentPage(3);
    });
    act(() => {
      result.current.clearAllFilters();
    });
    expect(result.current.categoryFilter).toBe("all");
    expect(result.current.paymentFilter).toBe("all");
    expect(result.current.statusFilter).toBe("all");
    expect(result.current.createdByFilter).toBe("all");
    expect(result.current.searchTerm).toBe("");
    expect(result.current.quickRange).toBe("thisMonth");
    expect(result.current.dateFrom).toBe("2026-12-01");
    expect(result.current.dateTo).toBe("2026-12-15");
    expect(result.current.currentPage).toBe(1);
    expect(result.current.selectedExpenseIds).toEqual([]);
    expect(result.current.hasActiveFilters).toBe(false);
  });

  it("k4: savedViewPayload reflects current state and uses the raw searchTerm (not debounced)", async () => {
    mockApiResponses();
    const { result } = renderHook(() => useExpensesData(true), { wrapper: wrapperWithRoute("/expenses") });
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => {
      result.current.setSearchTerm("fresh"); // typed before the 400ms debounce fires
    });
    expect(result.current.savedViewPayload.q).toBe("fresh");
    expect(result.current.savedViewPayload).toMatchObject({
      category: "all", payment_method: "all", status: "all", created_by: "all",
      date_from: "2026-12-01", date_to: "2026-12-15", range: "thisMonth", sort: "-expense_date",
    });
  });

  it("l: seeds the category catalog and creators, and accumulates across requests", async () => {
    mockApiResponses({
      creators: [{ id: 7, name: "Owner", username: "owner", role: "owner", expense_count: 5 }],
      categories: [{ code: "rent", label_ar: "إيجار" }, { code: "tools", label_ar: "أدوات" }],
    });
    const { result } = renderHook(() => useExpensesData(true), { wrapper: wrapperWithRoute("/expenses") });
    await waitFor(() => expect(result.current.creators).toHaveLength(1));
    expect(result.current.creators[0]).toMatchObject({ id: 7, name: "Owner" });
    // The independent /expenses/categories chain merges its codes into the catalog.
    await waitFor(() => expect(result.current.categoryCatalog).toMatchObject({ rent: "إيجار", tools: "أدوات" }));

    // A filter change + refetch keeps the previously-learned categories (accumulation).
    act(() => {
      result.current.setCategoryFilter("rent");
    });
    await waitFor(() => expect(result.current.categoryFilter).toBe("rent"));
    expect(result.current.categoryCatalog).toMatchObject({ rent: "إيجار", tools: "أدوات" });
  });

  it("m: derives chart data, page total (rejected excluded) and the active-filter flag", async () => {
    mockApiResponses({
      list: {
        data: [
          { id: 1, status: "approved", amount: 5000 },
          { id: 2, status: "pending_audit", amount: 1200 },
          { id: 3, status: "rejected", amount: 999 },
        ],
        headers: { "x-total-count": "3", "x-page-size": "20" },
      },
    });
    const { result } = renderHook(() => useExpensesData(true), { wrapper: wrapperWithRoute("/expenses") });
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.categoryData).toHaveLength(2);
    expect(result.current.categoryData[0]).toMatchObject({ value: 5000 });
    expect(typeof result.current.categoryData[0].name).toBe("string");
    expect(typeof result.current.categoryData[0].color).toBe("string");
    // paymentData carries the count (the tooltip regression fix).
    expect(result.current.paymentData).toHaveLength(1);
    expect(result.current.paymentData[0]).toMatchObject({ value: 5000, count: 1 });
    // pageTotal sums approved + pending_audit only; the rejected row is excluded.
    expect(result.current.pageTotal).toBe(6200);
    expect(result.current.filteredTotal).toBe(5000);
    expect(result.current.pendingTotal).toBe(1200);
    expect(result.current.pendingCount).toBe(1);

    expect(result.current.hasActiveFilters).toBe(false);
    act(() => {
      result.current.setStatusFilter("approved");
    });
    expect(result.current.hasActiveFilters).toBe(true);
  });

  it("n: row actions approve/reject/view fire the right toasts, refetch and view state", async () => {
    mockApiResponses();
    const { result } = renderHook(() => useExpensesData(true), { wrapper: wrapperWithRoute("/expenses") });
    await waitFor(() => expect(result.current.loading).toBe(false));

    // approve → success toast + refetch
    mockPost.mockImplementation((url: string) =>
      url === "/expenses/3/approve" ? Promise.resolve({ data: {} }) : Promise.resolve({ data: null }),
    );
    mockGet.mockClear();
    await act(async () => {
      await result.current.handleApprove(3);
    });
    expect(mockPost).toHaveBeenCalledWith("/expenses/3/approve");
    expect(toastMock.success).toHaveBeenCalledWith(i18n.t("expenses.approveSuccess", { ns: "owner" }));
    expect(mockGet).toHaveBeenCalledWith("/expenses", expect.anything());

    // reject → failure surfaces the API detail string
    mockPost.mockImplementation((url: string) =>
      url === "/expenses/4/reject"
        ? Promise.reject({ response: { data: { detail: "مرفوض" } } })
        : Promise.resolve({ data: null }),
    );
    toastMock.error.mockClear();
    await act(async () => {
      await result.current.handleReject(4);
    });
    expect(toastMock.error).toHaveBeenCalledWith("مرفوض");

    // view → opens the details panel with the row
    const rec: ExpenseRecord = { id: 5, title: "x" };
    act(() => {
      result.current.handleView(rec);
    });
    expect(result.current.viewItem).toEqual(rec);
    expect(result.current.isViewOpen).toBe(true);
  });
});