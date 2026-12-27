import { describe, expect, it, vi } from "vitest";
import "@/i18n";
import { fireEvent, render, screen } from "@testing-library/react";
import i18n from "@/i18n";
import { exportService } from "@/services/exportService";
import {
  CloseReopenDialogs,
  MonthArchiveRow,
} from "@/features/invoice-archive";
import type { ArchiveMonth, MonthInvoice } from "@/features/invoice-archive";

/**
 * F-09/F-02 keys live in AUDIT_V3.1_HR_INVENTORY/i18n_staging/ia.{ar,en}.json
 * until the parallel merge lands them in owner.json. Injecting the same
 * values here keeps these tests meaningful before and after the merge
 * (addResourceBundle with deep=true merges; identical values are a no-op
 * once the keys exist in the JSON).
 */
const STAGED_INVOICE_ARCHIVE_KEYS = {
  ar: {
    invoiceArchive: {
      filtersAria: "فلاتر فواتير الشهر",
      filtersStatus: "حالة الفواتير",
      invoiceStatusAll: "الكل",
      invoiceStatusFinal: "نهائية",
      invoiceStatusVoided: "ملغاة",
      filterFromDate: "من تاريخ",
      filterToDate: "إلى تاريخ",
      filterSearchPlaceholder:
        "ابحث برقم الفاتورة أو اسم العميل أو الهاتف...",
      clearFilters: "مسح الفلاتر",
      noFilterResults: "لا توجد فواتير مطابقة للفلاتر في هذا الشهر",
      filteredResultsCount: "{{count}} فاتورة مطابقة",
      exportExcel: "تصدير Excel",
      exportExcelMonth: "تصدير فواتير {{month}} إلى Excel",
    },
  },
};
i18n.addResourceBundle(
  "ar",
  "owner",
  STAGED_INVOICE_ARCHIVE_KEYS.ar,
  true,
  true,
);

/**
 * قفل الشهر living في جدول مستقل (`month_closures`) يعني أن حالة الشهر لم تعد
 * مشتقة من `invoices.is_voided`، وأن إلغاء فاتورة منفردة لا يُمسح بفتح
 * الشهر. هذه الاختبارات تثبت العقد اللي بيشوفه المستخدم: شارة حالة الشهر،
 * زر القفل معطّل عند وجود مسودات، وإجراءات المسودات (إتمام/حذف) في الشهر
 * المنتهي.
 */

function month(overrides: Partial<ArchiveMonth> = {}): ArchiveMonth {
  return {
    key: "2026-08",
    label: "August 2026",
    label_ar: "أغسطس 2026",
    year: 2026,
    month: 8,
    invoice_count: 4,
    draft_count: 0,
    voided_count: 0,
    total_amount: "1364.00",
    paid_count: 4,
    is_locked: false,
    locked_at: null,
    reopen_deadline: null,
    reopen_allowed: false,
    status: "open",
    change_percent: null,
    ...overrides,
  };
}

function draft(overrides: Partial<MonthInvoice> = {}): MonthInvoice {
  return {
    id: 7,
    invoice_no: "DRAFT-20260819211550",
    customer_name: "احمد عادل ابراهيم",
    barber_name: "احمد عادل ابراهيم",
    created_at: "2026-08-19T21:15:50",
    payment_method: "cash",
    total_amount: "0.00",
    customer_id: 5,
    items: [],
    ...overrides,
  };
}

function invoice(overrides: Partial<MonthInvoice> = {}): MonthInvoice {
  return {
    id: 3,
    invoice_no: "INV-20260827-0001",
    customer_name: "احمد عادل ابراهيم",
    barber_name: "احمد عادل ابراهيم",
    created_at: "2026-08-27T09:47:00",
    payment_method: "cash",
    total_amount: "442.00",
    is_voided: false,
    items: [],
    ...overrides,
  };
}

function renderRow(props: Partial<Parameters<typeof MonthArchiveRow>[0]> = {}) {
  const defaults: Parameters<typeof MonthArchiveRow>[0] = {
    month: month(),
    index: 0,
    isExpanded: true,
    monthData: { items: [invoice()], total: 1 },
    drafts: [],
    draftsLoading: false,
    busyDraftId: null,
    invoicesLoading: false,
    loadingMoreKey: null,
    closingMonth: null,
    reopeningMonth: null,
    canManage: true,
    canReopen: true,
    onToggleExpand: vi.fn(),
    onLoadMore: vi.fn(),
    onConfirmClose: vi.fn(),
    onConfirmReopen: vi.fn(),
    onSelectInvoice: vi.fn(),
    onFinalizeDraft: vi.fn(),
    onDeleteDraft: vi.fn(),
    daysInMonth: () => 31,
    monthFilters: { status: "all", q: "", fromDate: "", toDate: "" },
    onFiltersChange: vi.fn(),
    onClearFilters: vi.fn(),
    canExportExcel: false,
  };
  return render(<MonthArchiveRow {...defaults} {...props} />);
}

describe("MonthArchiveRow month lock", () => {
  it("shows a locked month as locked and offers to reopen it", () => {
    renderRow({
      month: month({
        is_locked: true,
        status: "locked",
        locked_at: "2026-10-21T22:00:00",
        reopen_deadline: "2099-12-01T00:00:00Z",
        reopen_allowed: true,
      }),
    });

    expect(screen.getAllByText("مقفل").length).toBeGreaterThan(0);
    expect(
      screen.getByRole("button", { name: /إعادة فتح الشهر/ }),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^قفل الشهر$/ })).toBeNull();
  });

  it("disables reopening after the deadline and exposes the expired state", () => {
    renderRow({
      month: month({
        is_locked: true,
        status: "locked",
        locked_at: "2026-01-01T00:00:00",
        reopen_deadline: "2026-01-31T00:00:00Z",
        reopen_allowed: false,
      }),
    });

    const reopen = screen.getByRole("button", {
      name: /إعادة فتح الشهر/,
    }) as HTMLButtonElement;
    expect(reopen.disabled).toBe(true);
    expect(screen.getByRole("status").textContent).toContain(
      "انتهت مهلة إعادة الفتح",
    );
  });

  it("hides reopening from managers while keeping archive management", () => {
    renderRow({
      month: month({
        is_locked: true,
        status: "locked",
        reopen_deadline: "2099-12-01T00:00:00Z",
        reopen_allowed: true,
      }),
      canReopen: false,
    });

    expect(
      screen.queryByRole("button", { name: /إعادة فتح الشهر/ }),
    ).toBeNull();
    expect(
      screen.getByText(/إعادة فتح الشهر متاحة للمالك أو المدير العام فقط/),
    ).toBeTruthy();
  });

  it("marks a month with a voided invoice as partial, not locked", () => {
    renderRow({ month: month({ voided_count: 1, status: "partial" }) });

    expect(screen.getByText("جزئي")).toBeTruthy();
    expect(screen.getByText(/قابل للتعديل/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /^قفل الشهر$/ })).toBeTruthy();
  });
});

describe("MonthArchiveRow drafts", () => {
  it("blocks the lock while the month still has drafts", () => {
    renderRow({ month: month({ draft_count: 2 }) });

    const lock = screen.getByRole("button", { name: /^قفل الشهر$/ }) as HTMLButtonElement;
    expect(lock.disabled).toBe(true);
    expect(screen.getByText(/أكمل أو احذف 2 مسودة أولًا/)).toBeTruthy();
  });

  it("lists the month drafts with their own actions", () => {
    renderRow({ month: month({ draft_count: 1 }), drafts: [draft()] });

    expect(screen.getByText(/مسودات غير مكتملة \(1\)/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /إتمام/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /حذف/ })).toBeTruthy();
  });

  it("cannot finalize a draft that has no items", () => {
    renderRow({ month: month({ draft_count: 1 }), drafts: [draft()] });

    const finalize = screen.getByRole("button", {
      name: /إتمام/,
    }) as HTMLButtonElement;
    expect(finalize.disabled).toBe(true);
  });

  it("finalizes a draft that has items", () => {
    const onFinalizeDraft = vi.fn();
    const target = draft({ items: [{ service_name: "حلاقة" }] });
    renderRow({
      month: month({ draft_count: 1 }),
      drafts: [target],
      onFinalizeDraft,
    });

    const finalize = screen.getByRole("button", {
      name: /إتمام/,
    }) as HTMLButtonElement;
    expect(finalize.disabled).toBe(false);
    fireEvent.click(finalize);
    expect(onFinalizeDraft).toHaveBeenCalledWith("2026-08", target);
  });

  it("asks before deleting a draft", () => {
    const onDeleteDraft = vi.fn();
    const target = draft();
    renderRow({
      month: month({ draft_count: 1 }),
      drafts: [target],
      onDeleteDraft,
    });

    fireEvent.click(screen.getByRole("button", { name: /حذف/ }));
    expect(onDeleteDraft).toHaveBeenCalledWith("2026-08", target);
  });

  it("hides the draft actions from a viewer who cannot manage the archive", () => {
    renderRow({
      month: month({ draft_count: 1 }),
      drafts: [draft()],
      canManage: false,
    });

    expect(screen.queryByRole("button", { name: /إتمام/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /حذف/ })).toBeNull();
    expect(screen.getByText(/الإتاحة للمدير أو المالك/)).toBeTruthy();
  });
});

describe("CloseReopenDialogs reopen contract", () => {
  function renderReopenDialog(
    overrides: Partial<ArchiveMonth> = {},
    reopeningMonth: string | null = null,
  ) {
    const onConfirmReopen = vi.fn();
    render(
      <CloseReopenDialogs
        confirmClose={null}
        confirmReopen={month({
          is_locked: true,
          status: "locked",
          locked_at: "2026-10-21T22:00:00Z",
          reopen_deadline: "2099-12-01T00:00:00Z",
          reopen_allowed: true,
          ...overrides,
        })}
        closingMonth={null}
        reopeningMonth={reopeningMonth}
        onCancelClose={vi.fn()}
        onCancelReopen={vi.fn()}
        onConfirmClose={vi.fn()}
        onConfirmReopen={onConfirmReopen}
      />,
    );
    return { onConfirmReopen };
  }

  it("requires a three-character reason and submits the trimmed body", () => {
    const { onConfirmReopen } = renderReopenDialog();
    const reason = screen.getByLabelText(/سبب إعادة الفتح/);
    const confirm = screen.getByRole("button", {
      name: /تأكيد إعادة الفتح/,
    }) as HTMLButtonElement;

    expect(confirm.disabled).toBe(true);
    fireEvent.change(reason, { target: { value: "ab" } });
    expect(confirm.disabled).toBe(true);
    fireEvent.change(reason, { target: { value: "  سبب واضح  " } });
    expect(confirm.disabled).toBe(false);
    fireEvent.click(confirm);

    expect(onConfirmReopen).toHaveBeenCalledWith("2026-08", "سبب واضح");
  });

  it("disables an expired reopen and explains the correction policy", () => {
    renderReopenDialog({
      reopen_deadline: "2026-01-31T00:00:00Z",
      reopen_allowed: false,
    });

    expect(
      (screen.getByLabelText(/سبب إعادة الفتح/) as HTMLTextAreaElement)
        .disabled,
    ).toBe(true);
    expect(
      (
        screen.getByRole("button", {
          name: /تأكيد إعادة الفتح/,
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    expect(screen.getByRole("status").textContent).toContain(
      "التصحيح يكون بقيد لاحق موثق",
    );
    expect(screen.getByText(/30 يومًا بالضبط/)).toBeTruthy();
    expect(screen.getByText(/للمالك أو المدير العام فقط/)).toBeTruthy();
  });
});

describe("MonthInvoiceRow voided styling (F-05)", () => {
  it("tints the row, strikes the total, and keeps the badge for voided invoices only", () => {
    renderRow({
      monthData: {
        items: [
          invoice({ id: 1, invoice_no: "INV-VOID-1", is_voided: true }),
          invoice({ id: 2, invoice_no: "INV-ACTIVE-1", is_voided: false }),
        ],
        total: 2,
      },
    });

    const rows = screen.getAllByTitle("عرض تفاصيل الفاتورة");
    const voidedRow = rows.find((row) =>
      row.textContent?.includes("INV-VOID-1"),
    ) as HTMLButtonElement;
    const activeRow = rows.find((row) =>
      row.textContent?.includes("INV-ACTIVE-1"),
    ) as HTMLButtonElement;

    // Subtle danger tint on the row itself.
    expect(voidedRow.className).toContain("bg-danger-soft/40");
    // Strikethrough on the total amount.
    expect(voidedRow.querySelector(".line-through")).toBeTruthy();
    // The badge stays — color is never the only signal.
    expect(voidedRow.textContent).toContain("ملغاة");
    // Row semantics unchanged: still a plain keyboard-focusable button.
    expect(voidedRow.tagName).toBe("BUTTON");
    expect(voidedRow.disabled).toBe(false);

    // A non-voided row keeps the normal styling.
    expect(activeRow.className).not.toContain("bg-danger-soft");
    expect(activeRow.querySelector(".line-through")).toBeNull();
    expect(activeRow.textContent).not.toContain("ملغاة");
  });
});

describe("MonthArchiveRow per-month filters (F-09)", () => {
  it("renders the filters bar with status chips, date range, and search in the expanded panel", () => {
    renderRow();

    expect(
      screen.getByRole("group", { name: "فلاتر فواتير الشهر" }),
    ).toBeTruthy();
    const all = screen.getByRole("button", { name: "الكل" });
    const final = screen.getByRole("button", { name: "نهائية" });
    expect(all.getAttribute("aria-pressed")).toBe("true");
    expect(final.getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByRole("button", { name: "ملغاة" })).toBeTruthy();
    expect(screen.getByLabelText("من تاريخ")).toBeTruthy();
    expect(screen.getByLabelText("إلى تاريخ")).toBeTruthy();
    expect(screen.getByLabelText(/ابحث برقم الفاتورة/)).toBeTruthy();
    // Clear button only appears once a filter is active.
    expect(screen.queryByRole("button", { name: /مسح الفلاتر/ })).toBeNull();
  });

  it("shows the clear button and the filtered count once a filter is active", () => {
    renderRow({
      monthFilters: { status: "voided", q: "", fromDate: "", toDate: "" },
      monthData: { items: [], total: 0 },
    });

    expect(screen.getByRole("button", { name: /مسح الفلاتر/ })).toBeTruthy();
    expect(screen.getByText("0 فاتورة مطابقة")).toBeTruthy();
  });

  it("shows the filter-empty message instead of the empty-month text", () => {
    renderRow({
      monthFilters: { status: "voided", q: "abc", fromDate: "", toDate: "" },
      monthData: { items: [], total: 0 },
    });

    expect(
      screen.getByText("لا توجد فواتير مطابقة للفلاتر في هذا الشهر"),
    ).toBeTruthy();
    expect(screen.queryByText("لا توجد فواتير في هذا الشهر")).toBeNull();
  });

  it("reports status chip clicks and filter clearing to the hook", () => {
    const onFiltersChange = vi.fn();
    const onClearFilters = vi.fn();
    renderRow({
      monthFilters: { status: "final", q: "x", fromDate: "", toDate: "" },
      onFiltersChange,
      onClearFilters,
    });

    fireEvent.click(screen.getByRole("button", { name: "ملغاة" }));
    expect(onFiltersChange).toHaveBeenCalledWith({ status: "voided" });

    fireEvent.click(screen.getByRole("button", { name: /مسح الفلاتر/ }));
    expect(onClearFilters).toHaveBeenCalled();
  });
});

describe("MonthArchiveRow per-month Excel export (F-02)", () => {
  it("downloads the month's invoices through the archive excel endpoint", () => {
    const downloadSpy = vi
      .spyOn(exportService, "downloadExcel")
      .mockResolvedValue(true);
    renderRow({ canExportExcel: true });

    fireEvent.click(screen.getByRole("button", { name: /تصدير Excel/ }));

    expect(downloadSpy).toHaveBeenCalledWith(
      "/exports/invoices/archive/excel",
      "invoices_archive_2026-08",
      { month_key: "2026-08" },
    );
    downloadSpy.mockRestore();
  });

  it("hides the export button for roles the backend would reject", () => {
    renderRow({ canExportExcel: false });
    expect(screen.queryByRole("button", { name: /تصدير Excel/ })).toBeNull();
  });
});
