/**
 * Integration coverage for the `/owner` cockpit page (OWNER-16), plus the
 * Medium audit items that live on the same surface:
 *
 *   - OWNER-10: labels follow a language switch without waiting for new data.
 *   - OWNER-11: fixed-window figures are labelled with their real window.
 *   - OWNER-12: the revenue chart repeats its data as an accessible table.
 *   - OWNER-14: an uncounted drawer is not printed as 0 cash.
 *   - OWNER-15: export is refused while figures are in flight, and the file
 *               says which period and moment it contains.
 *
 * The data hooks are mocked at their module boundary so the page's own
 * composition (bands, guards, labels, drill-down URL) is what is under test.
 */

import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { Target } from "lucide-react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import i18n from "@/i18n";
import { DEFAULT_STATS } from "@/features/reports-dashboard/constants";
import { formatCurrency } from "@/lib/core/utils";

const harness = vi.hoisted(() => ({
  navigate: vi.fn(),
  reports: {} as Record<string, any>,
  ops: {} as Record<string, any>,
  attention: {} as Record<string, any>,
}));

vi.mock("react-router-dom", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-router-dom")>();
  return { ...actual, useNavigate: () => harness.navigate };
});

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({ user: { full_name: "أحمد", role: "OWNER" } }),
}));

// Saved views bring their own API surface; the cockpit page is the subject.
vi.mock("@/features/operational-reports", () => ({
  SavedViewsMenu: () => null,
}));

vi.mock("@/features/reports-dashboard/hooks/useNeedsAttention", () => ({
  useNeedsAttention: () => harness.attention,
}));

vi.mock("@/features/reports-dashboard/hooks/useReportsDashboard", () => ({
  useReportsDashboard: () => harness.reports,
}));

vi.mock("@/features/reports-dashboard/hooks/useOperatingSummary", () => ({
  useOperatingSummary: () => harness.ops,
}));

vi.mock("@/components/shared/DashboardKit", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/components/shared/DashboardKit")>();
  return { ...actual, downloadDashboardCsv: vi.fn() };
});

import { downloadDashboardCsv } from "@/components/shared/DashboardKit";
import ReportsDashboard from "@/pages/owner/ReportsDashboard";
import {
  DayStatusBar,
  InsightCard,
  RankingTable,
  RevenueChart,
  RevenueSparkline,
} from "@/features/reports-dashboard";

const reportsState = (overrides: Record<string, any> = {}) => ({
  stats: {
    ...DEFAULT_STATS,
    todayRevenue: 1250,
    netProfit: 800,
    todayAppointments: 12,
    occupancy: 62,
    todayExpenses: 300,
    avgInvoice: 104,
    monthGoal: 40,
    newCustomersThisWeek: 5,
  },
  weeklyData: [
    { name: "السبت", revenue: 500, appointments: 3 },
    { name: "الأحد", revenue: 750, appointments: 4 },
  ],
  serviceDistribution: [{ name: "قص", value: 100 }],
  loading: false,
  isStale: false,
  refreshing: false,
  period: "week",
  chartType: "area",
  loadError: null,
  employeeId: null,
  employeeName: null,
  displayName: "أحمد",
  scopeLabel: "نظرة عامة على المنشأة بالكامل",
  chartRows: [
    { name: "السبت", revenue: 500, appointments: 3 },
    { name: "الأحد", revenue: 750, appointments: 4 },
  ],
  loadData: vi.fn(),
  handlePeriodChange: vi.fn(),
  setPeriod: vi.fn(),
  setChartType: vi.fn(),
  ...overrides,
});

const opsState = (overrides: Record<string, any> = {}) => ({
  summary: {
    daily: [
      { date: "2026-12-10", revenue: 100, appointments: 1, is_today: false },
      { date: "2026-12-17", revenue: 300, appointments: 2, is_today: true },
    ],
    previous_window_average: 150,
    top_barbers: [{ id: 3, name: "سالم", invoices: 2, revenue: 900 }],
    top_services: [{ name: "قص شعر", count: 2, revenue: 400 }],
    day_status: {
      now: "2026-12-17T12:00:00",
      is_open: false,
      open_shift: null,
      last_closed_at: "2026-12-17T10:00:00",
      last_closing_cash: 500,
    },
    cancellations: { count: 1, total: 4, rate: 25 },
    generated_at: "2026-12-17 10:00:00",
  },
  loading: false,
  failures: { daily: false, barbers: false, services: false, status: false },
  error: null,
  reload: vi.fn(),
  ...overrides,
});

beforeEach(async () => {
  await i18n.changeLanguage("ar");
  harness.navigate.mockReset();
  harness.reports = reportsState();
  harness.ops = opsState();
  harness.attention = {
    alerts: [],
    counts: { total: 0, high: 0, medium: 0, low: 0 },
    loading: false,
    error: null,
    forbidden: false,
    reload: vi.fn(),
  };
  vi.mocked(downloadDashboardCsv).mockClear();
});

describe("owner cockpit page", () => {
  it("renders both data bands with their honest figures", () => {
    render(<ReportsDashboard />);

    expect(screen.getByText("إيرادات الفترة")).toBeInTheDocument();
    expect(screen.getByText("سالم")).toBeInTheDocument();
    expect(screen.getByText("مغلق")).toBeInTheDocument();
    // No fabricated figure where the server sent none.
    expect(screen.queryByText("تعذّر الحساب")).toBeNull();
  });

  it("shows a page skeleton instead of controls on the first load", () => {
    harness.reports = reportsState({
      loading: true,
      weeklyData: [],
      serviceDistribution: [],
      chartRows: [],
    });

    render(<ReportsDashboard />);

    expect(document.querySelector('[aria-busy="true"]')).toBeTruthy();
    expect(screen.queryByRole("button", { name: /تصدير/ })).toBeNull();
  });

  it("keeps previous-period figures marked stale and refuses to export them", () => {
    harness.reports = reportsState({ isStale: true });

    render(<ReportsDashboard />);

    expect(screen.getByText(/جارٍ تحديث بيانات الفترة/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /تصدير/ })).toBeDisabled();
  });

  it("refuses to export during a same-period refetch too", () => {
    harness.reports = reportsState({ refreshing: true });

    render(<ReportsDashboard />);

    expect(screen.getByRole("button", { name: /تصدير/ })).toBeDisabled();
  });

  it("stamps the exported CSV with the period and the moment", () => {
    render(<ReportsDashboard />);

    fireEvent.click(screen.getByRole("button", { name: /تصدير/ }));

    expect(downloadDashboardCsv).toHaveBeenCalledTimes(1);
    const [filename, rows] = vi.mocked(downloadDashboardCsv).mock.calls[0];
    expect(filename).toBe("owner-dashboard-week.csv");
    expect(rows[0]).toEqual(["الفترة المصدَّرة", "هذا الأسبوع"]);
    expect(rows[1][0]).toBe("آخر تحديث");
    expect(String(rows[1][1]).length).toBeGreaterThan(0);
  });

  it("drills into an employee with employee_id and period, never scope as period", () => {
    render(<ReportsDashboard />);

    fireEvent.click(screen.getByRole("button", { name: "سالم" }));

    expect(harness.navigate).toHaveBeenCalledWith(
      `/owner?scope=employee&employeeId=3&employeeName=${encodeURIComponent("سالم")}&period=week`,
    );
  });

  it("relabels the KPIs immediately when the language changes", async () => {
    render(<ReportsDashboard />);
    expect(screen.getByText("إيرادات الفترة")).toBeInTheDocument();

    await act(async () => {
      await i18n.changeLanguage("en");
    });

    // The labels used to stay in the previous language until `stats` changed,
    // because the array was memoized on `[stats]` while `t` resolves the
    // language at call time.
    expect(screen.getByText("Period revenue")).toBeInTheDocument();
    expect(screen.queryByText("إيرادات الفترة")).toBeNull();
    expect(screen.getByText("New customers (last 7 days)")).toBeInTheDocument();

    await act(async () => {
      await i18n.changeLanguage("ar");
    });
  });

  it("names the real window of fixed-window figures", () => {
    render(<ReportsDashboard />);

    // Last 7 days from the server, not the selected period.
    expect(screen.getByText("عملاء جدد (آخر 7 أيام)")).toBeInTheDocument();
    // The best day comes from the 14-day operating series.
    expect(screen.getByText("أفضل يوم (آخر 14 يومًا)")).toBeInTheDocument();
  });

  it("merges both load failures into one strip with a retry for each", () => {
    harness.reports = reportsState({ loadError: "فشل تحميل الإحصاءات" });
    harness.ops = opsState({ error: "فشل ملخّص التشغيل" });

    render(<ReportsDashboard />);

    expect(screen.getByText("فشل تحميل الإحصاءات")).toBeInTheDocument();
    expect(screen.getByText("فشل ملخّص التشغيل")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "إعادة المحاولة" }));

    expect(harness.reports.loadData).toHaveBeenCalledTimes(1);
    expect(harness.ops.reload).toHaveBeenCalledTimes(1);
  });

  it("shows the empty-home card only when the salon really has no activity", () => {
    harness.reports = reportsState({
      stats: { ...DEFAULT_STATS },
      weeklyData: [],
      serviceDistribution: [],
      chartRows: [],
    });
    harness.ops = opsState({
      summary: {
        daily: [],
        previous_window_average: null,
        top_barbers: [],
        top_services: [],
        day_status: null,
        cancellations: null,
        generated_at: "2026-12-17 10:00:00",
      },
    });

    const first = render(<ReportsDashboard />);
    expect(screen.getByText("صالونك جاهز للبدء")).toBeInTheDocument();
    first.unmount();

    // A failed operating summary is not an empty salon: the error strip is the
    // honest state, and the card must not claim "nothing recorded yet".
    harness.ops = opsState({
      summary: null,
      error: "فشل ملخّص التشغيل",
      failures: { daily: true, barbers: true, services: true, status: true },
    });
    render(<ReportsDashboard />);

    expect(screen.queryByText("صالونك جاهز للبدء")).toBeNull();
    expect(screen.getAllByText(/تعذّر تحميل/).length).toBeGreaterThan(0);
  });
});

describe("revenue chart accessibility (OWNER-12)", () => {  const rows = [
    { name: "السبت", revenue: 500, appointments: 3 },
    { name: "الأحد", revenue: 750, appointments: 4 },
  ];

  it("repeats the drawn series as a table with the same numbers", () => {
    render(
      <RevenueChart chartRows={rows} chartType="area" onChartTypeChange={vi.fn()} />,
    );

    const table = screen.getByRole("table");
    expect(within(table).getAllByRole("row")).toHaveLength(3);
    expect(within(table).getByText(formatCurrency(500))).toBeInTheDocument();
    expect(within(table).getByText("4")).toBeInTheDocument();
    expect(within(table).getByRole("columnheader", { name: "الإيرادات" })).toBeInTheDocument();
  });

  it("keeps the table when the chart switches type", () => {
    const { rerender } = render(
      <RevenueChart chartRows={rows} chartType="area" onChartTypeChange={vi.fn()} />,
    );
    rerender(
      <RevenueChart chartRows={rows} chartType="bar" onChartTypeChange={vi.fn()} />,
    );

    expect(screen.getByRole("table")).toBeInTheDocument();
  });

  it("names the chart-type selector for assistive tech", () => {
    render(
      <RevenueChart chartRows={rows} chartType="area" onChartTypeChange={vi.fn()} />,
    );

    expect(screen.getByRole("combobox", { name: "اختيار نوع الرسم" })).toBeInTheDocument();
  });
});

describe("day status cash display (OWNER-14)", () => {
  const closed = (cash: number | null) => ({
    now: "2026-12-17T12:00:00",
    is_open: false,
    open_shift: null,
    last_closed_at: "2026-12-17T10:00:00",
    last_closing_cash: cash,
  });

  it("hides the cash chip when the drawer was never counted", () => {
    const uncounted = render(<DayStatusBar status={closed(null)} />);

    // null is unknown -- the old backend coerced it to 0 and printed "0".
    expect(within(uncounted.container).queryByText(formatCurrency(0))).toBeNull();
  });

  it("prints a real counted amount", () => {
    const counted = render(<DayStatusBar status={closed(250.5)} />);

    expect(within(counted.container).getByText(formatCurrency(250.5))).toBeInTheDocument();
  });
});

describe("weekly day labels (OWNER-06)", () => {
  it("localizes the chart table from the ISO date, not the server's Arabic name", async () => {
    // 2026-12-12 is a Saturday.
    const rows = [
      { name: "السبت", date: "2026-12-12", revenue: 500, appointments: 3 },
    ];
    render(<RevenueChart chartRows={rows} chartType="area" onChartTypeChange={vi.fn()} />);

    const table = screen.getByRole("table");
    expect(within(table).getByRole("rowheader", { name: "السبت" })).toBeInTheDocument();

    await act(async () => {
      await i18n.changeLanguage("en");
    });

    // The backend now sends `date`; the Arabic `name` must not leak into an
    // English UI.
    expect(within(table).getByRole("rowheader", { name: "Sat" })).toBeInTheDocument();
    expect(within(table).queryByRole("rowheader", { name: "السبت" })).toBeNull();

    await act(async () => {
      await i18n.changeLanguage("ar");
    });
  });

  it("keeps the legacy name when an older payload has no date", () => {
    render(
      <RevenueChart
        chartRows={[{ name: "قديم", revenue: 10, appointments: 1 }]}
        chartType="area"
        onChartTypeChange={vi.fn()}
      />,
    );

    expect(
      within(screen.getByRole("table")).getByRole("rowheader", { name: "قديم" }),
    ).toBeInTheDocument();
  });
});

describe("unknown new-customers count (OWNER-07)", () => {
  it("renders an em dash and says it could not calculate instead of 0", () => {
    harness.reports = reportsState({
      stats: { ...reportsState().stats, newCustomersThisWeek: null },
    });

    render(<ReportsDashboard />);

    const label = screen.getByText("عملاء جدد (آخر 7 أيام)");
    const row = label.closest("div") as HTMLElement;
    expect(within(row).getByText("—")).toBeInTheDocument();
    // The insight card must not claim "0 new customers" either.
    expect(screen.getByText("تعذّر الحساب")).toBeInTheDocument();
  });
});

describe("collection visibility (OWNER-13)", () => {
  it("shows the outstanding balance and the collected share next to net profit", () => {
    harness.reports = reportsState({
      stats: {
        ...reportsState().stats,
        unconfirmedRevenue: 250,
        collectionEfficiency: 80,
      },
    });

    render(<ReportsDashboard />);

    const pendingRow = screen.getByText("إيرادات معلقة").closest("div") as HTMLElement;
    expect(within(pendingRow).getByText(formatCurrency(250))).toBeInTheDocument();
    const efficiencyRow = screen.getByText("كفاءة التحصيل").closest("div") as HTMLElement;
    expect(within(efficiencyRow).getByText("80%")).toBeInTheDocument();
  });

  it("does not read an unknown collection rate as 0%", () => {
    harness.reports = reportsState({
      stats: {
        ...reportsState().stats,
        unconfirmedRevenue: 0,
        collectionEfficiency: null,
      },
    });

    render(<ReportsDashboard />);

    const row = screen.getByText("كفاءة التحصيل").closest("div") as HTMLElement;
    expect(within(row).getByText("—")).toBeInTheDocument();
    expect(within(row).queryByText("0%")).toBeNull();
  });
});

describe("low audit findings on the cockpit surface", () => {
  it("keeps the export button named at every width (OWNER-21)", () => {
    render(<ReportsDashboard />);

    // The visible label collapses below `sm`, so the name comes from
    // aria-label rather than from the hidden span.
    expect(
      screen.getByRole("button", { name: "تصدير لقطة" }),
    ).toBeInTheDocument();
  });

  it("keys ranking rows by id, so two employees with the same name do not collide (OWNER-18)", () => {
    const errorSpy = vi.spyOn(console, "error");
    render(
      <RankingTable
        title="الأعلى"
        rows={[
          { id: 1, name: "سالم", revenue: 100, count: 1, countLabel: "فاتورة" },
          { id: 2, name: "سالم", revenue: 50, count: 1, countLabel: "فاتورة" },
        ]}
      />,
    );

    const duplicateKeyWarning = errorSpy.mock.calls.find((args) =>
      String(args[0]).includes("same key"),
    );
    expect(duplicateKeyWarning).toBeUndefined();
    errorSpy.mockRestore();
  });

  it("localizes the sparkline endpoints instead of printing raw MM-DD (OWNER-26)", async () => {
    render(
      <RevenueSparkline
        data={[
          { date: "2026-12-10", revenue: 100, is_today: false },
          { date: "2026-12-17", revenue: 300, is_today: true },
        ]}
        baseline={null}
      />,
    );

    await act(async () => {
      await i18n.changeLanguage("en");
    });

    expect(screen.getByText("12/10")).toBeInTheDocument();
    expect(screen.queryByText("12-10")).toBeNull();

    await act(async () => {
      await i18n.changeLanguage("ar");
    });
  });

  it("keeps the insight heading one level below its section (OWNER-23)", () => {
    render(
      <InsightCard
        icon={Target}
        iconColor="warning"
        title="معدل الإلغاء"
        description="وصف"
        actionLabel="مراجعة"
        onAction={vi.fn()}
      />,
    );

    expect(
      screen.getByRole("heading", { level: 4, name: "معدل الإلغاء" }),
    ).toBeInTheDocument();
  });
});
