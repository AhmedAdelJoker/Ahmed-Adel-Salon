import { beforeEach, describe, expect, it, vi } from "vitest";
import "@/i18n";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import i18n from "@/i18n";
import api from "@/services/api";
import { exportService } from "@/services/exportService";
import EmployeeArchive from "@/pages/manager/EmployeeArchive";

const toastSuccess = vi.hoisted(() => vi.fn());
const toastError = vi.hoisted(() => vi.fn());
const restoreEmployeeMock = vi.hoisted(() => vi.fn());
const downloadEmployeeExportMock = vi.hoisted(() => vi.fn());

vi.mock("react-hot-toast", () => ({
  toast: { success: toastSuccess, error: toastError },
}));

// The page's only two API touch-points for bulk actions; everything else the
// barrel would pull in (table, cards, wizard) is irrelevant here.
vi.mock("@/features/hr/api/employees", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/features/hr/api/employees")>();
  return {
    ...actual,
    restoreEmployee: restoreEmployeeMock,
    downloadEmployeeExport: downloadEmployeeExportMock,
  };
});

vi.mock("@/features/hr", () => ({
  ARCHIVE_REASON_VALUES: [
    "resignation",
    "termination",
    "contract_end",
    "retirement",
    "relocation",
    "other",
  ],
}));

vi.mock("@/context/UIContext", () => ({
  useUI: () => ({ openEmployeeQuickView: vi.fn() }),
}));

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

/**
 * Keys are looked up through i18n.t with the owner namespace so the assertions
 * hold before AND after the i18n staging merge: unmerged, both the page and
 * the test see the raw key; merged, both see the same translated string.
 */
const t = (key: string, options?: Record<string, unknown>) =>
  i18n.t(key, { ns: "owner", ...(options ?? {}) }) as string;

// The export endpoint's default column order, as the dialog sends it.
const ALL_COLUMN_KEYS = [
  "id",
  "full_name",
  "username",
  "role",
  "phone_primary",
  "phone_secondary",
  "city",
  "governorate",
  "hire_date",
  "base_salary",
  "commission_rate",
  "archived_at",
  "archive_reason",
  "archived_by",
];

const COLUMN_LABEL_KEYS: Record<string, string> = {
  id: "empArch.exportCol.id",
  full_name: "empArch.exportCol.fullName",
  username: "empArch.exportCol.username",
  role: "empArch.exportCol.role",
  phone_primary: "empArch.exportCol.phonePrimary",
  phone_secondary: "empArch.exportCol.phoneSecondary",
  city: "empArch.exportCol.city",
  governorate: "empArch.exportCol.governorate",
  hire_date: "empArch.exportCol.hireDate",
  base_salary: "empArch.exportCol.baseSalary",
  commission_rate: "empArch.exportCol.commissionRate",
  archived_at: "empArch.exportCol.archivedAt",
  archive_reason: "empArch.exportCol.archiveReason",
  archived_by: "empArch.exportCol.archivedBy",
};

const archivedEmployee = (id: number, fullName: string) => ({
  id,
  full_name: fullName,
  username: `user${id}`,
  role: "barber",
  phone_primary: "01012345678",
  job_title: "barber",
  hire_date: "2024-01-01",
  archived_on: "2026-11-01",
  archive_reason: "resignation",
});

function mockArchive(
  rows = [archivedEmployee(1, "أحمد عادل"), archivedEmployee(2, "خالد حسن")],
  total = rows.length,
) {
  api.get = vi.fn().mockImplementation((url: string) => {
    if (url === "/employees/stats") {
      return Promise.resolve({ data: { resigned: total } });
    }
    if (url === "/employees/archive") {
      return Promise.resolve({
        data: rows,
        headers: { "x-total-count": String(total) },
      });
    }
    return Promise.resolve({ data: {} });
  });
}

function renderArchive() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={["/manager/hr/archive"]}>
        <EmployeeArchive />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** Both the desktop table and the mobile cards render every name. */
const waitForRow = () => screen.findAllByText("أحمد عادل");

/** The bulk bar renders before the table, so its select-all is the first hit. */
const clickSelectAllVisible = () => {
  fireEvent.click(
    screen.getAllByRole("button", { name: t("empArch.selectAllVisible") })[0],
  );
};

describe("EmployeeArchive bulk selection + archive export", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    await i18n.changeLanguage("ar");
    mockArchive();
    restoreEmployeeMock.mockResolvedValue(undefined);
    downloadEmployeeExportMock.mockResolvedValue(undefined);
  });

  it("renders row checkboxes and select-all-visible selects every row", async () => {
    renderArchive();
    expect((await waitForRow()).length).toBeGreaterThan(0);
    expect(screen.getAllByText("خالد حسن").length).toBeGreaterThan(0);

    // Desktop table + mobile cards each render a checkbox per row.
    const boxes = screen.getAllByRole("button", {
      name: t("empArch.selectRow", { name: "أحمد عادل" }),
    });
    expect(boxes.length).toBeGreaterThanOrEqual(2);

    clickSelectAllVisible();
    expect(
      screen.getByText(t("empArch.selectedCount", { count: 2 })),
    ).toBeTruthy();
  });

  it("bulk restore calls restore once per selected id and clears the selection", async () => {
    renderArchive();
    await waitForRow();

    clickSelectAllVisible();
    fireEvent.click(
      screen.getByRole("button", { name: t("empArch.bulkRestoreButton") }),
    );
    expect(restoreEmployeeMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "CONFIRM_MOCK" }));

    await waitFor(() => expect(restoreEmployeeMock).toHaveBeenCalledTimes(2));
    expect(restoreEmployeeMock).toHaveBeenCalledWith(1);
    expect(restoreEmployeeMock).toHaveBeenCalledWith(2);
    expect(toastSuccess).toHaveBeenCalledWith(
      t("empArch.bulkRestoreSuccess", { count: 2 }),
    );
    expect(toastError).not.toHaveBeenCalled();

    // Selection is dropped after the bulk run.
    await waitFor(() =>
      expect(
        screen.queryByText(t("empArch.selectedCount", { count: 2 })),
      ).toBeNull(),
    );
  });

  it("bulk restore reports partial failures without aborting the rest", async () => {
    restoreEmployeeMock.mockImplementation((id: number) =>
      id === 1 ? Promise.reject(new Error("boom")) : Promise.resolve(undefined),
    );
    renderArchive();
    await waitForRow();

    clickSelectAllVisible();
    fireEvent.click(
      screen.getByRole("button", { name: t("empArch.bulkRestoreButton") }),
    );
    fireEvent.click(screen.getByRole("button", { name: "CONFIRM_MOCK" }));

    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(
        t("empArch.bulkRestorePartial", { failed: 1 }),
      ),
    );
    expect(toastSuccess).toHaveBeenCalledWith(
      t("empArch.bulkRestoreSuccess", { count: 1 }),
    );
    expect(restoreEmployeeMock).toHaveBeenCalledTimes(2);
  });

  it("export dialog defaults to all 14 columns and sends none of them when all are selected", async () => {
    const downloadSpy = vi
      .spyOn(exportService, "downloadExcel")
      .mockResolvedValue(true);
    renderArchive();
    await waitForRow();

    fireEvent.click(
      screen.getByRole("button", { name: t("empArch.exportButton") }),
    );

    for (const key of ALL_COLUMN_KEYS) {
      expect(
        screen.getByRole("button", { name: t(COLUMN_LABEL_KEYS[key]) }),
      ).toHaveAttribute("aria-pressed", "true");
    }

    fireEvent.click(
      screen.getByRole("button", { name: t("empArch.exportDownload") }),
    );

    await waitFor(() => expect(downloadSpy).toHaveBeenCalled());
    expect(downloadSpy.mock.calls[0][0]).toBe(
      "/exports/employees/archive/excel",
    );
    expect(downloadSpy.mock.calls[0][1]).toBe("employees_archive");
    // No columns param at all: the endpoint's default is every column.
    expect(downloadSpy.mock.calls[0][2]).toEqual({});
  });

  it("export dialog sends the remaining keys in default order when some are unchecked", async () => {
    const downloadSpy = vi
      .spyOn(exportService, "downloadExcel")
      .mockResolvedValue(true);
    renderArchive();
    await waitForRow();

    fireEvent.click(
      screen.getByRole("button", { name: t("empArch.exportButton") }),
    );
    // Uncheck in a scrambled order; the param must still follow default order.
    fireEvent.click(
      screen.getByRole("button", { name: t(COLUMN_LABEL_KEYS.city) }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: t(COLUMN_LABEL_KEYS.username) }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: t("empArch.exportDownload") }),
    );

    await waitFor(() => expect(downloadSpy).toHaveBeenCalled());
    const params = downloadSpy.mock.calls[0][2] as Record<string, unknown>;
    expect(params.columns).toBe(
      ALL_COLUMN_KEYS.filter(
        (key) => key !== "username" && key !== "city",
      ).join(","),
    );
    expect(params.q).toBeUndefined();
  });

  it("export dialog disables download when no column is selected", async () => {
    renderArchive();
    await waitForRow();

    fireEvent.click(
      screen.getByRole("button", { name: t("empArch.exportButton") }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: t("empArch.exportClearAll") }),
    );

    expect(
      screen.getByRole("button", { name: t("empArch.exportDownload") }),
    ).toBeDisabled();
  });

  it("export dialog passes the active search as q", async () => {
    const downloadSpy = vi
      .spyOn(exportService, "downloadExcel")
      .mockResolvedValue(true);
    renderArchive();
    await waitForRow();

    const search = screen.getByRole("textbox", {
      name: t("empArch.searchAria"),
    });
    fireEvent.change(search, { target: { value: "عادل" } });

    // The 350ms debounce feeds the debounced query into the next fetch.
    await waitFor(
      () =>
        expect(api.get).toHaveBeenCalledWith(
          "/employees/archive",
          expect.objectContaining({
            params: expect.objectContaining({ q: "عادل" }),
          }),
        ),
      { timeout: 3000 },
    );

    fireEvent.click(
      screen.getByRole("button", { name: t("empArch.exportButton") }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: t("empArch.exportDownload") }),
    );

    await waitFor(() => expect(downloadSpy).toHaveBeenCalled());
    expect(downloadSpy.mock.calls[0][2]).toEqual({ q: "عادل" });
  });

  it("CSV format routes the download through downloadCsv", async () => {
    const csvSpy = vi
      .spyOn(exportService, "downloadCsv")
      .mockResolvedValue(true);
    renderArchive();
    await waitForRow();

    fireEvent.click(
      screen.getByRole("button", { name: t("empArch.exportButton") }),
    );
    fireEvent.click(screen.getByRole("radio", { name: "CSV" }));
    fireEvent.click(
      screen.getByRole("button", { name: t("empArch.exportDownload") }),
    );

    await waitFor(() => expect(csvSpy).toHaveBeenCalled());
    expect(csvSpy.mock.calls[0][0]).toBe("/exports/employees/archive/csv");
    expect(csvSpy.mock.calls[0][1]).toBe("employees_archive");
  });

  it("export selected sends the chosen ids through the ids-based export", async () => {
    renderArchive();
    await waitForRow();

    const boxes = screen.getAllByRole("button", {
      name: t("empArch.selectRow", { name: "أحمد عادل" }),
    });
    fireEvent.click(boxes[0]);

    expect(
      screen.getByText(t("empArch.selectedCount", { count: 1 })),
    ).toBeTruthy();

    fireEvent.click(
      screen.getByRole("button", { name: t("empArch.bulkExportButton") }),
    );

    await waitFor(() =>
      expect(downloadEmployeeExportMock).toHaveBeenCalledWith({ ids: [1] }),
    );
  });

  it("clear-selection button empties the bulk selection", async () => {
    renderArchive();
    await waitForRow();

    clickSelectAllVisible();
    expect(
      screen.getByText(t("empArch.selectedCount", { count: 2 })),
    ).toBeTruthy();

    fireEvent.click(
      screen.getByRole("button", { name: t("empArch.deselect") }),
    );

    expect(
      screen.queryByText(t("empArch.selectedCount", { count: 2 })),
    ).toBeNull();
  });
});
