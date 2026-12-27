import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

import i18n from "@/i18n";
import { getDailySummaryLabels } from "@/features/daily-summary/labels";
import type { CashSettlementRead } from "@/features/daily-summary/types";
import { approveCashSettlement, settleShift, useCashSettlement } from "@/hooks/useApi";
import CashboxSettlement from "@/pages/owner/CashboxSettlement";

vi.mock("@/features/operational-reports", () => ({
  SavedViewsMenu: () => null,
}));

vi.mock("@/hooks/useApi", () => ({
  useCashSettlement: vi.fn(),
  settleShift: vi.fn(),
  approveCashSettlement: vi.fn(),
  reopenCashSettlement: vi.fn(),
  fetchCashSettlementExport: vi.fn(),
  fetchCashSettlement: vi.fn(),
  useCashSettlementShiftDetail: () => ({ data: undefined, isLoading: false }),
}));

vi.mock("react-hot-toast", () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
}));

const labels = getDailySummaryLabels(true);

function reportFor(date: string): CashSettlementRead {
  return {
    date,
    can_settle: true,
    can_approve: true,
    can_reopen: false,
    summary: {
      total_expected: 200,
      total_expected_counted: 100,
      total_actual: 100,
      total_variance: 0,
      total_in: 100,
      total_out: 0,
      net_flow: 100,
      shift_count: 2,
      settled_count: 1,
      overage_count: 0,
      shortage_count: 0,
      approved_count: 0,
      pending_approval_count: 1,
      legacy_settlement_count: 0,
    },
    shifts: [
      {
        id: 1,
        status: "closed",
        user: { full_name: "Cashier" },
        opened_at: `${date}T09:00:00`,
        closed_at: `${date}T17:00:00`,
        opening_cash: 100,
        expected_closing_cash: 100,
        actual_closing_cash: null,
        variance: null,
        total_sales: 100,
        invoice_count: 1,
        discount_total: 0,
        cash_in_total: 100,
        cash_out_total: 0,
        net_cash_flow: 100,
        movements: [],
        is_settled: false,
        settlement_audit: null,
        approval_audit: null,
        approval_status: "not_counted",
      },
      {
        id: 2,
        status: "closed",
        user: { full_name: "Manager" },
        opened_at: `${date}T09:00:00`,
        closed_at: `${date}T17:00:00`,
        opening_cash: 100,
        expected_closing_cash: 100,
        actual_closing_cash: 100,
        variance: 0,
        total_sales: 100,
        invoice_count: 1,
        discount_total: 0,
        cash_in_total: 100,
        cash_out_total: 0,
        net_cash_flow: 100,
        movements: [],
        is_settled: true,
        settlement_audit: {
          action: "settled",
          expected_closing_cash: 100,
          actual_closing_cash: 100,
          variance: 0,
          created_at: `${date}T17:00:00`,
          created_by_name: "Manager",
        },
        approval_audit: null,
        approval_status: "pending",
      },
    ],
  };
}

function renderPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const tree = () => (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/owner/cashbox-settlement?date=2026-11-29"]}>
        <CashboxSettlement />
      </MemoryRouter>
    </QueryClientProvider>
  );
  const view = render(tree());
  return { ...view, refresh: () => view.rerender(tree()) };
}

function expectReportActionsDisabled() {
  expect(screen.getByRole("button", { name: labels.settlementExport })).toBeDisabled();
  expect(screen.getByRole("button", { name: labels.settlementPrint })).toBeDisabled();
  for (const button of screen.getAllByRole("button", { name: new RegExp(labels.settlementApproveButton) })) {
    expect(button).toBeDisabled();
  }
  for (const button of screen.getAllByRole("button", { name: new RegExp(labels.settlementSettleButton) })) {
    expect(button).toBeDisabled();
  }
}

function expectReportActionsEnabled() {
  expect(screen.getByRole("button", { name: labels.settlementExport })).toBeEnabled();
  expect(screen.getByRole("button", { name: labels.settlementPrint })).toBeEnabled();
  expect(screen.getAllByRole("button", { name: new RegExp(labels.settlementApproveButton) })[0]).toBeEnabled();
  expect(screen.getAllByRole("button", { name: new RegExp(labels.settlementSettleButton) })[0]).toBeEnabled();
}

describe("settlement report date safety", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("ar");
    vi.clearAllMocks();
  });

  it("disables previous-day actions until the selected date has loaded", () => {
    const previous = reportFor("2026-11-29");
    const next = reportFor("2026-11-30");
    const hook = vi.mocked(useCashSettlement);
    hook.mockReturnValue({
      data: previous,
      isLoading: false,
      isFetching: false,
      isError: false,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof useCashSettlement>);

    const view = renderPage();
    expect(hook).toHaveBeenCalledWith("2026-11-29");
    expect(screen.getByLabelText(labels.pickDate, { selector: "input" })).toHaveValue("2026-11-29");
    expectReportActionsEnabled();

    hook.mockReturnValue({
      data: previous,
      isLoading: false,
      isFetching: true,
      isError: false,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof useCashSettlement>);
    view.refresh();

    fireEvent.click(screen.getByRole("button", { name: labels.nextDay }));
    expect(hook).toHaveBeenLastCalledWith("2026-11-30");
    expect(screen.getByLabelText(labels.pickDate, { selector: "input" })).toHaveValue("2026-11-30");
    expectReportActionsDisabled();

    hook.mockReturnValue({
      data: next,
      isLoading: false,
      isFetching: false,
      isError: false,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof useCashSettlement>);
    view.refresh();

    expect(screen.getByLabelText(labels.pickDate, { selector: "input" })).toHaveValue("2026-11-30");
    expectReportActionsEnabled();
    expect(settleShift).not.toHaveBeenCalled();
    expect(approveCashSettlement).not.toHaveBeenCalled();
  });
});
