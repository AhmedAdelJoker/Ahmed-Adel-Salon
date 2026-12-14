import type { ReactNode } from "react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import "@/i18n";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({ user: { role: "owner" } }),
}));

vi.mock("@/services/payrollService", () => ({
  default: {
    periodLock: vi.fn(),
    lockPeriod: vi.fn(),
    unlockPeriod: vi.fn(),
    anomalies: vi.fn(),
    createReportSchedule: vi.fn(),
  },
}));

vi.mock("@/services/exportService", () => ({
  default: {
    downloadExcel: vi.fn(),
    downloadCsv: vi.fn(),
    downloadPdf: vi.fn(),
  },
}));

import payrollService from "@/services/payrollService";
import exportService from "@/services/exportService";
import { PayrollAnomalies } from "@/features/payroll/components/PayrollAnomalies";
import { PayrollExportBuilder } from "@/features/payroll/components/PayrollExportBuilder";
import { PayrollPeriodLockControl } from "@/features/payroll/components/PayrollPeriodLockControl";

const period = { month: 11, year: 2026 };

function withQueryClient(children: ReactNode) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
});

describe("PayrollPeriodLockControl", () => {
  it("offers locking for an open period and confirms before calling the API", async () => {
    vi.mocked(payrollService.periodLock).mockResolvedValue({ locked: false } as never);
    vi.mocked(payrollService.lockPeriod).mockResolvedValue({ locked: true } as never);
    render(withQueryClient(<PayrollPeriodLockControl period={period} />));

    const lockButton = await screen.findByRole("button", { name: /قفل الفترة/ }, {}, { timeout: 15000 });
    await waitFor(() => expect(lockButton).not.toBeDisabled());
    fireEvent.click(lockButton);
    expect(await screen.findByText("قفل فترة الرواتب؟", {}, { timeout: 15000 })).toBeTruthy();

    const confirmButtons = screen.getAllByRole("button", { name: "قفل الفترة" });
    fireEvent.click(confirmButtons[confirmButtons.length - 1]);
    await waitFor(() => expect(payrollService.lockPeriod).toHaveBeenCalledWith(2026, 11));
  });

  it("shows the locked badge and an unlock action for owners", async () => {
    vi.mocked(payrollService.periodLock).mockResolvedValue({ locked: true } as never);
    render(withQueryClient(<PayrollPeriodLockControl period={period} />));

    expect(await screen.findByText("الفترة مقفلة")).toBeTruthy();
    expect(screen.getByRole("button", { name: /فتح الفترة/ })).toBeTruthy();
  });
});

describe("PayrollExportBuilder", () => {
  it("downloads with the chosen columns and creates a payroll_archive schedule", async () => {
    vi.mocked(payrollService.createReportSchedule).mockResolvedValue({} as never);
    render(
      withQueryClient(
        <PayrollExportBuilder
          open
          onOpenChange={vi.fn()}
          baseParams={{ start_year: 2026, sort: "-period" }}
          selectedIds={["1", "2"]}
        />,
      ),
    );

    // Default columns include employee + net; role starts unselected.
    const roleChip = screen.getByRole("button", { name: "الوظيفة" });
    expect(roleChip.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(roleChip);
    expect(roleChip.getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: /تنزيل/ }));
    expect(exportService.downloadExcel).toHaveBeenCalledWith(
      "/exports/payroll/archive/excel",
      "payroll_archive",
      expect.objectContaining({ columns: expect.stringContaining("employee"), sort: "-period" }),
    );

    fireEvent.click(screen.getByRole("button", { name: /إنشاء الجدولة/ }));
    await waitFor(() =>
      expect(payrollService.createReportSchedule).toHaveBeenCalledWith(
        expect.objectContaining({
          report_type: "payroll_archive",
          frequency: "monthly",
          channel: "notification",
        }),
      ),
    );
  });
});

describe("PayrollAnomalies", () => {
  it("shows the calm state when the bulletin is empty", async () => {
    vi.mocked(payrollService.anomalies).mockResolvedValue([] as never);
    render(withQueryClient(<PayrollAnomalies period={period} />));
    expect(await screen.findByText(/لا توجد تنبيهات/)).toBeTruthy();
  });

  it("renders a spike finding with the employee name and percentage", async () => {
    vi.mocked(payrollService.anomalies).mockResolvedValue([
      {
        employee_id: 5,
        employee_name: "Spike Emp",
        kind: "net_spike",
        severity: "warning",
        current_net: 1600,
        baseline_net: 1000,
        change_pct: 60,
      },
    ] as never);
    render(withQueryClient(<PayrollAnomalies period={period} />));
    expect(await screen.findByText(/Spike Emp/)).toBeTruthy();
    expect(screen.getByText(/60/)).toBeTruthy();
  });
});
