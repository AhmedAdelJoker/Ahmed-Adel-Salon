import { beforeEach, describe, expect, it, vi } from "vitest";
import "@/i18n";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import i18n from "@/i18n";
import api from "@/services/api";
import { exportService } from "@/services/exportService";
import { formatDateTime } from "@/lib/core/utils";
import CustomerArchive from "@/pages/owner/CustomerArchive";

/**
 * Resolve an owner-namespace key through the live i18n instance. Until the
 * i18n staging merge lands, `t()` returns the key itself — assertions built
 * on this helper therefore hold both before and after the merge (the page
 * renders the exact same resolved strings).
 */
function tOwner(key: string, options?: Record<string, unknown>): string {
  return i18n.t(key, { ns: "owner", ...options }) as string;
}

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

// Loosely typed on purpose: tests override `deleted_by` (with/without role,
// or null) per scenario, so the mock must not pin the exact backend shape.
type ArchivedCustomerMock = {
  customer_id: number;
  first_name: string;
  last_name: string;
  phone: string;
  email: string;
  current_tier: string;
  loyalty_points: number;
  deleted_at: string;
  archive_reason: string;
  deleted_by: { id: number; username: string; full_name: string; role?: string } | null;
  visits_count: number;
  lifetime_spend: number;
  created_at: string;
};

const archivedCustomer: ArchivedCustomerMock = {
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
  // The page reads through React Query (CA-06), so it needs a provider. A fresh
  // client per render keeps each test's cache isolated; retry:false keeps the
  // assertions fast and deterministic.
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={["/owner/customers/archive"]}>
        <CustomerArchive />
      </MemoryRouter>
    </QueryClientProvider>,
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
    // The one-click export keeps the original request shape: no `columns`
    // param at all (F-03 must not change the default behavior).
    const params = downloadSpy.mock.calls[0][2] as Record<string, unknown>;
    expect(params.columns).toBeUndefined();
  });

  it("shows the deleter with their role and a dated tooltip (F-07)", async () => {
    mockArchive([
      {
        ...archivedCustomer,
        deleted_by: {
          id: 1,
          username: "owner1",
          full_name: "المدير",
          role: "owner",
        },
      },
    ]);
    renderArchive();
    expect(await screen.findByText("أحمد عادل")).toBeTruthy();

    const roleOwner = i18n.getFixedT("ar", "common")("role.owner");
    const deletedAtText = formatDateTime(archivedCustomer.deleted_at);

    // The row shows the actor plus their translated role.
    const deleterRow = screen.getByText(/المدير/).closest("div[title]");
    expect(deleterRow).toBeTruthy();
    expect(deleterRow!.textContent).toContain("المدير");
    expect(deleterRow!.textContent).toContain(roleOwner);

    // The tooltip composes deletion date + actor + role. Asserted through the
    // same i18n lookups (with the same interpolation options) the page uses,
    // so it holds before and after the staging merge.
    const expectedTooltip = [
      tOwner("custArch.deletedByOn", { date: deletedAtText }),
      tOwner("custArch.deletedByBy", { name: "المدير" }),
      tOwner("custArch.deletedByRole", { role: roleOwner }),
    ].join(" ");
    expect(deleterRow!.getAttribute("title")).toBe(expectedTooltip);
  });

  it("marks the deleter as unrecorded when deleted_by is missing (F-07)", async () => {
    mockArchive([{ ...archivedCustomer, deleted_by: null }]);
    renderArchive();
    expect(await screen.findByText("أحمد عادل")).toBeTruthy();

    // i18n-resolved lookup so the assertion holds pre/post staging merge.
    expect(
      screen.getByText(tOwner("custArch.deletedByUnknown"), { exact: false }),
    ).toBeTruthy();
    // The deletion date row stays visible.
    expect(
      screen.getByText(formatDateTime(archivedCustomer.deleted_at), {
        exact: false,
      }),
    ).toBeTruthy();
  });

  it("exports only the selected columns when the column picker narrows the set (F-03)", async () => {
    const downloadSpy = vi
      .spyOn(exportService, "downloadExcel")
      .mockResolvedValue(true);
    renderArchive();
    expect(await screen.findByText("أحمد عادل")).toBeTruthy();

    fireEvent.click(
      screen.getByRole("button", { name: tOwner("custArch.exportColumns") }),
    );

    // All 12 columns ship checked by default.
    const boxes = screen.getAllByRole("checkbox");
    expect(boxes).toHaveLength(12);
    boxes.forEach((box) =>
      expect((box as HTMLInputElement).checked).toBe(true),
    );

    // Drop phone and email; the remaining ten keep the backend's default
    // order (not click order).
    fireEvent.click(
      screen.getByRole("checkbox", { name: tOwner("custArch.exportCol.phone") }),
    );
    fireEvent.click(
      screen.getByRole("checkbox", { name: tOwner("custArch.exportCol.email") }),
    );
    expect(
      (
        screen.getByRole("checkbox", {
          name: tOwner("custArch.exportCol.phone"),
        }) as HTMLInputElement
      ).checked,
    ).toBe(false);

    fireEvent.click(
      screen.getByRole("button", { name: tOwner("custArch.exportColumnsConfirm") }),
    );

    await waitFor(() => expect(downloadSpy).toHaveBeenCalled());
    const [endpoint, , params] = downloadSpy.mock.calls[0] as [
      string,
      string,
      Record<string, unknown>,
    ];
    expect(endpoint).toBe("/exports/customers/archive/excel");
    expect(params.columns).toBe(
      "id,name,second_phone,loyalty_tier,loyalty_points,visits_count,total_spent,archived_at,archive_reason,deleted_by",
    );
  });

  it("omits the columns param when every column is selected (F-03)", async () => {
    const downloadSpy = vi
      .spyOn(exportService, "downloadExcel")
      .mockResolvedValue(true);
    renderArchive();
    expect(await screen.findByText("أحمد عادل")).toBeTruthy();

    fireEvent.click(
      screen.getByRole("button", { name: tOwner("custArch.exportColumns") }),
    );
    expect(screen.getAllByRole("checkbox")).toHaveLength(12);

    fireEvent.click(
      screen.getByRole("button", { name: tOwner("custArch.exportColumnsConfirm") }),
    );

    await waitFor(() => expect(downloadSpy).toHaveBeenCalled());
    const params = downloadSpy.mock.calls[0][2] as Record<string, unknown>;
    expect(params.columns).toBeUndefined();
  });

  it("disables the export confirm when no columns are selected (F-03)", async () => {
    const downloadSpy = vi
      .spyOn(exportService, "downloadExcel")
      .mockResolvedValue(true);
    renderArchive();
    expect(await screen.findByText("أحمد عادل")).toBeTruthy();

    fireEvent.click(
      screen.getByRole("button", { name: tOwner("custArch.exportColumns") }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: tOwner("custArch.exportColumnsClear") }),
    );

    expect(
      screen
        .getAllByRole("checkbox")
        .every((box) => !(box as HTMLInputElement).checked),
    ).toBe(true);
    const confirm = screen.getByRole("button", {
      name: tOwner("custArch.exportColumnsConfirm"),
    });
    expect(confirm).toBeDisabled();
    // Even a synthetic click on the disabled button must not export anything.
    fireEvent.click(confirm);
    expect(downloadSpy).not.toHaveBeenCalled();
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
