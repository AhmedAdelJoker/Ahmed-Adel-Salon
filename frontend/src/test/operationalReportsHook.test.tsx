import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import api from "@/services/api";
import {
  useOperationalReports,
  type UseOperationalReportsOptions,
} from "@/features/operational-reports/hooks/useOperationalReports";
import type { OperationalUrlState } from "@/features/operational-reports/types";

vi.mock("@/services/api", () => ({
  default: { get: vi.fn() },
}));

vi.mock("react-hot-toast", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

const apiGet = vi.mocked(api.get);

const RANGE = { from: "2026-12-01", to: "2026-12-07" };

function payload() {
  return {
    cash: {
      income: 1200,
      expenses: 300,
      net: 900,
      margin_pct: 75,
      timeline: [{ date: "2026-12-01", label: "01/12", income: 1200, expenses: 300, net: 900 }],
      categories: [{ key: "x", label_key: "x", value: 300 }],
      methods: [{ key: "m", label_key: "m", value: 1200 }],
      rows: [],
    },
    invoices: {
      count: 4,
      revenue: 1000,
      gross_revenue: 1100,
      timeline: [{ date: "2026-12-01", label: "01/12", revenue: 1000, count: 4 }],
      staff_ranking: [
        { id: 1, name: "A", revenue: 600, services: 2, invoices: 2, commission: 60, avg_ticket: 300 },
      ],
      service_ranking: [{ id: 1, name: "Haircut", count: 3, revenue: 900 }],
      payment_methods: [{ key: "cash", label_key: "cash", value: 1000 }],
    },
    appointments: {
      booked: 10,
      completed: 7,
      cancelled: 2,
      no_show: 1,
      completion_pct: 70,
      by_hour: [{ hour: "10:00", count: 3 }],
      by_status: [{ status: "completed", count: 7 }],
    },
    previous: {
      cash: { income: 1000, expenses: 250, net: 750 },
      invoices: { revenue: 900 },
    },
    target: { monthly_target: 50000, range_revenue: 1000, pct: 2, expected_pct: 3, pace_delta_pct: -1, in_single_month: true },
    failures: {},
  };
}

function wrapper({ children }: { children: React.ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

async function renderReports(options: UseOperationalReportsOptions = {}) {
  const hook = renderHook(() => useOperationalReports(options), { wrapper });
  await waitFor(() => expect(hook.result.current.hasLoaded).toBe(true));
  return hook;
}

beforeEach(() => {
  vi.clearAllMocks();
  apiGet.mockImplementation(async (url: string) => {
    if (url === "/reports/operational/ledger") {
      return {
        data: {
          items: [
            {
              id: 7,
              date: "2026-12-02",
              time: "14:30",
              note: "Cash in",
              type: "invoice_payment",
              type_label_key: "opRep.types.invoicePayment",
              direction: "in",
              amount: 250,
              method: "cash",
              method_label_key: "opRep.methods.cash",
              reference_no: "INV-7",
              voided: false,
            },
          ],
          total: 1,
          voided_count: 0,
          voided_value: 0,
        },
      } as never;
    }
    return { data: payload() } as never;
  });
});

describe("useOperationalReports (React Query)", () => {
  it("requests the URL-provided window and maps the payload", async () => {
    const { result } = await renderReports({ initialState: { range: RANGE, preset: "custom" } });

    expect(apiGet).toHaveBeenCalledWith(
      "/reports/operational",
      expect.objectContaining({ params: { from_date: RANGE.from, to_date: RANGE.to, compare: true } }),
    );
    expect(result.current.cash.income).toBe(1200);
    expect(result.current.invoices.staffRanking[0]?.name).toBe("A");
    expect(result.current.appointments.completionPct).toBe(70);
    expect(result.current.failures).toEqual({ cash: false, invoices: false, appointments: false });
  });

  it("keeps per-section degradation instead of zeroing a failed source", async () => {
    apiGet.mockResolvedValueOnce({
      data: {
        ...payload(),
        cash: null,
        failures: { cash: true },
      },
    } as never);

    const { result } = await renderReports({ initialState: { range: RANGE } });

    expect(result.current.failures.cash).toBe(true);
    expect(result.current.failures.invoices).toBe(false);
    // A failed section is not a confident zero: the panels read the flag.
    expect(result.current.loadError).toBeNull();
  });

  it("surfaces a load error when the whole request fails", async () => {
    apiGet.mockRejectedValueOnce(new Error("network"));
    const hook = renderHook(() => useOperationalReports({ initialState: { range: RANGE } }), {
      wrapper,
    });
    await waitFor(() => expect(hook.result.current.loadError).not.toBeNull());
    expect(hook.result.current.hasLoaded).toBe(false);
  });

  it("fetches the ledger page lazily and maps its rows", async () => {
    const { result } = await renderReports({ initialState: { range: RANGE } });
    expect(apiGet).not.toHaveBeenCalledWith("/reports/operational/ledger", expect.anything());

    act(() => result.current.setActiveTab("ledger"));

    await waitFor(() => expect(result.current.ledgerRows).toHaveLength(1));
    expect(result.current.ledgerRows[0]?.referenceNo).toBe("INV-7");
    expect(result.current.ledgerTotal).toBe(1);
  });

  it("surfaces a ledger fetch failure instead of a clean empty table", async () => {
    apiGet.mockImplementation(async (url: string) => {
      if (url === "/reports/operational/ledger") throw new Error("network");
      return { data: payload() } as never;
    });
    const { result } = await renderReports({ initialState: { range: RANGE } });

    act(() => result.current.setActiveTab("ledger"));

    await waitFor(() => expect(result.current.ledgerError).not.toBeNull());
    expect(result.current.ledgerRows).toHaveLength(0);
  });

  it("reports state changes for the page to sync into the URL", async () => {
    const onStateChange = vi.fn<(state: OperationalUrlState) => void>();
    const { result } = await renderReports({
      initialState: { range: RANGE, preset: "custom", tab: "overview" },
      onStateChange,
    });

    act(() => result.current.setActiveTab("performance"));

    await waitFor(() =>
      expect(onStateChange).toHaveBeenLastCalledWith(
        expect.objectContaining({ tab: "performance", preset: "custom", range: RANGE }),
      ),
    );
  });
});
