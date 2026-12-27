/**
 * The owner dashboard's request contract and its "stale figures" flag.
 *
 * - The employee drill-down used to send `?scope=employee`, which this endpoint
 *   reads as a legacy *period* alias -> 422. Only `employee_id` + `period` may go.
 * - `keepPreviousData` keeps the old period on screen; while that is true the
 *   page must be able to mark the numbers as not-yet-current (and refuse export).
 */

import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import api from "@/services/api";
import { useReportsDashboard } from "@/features/reports-dashboard/hooks/useReportsDashboard";

vi.mock("@/services/api", () => ({
  default: { get: vi.fn() },
}));

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1, role: "owner", full_name: "Owner" } }),
}));

const apiGet = vi.mocked(api.get);

function wrapperFor(initialEntry: string) {
  return function Wrapper({ children }: { children: React.ReactNode }) {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    return (
      <MemoryRouter initialEntries={[initialEntry]}>
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      </MemoryRouter>
    );
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("useReportsDashboard", () => {
  it("sends employee_id and period, never the URL's scope as a period", async () => {
    apiGet.mockResolvedValue({ data: { stats: {} } });

    renderHook(() => useReportsDashboard(), {
      wrapper: wrapperFor("/owner?scope=employee&employeeId=7&period=month"),
    });

    await waitFor(() => expect(apiGet).toHaveBeenCalled());
    const [url, config] = apiGet.mock.calls[0];
    expect(url).toBe("/owner/dashboard-stats");
    expect(config?.params).toEqual({ employee_id: "7", period: "month" });
    expect(config?.params).not.toHaveProperty("scope");
  });

  it("keeps a null new-customers count as unknown instead of dropping it to 0", async () => {
    apiGet.mockResolvedValue({ data: { stats: { newCustomersThisWeek: null } } });

    const { result } = renderHook(() => useReportsDashboard(), {
      wrapper: wrapperFor("/owner?period=week"),
    });

    await waitFor(() => expect(result.current.loading).toBe(false));
    // OWNER-07: the server says "could not count"; the page must render "—",
    // so the null has to survive the merge with DEFAULT_STATS.
    expect(result.current.stats.newCustomersThisWeek).toBeNull();
  });

  it("flags previous-period figures as stale while the new period loads", async () => {
    let resolveSecond: (value: unknown) => void = () => {};
    apiGet
      .mockResolvedValueOnce({ data: { stats: { todayRevenue: 100 } } })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveSecond = resolve;
          }),
      );

    const { result } = renderHook(() => useReportsDashboard(), {
      wrapper: wrapperFor("/owner?period=week"),
    });

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.stats.todayRevenue).toBe(100);
    expect(result.current.isStale).toBe(false);

    act(() => result.current.setPeriod("month"));

    await waitFor(() => expect(result.current.isStale).toBe(true));
    // In flight as well: the page refuses export on either flag, because a
    // same-period refetch can race the response just like a period switch.
    expect(result.current.refreshing).toBe(true);
    // The old figures are still what the page renders -- hence the flag.
    expect(result.current.stats.todayRevenue).toBe(100);
    expect(apiGet).toHaveBeenLastCalledWith("/owner/dashboard-stats", {
      params: { employee_id: null, period: "month" },
    });

    await act(async () => {
      resolveSecond({ data: { stats: { todayRevenue: 250 } } });
    });

    await waitFor(() => expect(result.current.isStale).toBe(false));
    expect(result.current.refreshing).toBe(false);
    expect(result.current.stats.todayRevenue).toBe(250);
  });
});
