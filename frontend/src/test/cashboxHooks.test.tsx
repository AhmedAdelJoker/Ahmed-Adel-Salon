import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import i18n from "@/i18n";
import { useCashbox, useCashboxMonthly } from "@/features/cashbox";
import cashboxService from "@/services/cashboxService";
import type { Transaction } from "@/types/cashbox";

vi.mock("@/services/cashboxService", () => ({
  default: {
    getMonths: vi.fn(),
    getMonthReport: vi.fn(),
    approveMonth: vi.fn(),
    getOverview: vi.fn(),
    getSummary: vi.fn(),
    listTransactions: vi.fn(),
    createTransaction: vi.fn(),
    voidTransaction: vi.fn(),
    downloadReceiptPdf: vi.fn(),
  },
}));

const svc = cashboxService as any;

const tx: Transaction = {
  id: 7,
  transaction_no: "CASH-0007",
  reference_no: "REF-7",
  type: "manual_deposit",
  notes: "دفعة",
  payment_method: "cash",
  direction: "in",
  is_voided: 0,
  transaction_date: "2026-12-13T10:00:00Z",
  created_at: "2026-12-13T10:00:00Z",
  amount: 250,
  balance_after: 1250,
};

function makeWrapper() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}

describe("useCashbox (TanStack)", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("ar");
    vi.clearAllMocks();
    svc.getOverview.mockResolvedValue({
      summary: { cash_balance: 1250, period_in: 250, period_out: 0, period_net: 250 },
      trend: [],
      drawer: { balance: 10, open_shifts: 0 },
      insights: null,
    });
    svc.listTransactions.mockResolvedValue({ items: [tx], total: 1, page: 1 });
    svc.createTransaction.mockResolvedValue({ ...tx, id: 8 });
  });

  it("loads overview + ledger and resolves the unified scope range", async () => {
    const { result } = renderHook(() => useCashbox({ ledgerMonth: { year: 2026, month: 12 } }), {
      wrapper: makeWrapper(),
    });

    await waitFor(() => expect(result.current.transactions).toHaveLength(1));
    expect(result.current.summary.cash_balance).toBe(1250);
    expect(result.current.scopeRange).toEqual({});
    expect(svc.getOverview).toHaveBeenCalledTimes(1);
    expect(svc.listTransactions).toHaveBeenCalledTimes(1);

    act(() => result.current.setPeriod("month"));
    await waitFor(() =>
      expect(svc.listTransactions).toHaveBeenLastCalledWith(
        expect.objectContaining({ from_date: "2026-12-01", to_date: "2026-12-31" }),
      ),
    );
    await waitFor(() =>
      expect(svc.getOverview).toHaveBeenLastCalledWith(
        expect.objectContaining({ from_date: "2026-12-01", to_date: "2026-12-31" }),
      ),
    );
  });

  it("creates with an idempotency key and invalidates the cashbox cache", async () => {
    const { result } = renderHook(() => useCashbox({ ledgerMonth: { year: 2026, month: 12 } }), {
      wrapper: makeWrapper(),
    });
    await waitFor(() => expect(result.current.transactions).toHaveLength(1));
    const overviewCallsBefore = svc.getOverview.mock.calls.length;

    let ok = false;
    await act(async () => {
      ok = await result.current.createTransaction({ direction: "in", amount: 100, notes: "جديدة" });
    });
    expect(ok).toBe(true);
    const payload = svc.createTransaction.mock.calls[0][0];
    expect(typeof payload.idempotency_key).toBe("string");
    expect(payload.idempotency_key.length).toBeGreaterThan(0);
    await waitFor(() => expect(svc.getOverview.mock.calls.length).toBeGreaterThan(overviewCallsBefore));
  });
});

describe("useCashboxMonthly (TanStack)", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("ar");
    vi.clearAllMocks();
    svc.getMonths.mockResolvedValue({
      months: [
        { year: 2026, month: 11, total_in: 100, total_out: 0, net: 100, transaction_count: 1, approved: false, approved_at: null },
        { year: 2026, month: 12, total_in: 0, total_out: 0, net: 0, transaction_count: 0, approved: false, approved_at: null },
      ],
      count: 2,
      first: { year: 2026, month: 11 },
      last: { year: 2026, month: 12 },
      current_year: 2026,
      first_data_date: "2026-11-03",
      available_years: [2026],
    });
    svc.getMonthReport.mockResolvedValue({
      year: 2026, month: 11, approved: false, can_approve: true, closure: null,
    });
    svc.approveMonth.mockResolvedValue({
      year: 2026, month: 11, approved: true, can_approve: false, closure: { id: 1 },
    });
  });

  it("loads months + report and reports month navigation bounds", async () => {
    const onSelect = vi.fn();
    const { result } = renderHook(
      () => useCashboxMonthly({ selected: { year: 2026, month: 12 }, onSelect, enabled: true }),
      { wrapper: makeWrapper() },
    );
    await waitFor(() => expect(result.current.months).toHaveLength(2));
    await waitFor(() => expect(result.current.report).not.toBeNull());
    expect(result.current.canGoOlder).toBe(true);
    expect(result.current.canGoNewer).toBe(false);

    act(() => result.current.goOlder());
    expect(onSelect).toHaveBeenCalledWith({ year: 2026, month: 11 });
  });

  it("does not fetch the report while disabled, and approve refetches months", async () => {
    const { result } = renderHook(
      () => useCashboxMonthly({ selected: { year: 2026, month: 11 }, enabled: false }),
      { wrapper: makeWrapper() },
    );
    await waitFor(() => expect(result.current.months).toHaveLength(2));
    expect(svc.getMonthReport).not.toHaveBeenCalled();
    expect(result.current.loading).toBe(false);

    const monthsCallsBefore = svc.getMonths.mock.calls.length;
    let ok = false;
    await act(async () => {
      ok = await result.current.approve("ملحوظة");
    });
    expect(ok).toBe(true);
    expect(svc.approveMonth).toHaveBeenCalledWith(2026, 11, "ملحوظة");
    await waitFor(() => expect(svc.getMonths.mock.calls.length).toBeGreaterThan(monthsCallsBefore));
  });
});
