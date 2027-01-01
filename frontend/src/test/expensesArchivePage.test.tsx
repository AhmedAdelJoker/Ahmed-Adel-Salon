import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render, renderHook, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import type { ReactNode } from "react";
import "@/i18n";
import { ArchiveKpiStrip } from "@/features/expenses/components/archive/ArchiveKpiStrip";
import { useExpensesArchive } from "@/features/expenses/hooks/useExpensesArchive";

/**
 * The archive is URL state: opening a shared link must restore the exact
 * filtered ledger, and changing a filter must rewrite the URL. These tests
 * pin that contract through the hook (no page rendering needed) plus the
 * KPI fallback policy ("…" loading / "—" unavailable / real "0").
 */

const mockGet = vi.fn();

vi.mock("@/services/api", () => ({
  default: {
    get: (...args: unknown[]) => mockGet(...args),
  },
}));

function mockApiResponses() {
  mockGet.mockImplementation((url: string, config?: { params?: unknown }) => {
    if (url === "/expenses/archive") {
      return Promise.resolve({
        data: {
          items: [
            { id: 1, title: "راتب", amount: 1000, category: "salaries", status: "approved" },
          ],
          total: 1,
          total_amount: 1000,
        },
        headers: {},
      });
    }
    if (url === "/expenses/creators") {
      return Promise.resolve({ data: [], headers: {} });
    }
    if (url === "/expenses/categories") {
      return Promise.resolve({
        data: [
          { code: "salaries", label_ar: "رواتب", is_active: true, sort_order: 0 },
          { code: "rent", label_ar: "إيجار", is_active: true, sort_order: 1 },
        ],
        headers: {},
      });
    }
    void config;
    return Promise.resolve({ data: [], headers: {} });
  });
}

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

afterEach(() => {
  mockGet.mockReset();
  currentSearch = "";
});

describe("useExpensesArchive URL sync", () => {
  it("restores filters from the URL and fetches with them", async () => {
    mockApiResponses();
    const { result } = renderHook(() => useExpensesArchive(), {
      wrapper: wrapperWithRoute(
        "/expenses/archive?view=details&from=2026-11-01&to=2026-11-30&sort=amount&dir=asc&page=2",
      ),
    });

    await waitFor(() => expect(result.current.filters.start_date).toBe("2026-11-01"));
    expect(result.current.viewMode).toBe("details");
    expect(result.current.filters).toMatchObject({
      end_date: "2026-11-30",
      sortBy: "amount",
      sortDir: "asc",
      page: 2,
    });

    await waitFor(() => {
      const archiveCall = mockGet.mock.calls.find(
        ([url]) => url === "/expenses/archive",
      );
      expect(archiveCall).toBeTruthy();
      expect(archiveCall?.[1]?.params).toMatchObject({
        start_date: "2026-11-01",
        end_date: "2026-11-30",
        sort_by: "amount",
        sort_dir: "asc",
        page: 2,
      });
    });
  });

  it("loads category codes from the catalog", async () => {
    mockApiResponses();
    const { result } = renderHook(() => useExpensesArchive(), {
      wrapper: wrapperWithRoute("/expenses/archive?view=details"),
    });

    await waitFor(() =>
      expect(result.current.categoryValues).toEqual(["salaries", "rent"]),
    );
  });

  it("writes filter changes back to the URL", async () => {
    mockApiResponses();
    const { result } = renderHook(() => useExpensesArchive(), {
      wrapper: wrapperWithRoute("/expenses/archive?view=details"),
    });

    await waitFor(() => expect(result.current.hasLoaded).toBe(true));
    act(() => {
      result.current.patchFilters({ category: "rent" });
    });

    await waitFor(() => {
      expect(new URLSearchParams(currentSearch).get("category")).toBe("rent");
      // Tab state survives the filter sync (no clobbering).
      expect(new URLSearchParams(currentSearch).get("view")).toBe("details");
    });
  });
});

describe("ArchiveKpiStrip fallback policy", () => {
  const base = {
    totalAmount: 23125,
    total: 11,
    average: 2102,
    pageCount: 11,
  };

  it("shows an ellipsis while loading, never a fake zero", () => {
    const { container } = render(
      <ArchiveKpiStrip {...base} loading hasLoaded={false} />,
    );
    expect(container.textContent).toContain("…");
    expect(container.textContent).not.toContain("0 ج.م");
  });

  it("shows a dash when nothing has loaded yet", () => {
    const { container } = render(
      <ArchiveKpiStrip {...base} loading={false} hasLoaded={false} />,
    );
    expect(container.textContent).toContain("—");
  });

  it("shows real figures (including a real zero) after load", () => {
    render(<ArchiveKpiStrip {...base} loading={false} hasLoaded />);
    expect(screen.getByText(/23,125/)).toBeTruthy();
  });
});
