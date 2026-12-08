import { beforeEach, describe, expect, it, vi } from "vitest";
import "@/i18n";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import i18n from "@/i18n";
import api from "@/services/api";
import { exportService } from "@/services/exportService";
import CustomerArchive from "@/pages/owner/CustomerArchive";

const toastSuccess = vi.hoisted(() => vi.fn());
const toastError = vi.hoisted(() => vi.fn());

vi.mock("react-hot-toast", () => ({
  toast: { success: toastSuccess, error: toastError },
}));

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({ user: { role: "owner", username: "owner1" } }),
}));

vi.mock("@/features/operational-reports", () => ({
  SavedViewsMenu: () => null,
}));

vi.mock("@/features/customers", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/customers")>();
  return {
    ...actual,
    CustomerScopeTabs: () => null,
    CustomerDetailsDialog: () => null,
    CustomerPagination: ({ totalCount }: { totalCount: number }) => (
      <div data-testid="pagination">{totalCount}</div>
    ),
  };
});

vi.mock("@/components/shared/ConfirmDialog", () => ({
  ConfirmDialog: ({
    open,
    title,
    onConfirm,
  }: {
    open: boolean;
    title: string;
    onConfirm: () => void | Promise<void>;
  }) =>
    open ? (
      <div>
        <span>{title}</span>
        <button type="button" onClick={() => void onConfirm()}>
          CONFIRM_MOCK
        </button>
      </div>
    ) : null,
}));

const archivedCustomer = {
  customer_id: 7,
  first_name: "أحمد",
  last_name: "عادل",
  phone: "01012345678",
  email: "ahmed@example.com",
  current_tier: "Bronze",
  loyalty_points: 12.5,
  deleted_at: "2026-12-01T10:30:00",
  archive_reason: "طلب العميل",
  deleted_by: { id: 1, username: "owner1", full_name: "المدير" },
  visits_count: 3,
  lifetime_spend: 400,
  created_at: "2026-01-01T10:00:00",
};

function mockArchive(customers = [archivedCustomer], totalCount = 1) {
  api.get = vi.fn().mockResolvedValue({
    data: customers,
    headers: { "x-total-count": String(totalCount) },
  });
}

function renderArchive() {
  return render(
    <MemoryRouter initialEntries={["/owner/customers/archive"]}>
      <CustomerArchive />
    </MemoryRouter>,
  );
}

describe("CustomerArchive", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    await i18n.changeLanguage("ar");
    mockArchive();
    api.post = vi.fn().mockResolvedValue({ data: {} });
    api.delete = vi.fn().mockResolvedValue({ data: {} });
  });

  it("loads archived customers with real totals, reason, actor and canonical tier", async () => {
    renderArchive();

    expect(await screen.findByText("أحمد عادل")).toBeTruthy();
    expect(screen.getAllByText("طلب العميل").length).toBeGreaterThan(0);
    expect(screen.getByText(/المدير/)).toBeTruthy();
    expect(screen.getByText(/برونزي/)).toBeTruthy();
    expect(screen.queryByText("Bronze")).toBeNull();

    // KPIs use the filtered server total, not just loaded-page length.
    expect(screen.getAllByText("1").length).toBeGreaterThan(0);
    expect(screen.getByText("إجمالي الأرشيف")).toBeTruthy();
  });

  it("sends search to the server and resets to the first page", async () => {
    renderArchive();
    expect(await screen.findByText("أحمد عادل")).toBeTruthy();

    const search = screen.getByRole("textbox", { name: "بحث في أرشيف العملاء" });
    fireEvent.change(search, { target: { value: "عادل" } });

    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith(
        "/customers/archive",
        expect.objectContaining({
          params: expect.objectContaining({ q: "عادل", offset: 0 }),
        }),
      );
    });
  });

  it("exports the archive dataset, not the active customers", async () => {
    const downloadSpy = vi
      .spyOn(exportService, "downloadExcel")
      .mockResolvedValue(true);
    renderArchive();
    expect(await screen.findByText("أحمد عادل")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "تصدير" }));

    await waitFor(() => expect(downloadSpy).toHaveBeenCalled());
    expect(downloadSpy.mock.calls[0][0]).toBe("/exports/customers/archive/excel");
  });

  it("restores a single customer only after confirmation", async () => {
    renderArchive();
    expect(await screen.findByText("أحمد عادل")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "استعادة" }));
    expect(api.post).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "CONFIRM_MOCK" }));

    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith("/customers/7/restore"),
    );
    expect(toastSuccess).toHaveBeenCalled();
  });

  it("shows an empty state when nothing matches", async () => {
    mockArchive([], 0);
    renderArchive();

    expect(await screen.findByText("الأرشيف فارغ")).toBeTruthy();
    expect(screen.getByText("لا يوجد عملاء محذوفون حالياً")).toBeTruthy();
  });
});
