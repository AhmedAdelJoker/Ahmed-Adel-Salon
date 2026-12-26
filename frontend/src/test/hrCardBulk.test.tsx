import { describe, it, expect, vi } from "vitest";
import "@/i18n";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { EmployeeCardGrid } from "@/features/hr";
import type { EmployeeRecord } from "@/types/employee";

vi.mock("@/context/UIContext", () => ({
  useUI: () => ({ openEmployeeQuickView: vi.fn() }),
}));

const employee = {
  id: 1,
  fullName: "Bulk Person",
  jobTitle: "barber",
  status: "active",
  phonePrimary: "01012345678",
  hireDate: "2026-01-01",
  employmentType: "full_time",
  baseSalary: 5000,
  commissionRate: 2,
  showInPos: true,
  showInBooking: true,
  profileImageUrl: "",
} as unknown as EmployeeRecord;

describe("card grid bulk selection", () => {
  it("shows the bulk bar after selecting a card and exports the selection", () => {
    const onBulkExport = vi.fn();
    render(
      <MemoryRouter>
        <EmployeeCardGrid
          employees={[employee]}
          onEdit={vi.fn()}
          onDelete={vi.fn()}
          onArchive={vi.fn()}
          onCreate={vi.fn()}
          onBulkExport={onBulkExport}
          onBulkArchive={vi.fn()}
          selectionResetKey="test"
        />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByLabelText("تحديد Bulk Person"));
    expect(screen.getByText(/1 محدد/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /تصدير المحدد/ }));
    expect(onBulkExport).toHaveBeenCalledWith([
      expect.objectContaining({ id: 1 }),
    ]);
  });
});
