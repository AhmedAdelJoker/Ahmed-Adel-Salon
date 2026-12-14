import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  HistoryPanel,
  getFinancialRulesHistory,
} from "@/features/financial-rules";

// Mock by resolved module path: the component imports the service
// relatively, which resolves to this same file.
vi.mock("@/features/financial-rules/services/financialRulesService", () => ({
  getFinancialRules: vi.fn(),
  saveFinancialRules: vi.fn(),
  getFinancialRulesHistory: vi.fn(),
  restoreFinancialRules: vi.fn(),
  previewFinancialRules: vi.fn(),
  downloadFinancialRulesExport: vi.fn(),
}));

const t = (key: string, options?: Record<string, unknown>) =>
  options?.count !== undefined ? `${key}:${options.count}` : key;

function renderPanel() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <HistoryPanel t={t} locale="ar-EG" currentVersion={6} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.mocked(getFinancialRulesHistory).mockReset();
});

describe("HistoryPanel", () => {
  it("renders actor, reason and expands the before/after diff", async () => {
    vi.mocked(getFinancialRulesHistory).mockResolvedValue([
      {
        id: 9,
        version: 5,
        changed_by_id: 2,
        changed_by_name: "أحمد المالك",
        reason: "رفع ضريبة القيمة المضافة",
        old_values: { taxRate: 0, cashierDiscountLimit: 50 },
        new_values: { taxRate: 14, cashierDiscountLimit: 25 },
        created_at: "2026-12-01T10:00:00",
      },
    ] as never);

    renderPanel();

    expect(await screen.findByText("أحمد المالك")).toBeInTheDocument();
    expect(screen.getByText("رفع ضريبة القيمة المضافة")).toBeInTheDocument();
    expect(screen.getByText("finRules.changesCount:2")).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText("finRules.expandChanges"));

    // Diff labels resolve through FIELD_META; values show before -> after.
    expect(screen.getByText("finRules.field.taxRate")).toBeInTheDocument();
    expect(screen.getByText("finRules.field.cashierLimit")).toBeInTheDocument();
    expect(screen.getByText("14")).toBeInTheDocument();
    expect(screen.getByText("25")).toBeInTheDocument();
  });

  it("renders bracket diffs as readable ladders, not raw JSON", async () => {
    vi.mocked(getFinancialRulesHistory).mockResolvedValue([
      {
        id: 11,
        version: 7,
        changed_by_id: 2,
        changed_by_name: "أحمد المالك",
        reason: "تعديل الشريحة العليا",
        old_values: { incomeTaxBrackets: [{ upTo: 40000, rate: 0 }] },
        new_values: { incomeTaxBrackets: [{ upTo: null, rate: 27.5 }] },
        created_at: "2026-12-02T10:00:00",
      },
    ] as never);

    renderPanel();
    expect(await screen.findByText("أحمد المالك")).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText("finRules.expandChanges"));

    expect(screen.getByText(/27\.5%/)).toBeInTheDocument();
    expect(screen.getByText(/40000: 0%/)).toBeInTheDocument();
    expect(screen.queryByText(/\{/)).not.toBeInTheDocument();
  });

  it("identifies the restore target and its before/after values", async () => {
    vi.mocked(getFinancialRulesHistory).mockResolvedValue([
      {
        id: 12,
        version: 8,
        changed_by_id: 2,
        changed_by_name: "أحمد المالك",
        reason: "تعديل",
        old_values: { taxRate: 0, allowNegativeInventory: false },
        new_values: { taxRate: 14, allowNegativeInventory: true },
        created_at: "2026-12-03T09:30:00",
      },
    ] as never);

    renderPanel();
    expect(await screen.findByText("أحمد المالك")).toBeInTheDocument();

    fireEvent.click(screen.getByText("finRules.restoreAction"));

    expect(
      await screen.findByText("finRules.restoreTarget"),
    ).toBeInTheDocument();
    expect(screen.getByText("finRules.field.taxRate")).toBeInTheDocument();
    expect(screen.getByText("14")).toBeInTheDocument();
    expect(
      screen.getByText("finRules.protection.off"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("finRules.protection.on"),
    ).toBeInTheDocument();
  });

  it("shows the empty state when there is no history", async () => {
    vi.mocked(getFinancialRulesHistory).mockResolvedValue([] as never);

    renderPanel();

    expect(
      await screen.findByText("finRules.historyEmptyTitle"),
    ).toBeInTheDocument();
  });
});
