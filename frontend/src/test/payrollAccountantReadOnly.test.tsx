import { describe, expect, it, vi } from "vitest";
import "@/i18n";
import { render, screen } from "@testing-library/react";

vi.mock("@/features/operational-reports", () => ({
  SavedViewsMenu: () => null,
}));

vi.mock("@/features/payroll/components/PayrollDensityControl", () => ({
  PayrollDensityControl: () => null,
}));

import { PayrollAdvancesPanel, PayrollHeaderActions } from "@/features/payroll";

const headerProps = {
  period: { month: 11, year: 2026 },
  setPeriod: vi.fn(),
  employeeIdFilter: null,
  searchTerm: "",
  setSearchTerm: vi.fn(),
  statusFilter: "all",
  setStatusFilter: vi.fn(),
  viewMode: "table" as const,
  setViewMode: vi.fn(),
  handlePrint: vi.fn(),
  navigate: vi.fn(),
  onShowDischarge: vi.fn(),
  onNewAdvance: vi.fn(),
  onRecalculate: vi.fn(),
  loading: false,
  refreshing: false,
};

const advancesProps = {
  advances: [],
  loading: false,
  pendingAdvancesTotal: 0,
  agingSummary: "",
  onRequestDelete: vi.fn(),
  onNewAdvance: vi.fn(),
};

describe("Payroll accountant read-only controls", () => {
  it("hides recalculate and new-advance actions for read-only viewers but keeps navigation/print", () => {
    render(<PayrollHeaderActions {...headerProps} canEditPayroll={false} />);
    expect(screen.queryByRole("button", { name: /تحديث الحسابات|Recalculate/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /^سلفة$|سلفة جديدة|Advance/i })).toBeNull();
    expect(screen.getByRole("button", { name: /طباعة|Print/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /الأرشيف|Archive/i })).toBeTruthy();
  });

  it("keeps recalculate and new-advance actions for editors", () => {
    render(<PayrollHeaderActions {...headerProps} canEditPayroll />);
    expect(screen.getByRole("button", { name: /تحديث الحسابات|Recalculate/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^سلفة$|Advance/i })).toBeTruthy();
  });

  it("hides new-advance and delete-advance controls for read-only viewers", () => {
    render(
      <PayrollAdvancesPanel
        {...advancesProps}
        advances={[{ id: 7, employee_name: "أحمد", amount: 100, status: "pending_audit" }]}
        canEditPayroll={false}
      />,
    );
    expect(screen.queryByRole("button", { name: /سلفة جديدة|New advance/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /حذف السلفة|deleteAdvanceAction/i })).toBeNull();
    expect(screen.getByText("أحمد")).toBeTruthy();
  });
});
