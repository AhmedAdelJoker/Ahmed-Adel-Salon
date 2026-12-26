import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";

import i18n from "@/i18n";
import Sidebar from "@/components/layout/Sidebar";
import {
  buildDailySummaryCsv,
  type DailySummaryCsvLabels,
} from "@/features/daily-summary/utils";
import type { DailySummaryData } from "@/features/daily-summary/types";
import { useExpenseReceipt } from "@/features/expenses/hooks/useExpenseReceipt";
import { useFinancialReports } from "@/features/financial-reports/hooks/useFinancialReports";
import { useFinancialDrilldown } from "@/features/financial-reports/hooks/useFinancialDrilldown";
import api from "@/services/api";
import { businessSettingsService } from "@/services/businessSettingsService";

vi.mock("@/services/api", () => {
  const client = { get: vi.fn() };
  return { default: client, api: client, staticURL: "" };
});

vi.mock("@/services/businessSettingsService", () => ({
  businessSettingsService: { get: vi.fn(), update: vi.fn(), updateFinancial: vi.fn() },
}));

vi.mock("@/services/exportService", () => ({
  exportService: { downloadExcel: vi.fn(), downloadPdf: vi.fn(), downloadZip: vi.fn() },
}));

vi.mock("@/context/AuthContext", () => {
  const user = { role: "owner", full_name: "Owner", username: "owner" };
  return {
    useAuth: () => ({ user, currentUser: null, logout: vi.fn() }),
  };
});

vi.mock("@/app/route-registry", () => ({
  getNavGroups: () => [],
  routeKey: (path: string) => path,
}));

vi.mock("react-hot-toast", () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
}));

const mockGet = api.get as unknown as ReturnType<typeof vi.fn>;
const mockSettingsGet = businessSettingsService.get as unknown as ReturnType<typeof vi.fn>;
const mockSettingsUpdate = businessSettingsService.updateFinancial as unknown as ReturnType<typeof vi.fn>;

const csvLabels: DailySummaryCsvLabels = {
  headers: ["Item", "Details", "Value"],
  date: "Date",
  revenue: "Revenue",
  invoices: "Invoices",
  expenses: "Expenses",
  shifts: "Shifts",
  netProfit: "Net profit",
  shiftSingular: "Shift",
  shiftPlural: "Expense",
  expenseFallback: "Expense",
  shiftNameFallback: (id) => `Shift ${id}`,
  shiftSalesLine: (total, count) => `${total} / ${count} invoices`,
  active: "Active",
  completed: "Completed",
};

const summaryPayload = {
  range: { from: "2026-11-01", ["to"]: "2026-11-30" },
  previous: null,
  totals: {
    revenue: 0,
    expenses: 0,
    net: 0,
    margin: 0,
    invoice_count: 0,
    expense_count: 0,
    avg_ticket: 0,
    expense_ratio: 0,
  },
  growth: { revenue: null, expenses: null, net: null, margin_delta: null },
  previous_totals: null,
  series: [],
  previous_series: null,
  payments: [],
  categories: [],
  best_day: null,
};

beforeEach(async () => {
  vi.clearAllMocks();
  await i18n.changeLanguage("ar");
  mockGet.mockImplementation(async (url: string) => ({
    data: url === "/reports/financial-summary" ? summaryPayload : [],
  }));
  mockSettingsGet.mockResolvedValue({ monthly_revenue_target: "123456.7800" });
  mockSettingsUpdate.mockResolvedValue({ monthly_revenue_target: "987654.3200" });
});

describe("daily summary CSV precision", () => {
  it("keeps raw decimal strings and escapes content without display formatting", () => {
    const data: DailySummaryData = {
      date: "2026-11-20",
      summary: {
        total_sales: "1000.2500",
        total_expenses: "200.1250",
        invoice_count: 1,
        shift_count: 1,
      },
      shifts: [
        {
          id: 7,
          status: "closed",
          opened_at: "2026-11-20T09:00:00Z",
          total_sales: "1000.2500",
          invoice_count: 1,
          user: { full_name: 'أحمد "المحاسب"' },
        },
      ],
      expenses: [
        {
          id: 9,
          description: 'مصروف "خاص"',
          category: "supplies",
          amount: "200.1250",
        },
      ],
    };

    const lines = buildDailySummaryCsv(data, csvLabels).split("\n");
    expect(lines).toContain('"Revenue","","1000.2500"');
    expect(lines).toContain('"Expenses","","200.1250"');
    expect(lines).toContain('"Net profit","","800.125"');
    expect(lines).toContain('"أحمد ""المحاسب""","Completed","1000.2500 / 1 invoices"');
    expect(lines).toContain('"مصروف ""خاص""","supplies","200.1250"');
    expect(lines.join("\n")).not.toContain("ج.م");
    expect(lines.join("\n")).not.toContain("1,000");
  });

  it("keeps numeric precision and leaves null or undefined money blank", () => {
    const data = {
      date: "2026-11-20",
      summary: {
        total_sales: 1234.5678,
        total_expenses: null,
        invoice_count: 0,
        shift_count: 1,
      },
      shifts: [
        {
          id: 7,
          status: "open",
          opened_at: "2026-11-20T09:00:00Z",
          total_sales: null,
          invoice_count: 0,
        },
      ],
      expenses: [
        { id: 9, description: "Expense", category: "supplies", amount: undefined },
      ],
    } as unknown as DailySummaryData;

    const lines = buildDailySummaryCsv(data, csvLabels).split("\n");
    expect(lines).toContain('"Revenue","","1234.5678"');
    expect(lines).toContain('"Expenses","",""');
    expect(lines).toContain('"Shift 7","Active"," / 0 invoices"');
    expect(lines).toContain('"Expense","supplies",""');
  });

  it("neutralizes formula-leading text but preserves negative numeric values", () => {
    const data = {
      date: "2026-11-20",
      summary: {
        total_sales: "100.00",
        total_expenses: "-12.34",
        invoice_count: 0,
        shift_count: 1,
      },
      shifts: [
        {
          id: 7,
          status: "closed",
          opened_at: "2026-11-20T09:00:00Z",
          total_sales: "100.00",
          invoice_count: 0,
          user: { full_name: "+SUM(A1:A2)" },
        },
      ],
      expenses: [
        { id: 9, description: "=1+1", category: "supplies", amount: "-12.34" },
      ],
    } as unknown as DailySummaryData;

    const csv = buildDailySummaryCsv(data, csvLabels);
    expect(csv).toContain("\"'+SUM(A1:A2)\"");
    expect(csv).toContain("\"'=1+1\"");
    expect(csv).toContain("\"-12.34\"");
    expect(csv).not.toContain("\"'-12.34\"");
  });
});

describe("monthly target precision", () => {
  // Phase 1: the hook owns URL state (useSearchParams), so it renders
  // inside a router exactly like the page does.
  const withRouter = ({ children }: { children: ReactNode }) => (
    <MemoryRouter>{children}</MemoryRouter>
  );

  it("retains the exact loaded string and restores it on cancel", async () => {
    const { result } = renderHook(() => useFinancialReports(), { wrapper: withRouter });
    await waitFor(() => expect(result.current.targetDraft).toBe("123456.7800"));
    expect(result.current.monthlyTarget).toBe(123456.78);

    act(() => result.current.setEditingTarget(true));
    act(() => result.current.setTargetDraft("999999.99"));
    act(() => result.current.handleCancelTarget());

    expect(result.current.targetDraft).toBe("123456.7800");
    expect(result.current.editingTarget).toBe(false);
  });

  it("stays unset (null) instead of inventing a 500k default when settings carry no target", async () => {
    mockSettingsGet.mockResolvedValue({});
    const { result } = renderHook(() => useFinancialReports(), { wrapper: withRouter });
    await waitFor(() => expect(result.current.hasLoaded).toBe(true));
    expect(result.current.monthlyTarget).toBeNull();
    expect(result.current.targetDraft).toBe("");
    expect(result.current.targetProgress).toBe(0);
  });

  it("persists a decimal edit unchanged and retains the returned source string", async () => {
    const { result } = renderHook(() => useFinancialReports(), { wrapper: withRouter });
    await waitFor(() => expect(result.current.targetDraft).toBe("123456.7800"));

    act(() => result.current.setEditingTarget(true));
    act(() => result.current.setTargetDraft("987654.32"));
    await act(async () => {
      await result.current.handleSaveTarget();
    });

    expect(mockSettingsUpdate).toHaveBeenCalledWith({ monthlyRevenueTarget: 987654.32 });
    expect(result.current.monthlyTarget).toBe(987654.32);
    expect(result.current.targetDraft).toBe("987654.3200");
    expect(result.current.editingTarget).toBe(false);
  });
});

describe("authenticated expense receipt previews", () => {
  it("fetches stored receipts through the authenticated endpoint and revokes blob URLs", async () => {
    const blob = new Blob(["%PDF-1.4"], { type: "application/pdf" });
    const createObjectURL = vi.fn(() => "blob:receipt");
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createObjectURL });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revokeObjectURL });
    mockGet.mockResolvedValue({ data: blob });

    const { result, unmount } = renderHook(() =>
      useExpenseReceipt("/uploads/expenses/receipt.pdf"),
    );

    await waitFor(() => expect(result.current.href).toBe("blob:receipt"));
    expect(mockGet).toHaveBeenCalledWith("/expenses/receipts/receipt.pdf", {
      responseType: "blob",
    });
    expect(result.current).toMatchObject({ loading: false, error: false });

    unmount();
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:receipt");
  });

  it("allows web image URLs but rejects executable and embedded-data URLs", () => {
    mockGet.mockResolvedValue({ data: new Blob() });

    const safe = renderHook(() => useExpenseReceipt("https://cdn.example.com/receipt.png"));
    expect(safe.result.current).toMatchObject({
      href: "https://cdn.example.com/receipt.png",
      loading: false,
      error: false,
    });

    for (const source of ["javascript:alert(1)", "data:text/html,<script>alert(1)</script>"]) {
      const unsafe = renderHook(() => useExpenseReceipt(source));
      expect(unsafe.result.current).toMatchObject({ href: null, loading: false, error: true });
    }
    expect(mockGet).not.toHaveBeenCalled();
  });
});

describe("sidebar collapse control", () => {
  it("has a localized accessible name and keeps its existing handler", async () => {
    const onToggleCollapsed = vi.fn();
    render(
      <MemoryRouter>
        <Sidebar collapsed={false} onToggleCollapsed={onToggleCollapsed} />
      </MemoryRouter>,
    );

    const control = screen.getByRole("button", { name: "طي القائمة الجانبية" });
    fireEvent.click(control);
    expect(onToggleCollapsed).toHaveBeenCalledTimes(1);

    await act(async () => {
      await i18n.changeLanguage("en");
    });
    expect(control).toHaveAccessibleName("Collapse sidebar");
    fireEvent.click(control);
    expect(onToggleCollapsed).toHaveBeenCalledTimes(2);
  });
});

describe("drilldown pagination", () => {
  const withRouter = ({ children }: { children: ReactNode }) => (
    <MemoryRouter>{children}</MemoryRouter>
  );

  it("appends the next server page on load-more and reports true totals", async () => {
    const expense = (id: number) => ({
      id,
      title: `مصروف ${id}`,
      category: "rent",
      amount: id * 10,
      expense_date: "2026-12-0" + id,
    });
    mockGet.mockImplementation(async (url: string, config?: { params?: { skip?: number } }) => {
      if (url === "/reports/financial-drilldown") {
        const skip = config?.params?.skip ?? 0;
        return {
          data: {
            kind: "category",
            expenses: {
              items: skip === 0 ? [expense(1), expense(2)] : [expense(3)],
              total: 3,
            },
          },
        };
      }
      return { data: [] };
    });

    const { result } = renderHook(
      () =>
        useFinancialDrilldown({
          fromDate: "2026-12-01",
          toDate: "2026-12-31",
          dailyTrends: [],
          categories: [{ name: "إيجار", rawName: "rent", value: 60, count: 3 }],
          payments: [],
        }),
      { wrapper: withRouter },
    );

    act(() => {
      result.current.setSelectedExpenseCategory({ name: "إيجار", rawName: "rent", value: 60, count: 3 });
    });

    await waitFor(() => expect(result.current.categoryMovements).toHaveLength(2));
    expect(result.current.categoryTotal).toBe(3);
    expect(result.current.hasMoreDrill).toBe(true);

    await act(async () => {
      await result.current.loadMoreDrill();
    });

    expect(result.current.categoryMovements.map((e) => e.id)).toEqual([1, 2, 3]);
    expect(result.current.hasMoreDrill).toBe(false);
  });
});
