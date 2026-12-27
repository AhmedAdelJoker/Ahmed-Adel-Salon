import { beforeEach, describe, expect, it, vi } from "vitest";
import "@/i18n";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import i18n from "@/i18n";
import api from "@/services/api";
import {
  EMPTY_MONTH_FILTERS,
  MonthArchiveRow,
  useInvoiceArchive,
} from "@/features/invoice-archive";
import type {
  ArchiveMonth,
  MonthInvoice,
} from "@/features/invoice-archive";

/**
 * F-09 contract tests: the per-month invoice filters must map onto
 * GET /invoices params (q passthrough + debounce, status voided/final,
 * dates clamped inside the month), survive collapse/re-expand, ride along
 * with "load more", and reset on clear. The hook keeps its own state
 * (no React Query refactor), so these tests drive the real hook through a
 * harness that wires MonthArchiveRow exactly like the page does.
 */

// Same staged values as AUDIT_V3.1_HR_INVENTORY/i18n_staging/ia.ar.json —
// injected because the parallel merge has not landed them in owner.json yet.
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

const toastSuccess = vi.hoisted(() => vi.fn());
const toastError = vi.hoisted(() => vi.fn());

vi.mock("react-hot-toast", () => {
  const toast = Object.assign(() => undefined, {
    success: toastSuccess,
    error: toastError,
    loading: vi.fn(() => "1"),
    dismiss: vi.fn(),
  });
  return { toast, default: toast };
});

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({ user: { role: "owner", username: "owner1" } }),
}));

function month(overrides: Partial<ArchiveMonth> = {}): ArchiveMonth {
  return {
    key: "2026-08",
    label: "August 2026",
    label_ar: "أغسطس 2026",
    year: 2026,
    month: 8,
    invoice_count: 1,
    draft_count: 0,
    voided_count: 0,
    total_amount: "250.00",
    paid_count: 1,
    is_locked: false,
    locked_at: null,
    reopen_deadline: null,
    reopen_allowed: false,
    status: "open",
    change_percent: null,
    ...overrides,
  };
}

function invoice(overrides: Partial<MonthInvoice> = {}): MonthInvoice {
  return {
    id: 1,
    invoice_no: "INV-20260810-0001",
    customer_name: "عميل تجريبي",
    barber_name: "حلاق تجريبي",
    created_at: "2026-08-10T10:00:00",
    payment_method: "cash",
    total_amount: "250.00",
    is_voided: false,
    items: [],
    ...overrides,
  };
}

type InvoiceParams = Record<string, unknown>;

function mockApi(options: {
  months?: ArchiveMonth[];
  invoices?: (params: InvoiceParams) => { items: MonthInvoice[]; total: number };
} = {}) {
  const months = options.months ?? [month()];
  const invoices =
    options.invoices ?? (() => ({ items: [invoice()], total: 1 }));
  api.get = vi.fn(
    async (url: string, config?: { params?: InvoiceParams }) => {
      if (url === "/invoices/archive/monthly") return { data: months };
      if (url.endsWith("/drafts")) return { data: [] };
      if (url === "/invoices") {
        return {
          data: {
            ...invoices(config?.params ?? {}),
            skip: 0,
            limit: 200,
          },
        };
      }
      throw new Error(`unexpected api.get call: ${url}`);
    },
    // The axios `get` signature is heavily generic; the mock only needs the
    // (url, config.params) shape this feature actually touches.
  ) as unknown as typeof api.get;
}

/** Every GET /invoices call made so far, as its params object. */
function invoiceCalls(): InvoiceParams[] {
  const mock = api.get as unknown as ReturnType<typeof vi.fn>;
  return mock.mock.calls
    .filter((call: unknown[]) => call[0] === "/invoices")
    .map(
      (call: unknown[]) =>
        (call[1] as { params?: InvoiceParams } | undefined)?.params ?? {},
    );
}

function Harness() {
  const archive = useInvoiceArchive();
  return (
    <div>
      {archive.filteredMonths.map((item, index) => (
        <MonthArchiveRow
          key={item.key}
          month={item}
          index={index}
          isExpanded={archive.expandedKey === item.key}
          monthData={archive.monthInvoices[item.key]}
          drafts={archive.monthDrafts[item.key] || []}
          draftsLoading={archive.draftsLoading}
          busyDraftId={archive.busyDraftId}
          invoicesLoading={archive.invoicesLoading}
          loadingMoreKey={archive.loadingMoreKey}
          closingMonth={archive.closingMonth}
          reopeningMonth={archive.reopeningMonth}
          canManage
          canReopen
          onToggleExpand={archive.toggleExpand}
          onLoadMore={archive.loadMoreInvoices}
          onConfirmClose={archive.setConfirmClose}
          onConfirmReopen={archive.setConfirmReopen}
          onSelectInvoice={archive.setSelectedInvoice}
          onFinalizeDraft={archive.handleFinalizeDraft}
          onDeleteDraft={(monthKey, draft) =>
            archive.setConfirmDeleteDraft({ monthKey, draft })
          }
          daysInMonth={archive.daysInMonth}
          monthFilters={archive.monthFilters[item.key] ?? EMPTY_MONTH_FILTERS}
          onFiltersChange={(patch) => archive.setMonthFilter(item.key, patch)}
          onClearFilters={() => archive.clearMonthFilters(item.key)}
          canExportExcel={false}
        />
      ))}
    </div>
  );
}

function renderHarness() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <Harness />
    </QueryClientProvider>,
  );
}

/** Expands the month and waits for its first invoice fetch. */
async function expandMonth() {
  fireEvent.click(screen.getByText("أغسطس 2026"));
  await waitFor(() => expect(invoiceCalls().length).toBe(1));
}

describe("invoice archive per-month filters (F-09)", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    await i18n.changeLanguage("ar");
    mockApi();
  });

  it("fetches the month range on expand without filter params", async () => {
    renderHarness();
    await screen.findByText("أغسطس 2026");
    await expandMonth();

    expect(invoiceCalls()[0]).toEqual(
      expect.objectContaining({
        from_date: "2026-08-01",
        to_date: "2026-08-31",
        skip: 0,
        limit: 200,
        sort: "created_at",
        order: "desc",
      }),
    );
    expect(invoiceCalls()[0].q).toBeUndefined();
    expect(invoiceCalls()[0].status).toBeUndefined();
  });

  it("maps the status chips onto the server status parameter", async () => {
    renderHarness();
    await screen.findByText("أغسطس 2026");
    await expandMonth();

    fireEvent.click(screen.getByRole("button", { name: "ملغاة" }));
    await waitFor(() => expect(invoiceCalls().length).toBe(2));
    expect(invoiceCalls()[1]).toEqual(
      expect.objectContaining({ status: "voided", skip: 0 }),
    );

    fireEvent.click(screen.getByRole("button", { name: "نهائية" }));
    await waitFor(() => expect(invoiceCalls().length).toBe(3));
    expect(invoiceCalls()[2]).toEqual(
      expect.objectContaining({ status: "final" }),
    );

    // "all" omits the parameter entirely (month range only).
    fireEvent.click(screen.getByRole("button", { name: "الكل" }));
    await waitFor(() => expect(invoiceCalls().length).toBe(4));
    expect(invoiceCalls()[3].status).toBeUndefined();
  });

  it("debounces the search input before refetching", async () => {
    renderHarness();
    await screen.findByText("أغسطس 2026");
    await expandMonth();

    const search = screen.getByLabelText(/ابحث برقم الفاتورة/);
    fireEvent.change(search, { target: { value: "010" } });

    // Still inside the ~400ms debounce window: no new request yet.
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(invoiceCalls().length).toBe(1);

    await waitFor(() => expect(invoiceCalls().length).toBe(2));
    expect(invoiceCalls()[1]).toEqual(
      expect.objectContaining({ q: "010", skip: 0 }),
    );
  });

  it("clamps date filters to the month boundaries", async () => {
    renderHarness();
    await screen.findByText("أغسطس 2026");
    await expandMonth();

    const from = screen.getByLabelText("من تاريخ");
    const to = screen.getByLabelText("إلى تاريخ");

    // Before the month start → clamped to the month start.
    fireEvent.change(from, { target: { value: "2026-07-15" } });
    await waitFor(() => expect(invoiceCalls().length).toBe(2));
    expect(invoiceCalls()[1].from_date).toBe("2026-08-01");
    expect(invoiceCalls()[1].to_date).toBe("2026-08-31");

    // Inside the month → passed through as-is.
    fireEvent.change(from, { target: { value: "2026-08-10" } });
    await waitFor(() => expect(invoiceCalls().length).toBe(3));
    expect(invoiceCalls()[2].from_date).toBe("2026-08-10");
    expect(invoiceCalls()[2].to_date).toBe("2026-08-31");

    // After the month end → clamped to the month end.
    fireEvent.change(to, { target: { value: "2026-09-20" } });
    await waitFor(() => expect(invoiceCalls().length).toBe(4));
    expect(invoiceCalls()[3].from_date).toBe("2026-08-10");
    expect(invoiceCalls()[3].to_date).toBe("2026-08-31");

    // Inside the month → passed through as-is.
    fireEvent.change(to, { target: { value: "2026-08-20" } });
    await waitFor(() => expect(invoiceCalls().length).toBe(5));
    expect(invoiceCalls()[4].from_date).toBe("2026-08-10");
    expect(invoiceCalls()[4].to_date).toBe("2026-08-20");
  });

  it("clearing the filters resets to the month defaults and refetches", async () => {
    renderHarness();
    await screen.findByText("أغسطس 2026");
    await expandMonth();

    const search = screen.getByLabelText(/ابحث برقم الفاتورة/);
    fireEvent.change(search, { target: { value: "010" } });
    fireEvent.click(screen.getByRole("button", { name: "ملغاة" }));
    await waitFor(() => expect(invoiceCalls().length).toBeGreaterThanOrEqual(2));
    const filtered = invoiceCalls()[invoiceCalls().length - 1];
    expect(filtered).toEqual(
      expect.objectContaining({ status: "voided", q: "010" }),
    );

    fireEvent.click(screen.getByRole("button", { name: /مسح الفلاتر/ }));
    await waitFor(
      () => expect(invoiceCalls().length).toBeGreaterThanOrEqual(3),
    );
    const cleared = invoiceCalls()[invoiceCalls().length - 1];
    expect(cleared).toEqual(
      expect.objectContaining({
        from_date: "2026-08-01",
        to_date: "2026-08-31",
        skip: 0,
      }),
    );
    expect(cleared.status).toBeUndefined();
    expect(cleared.q).toBeUndefined();
    // The clear button disappears once nothing is active.
    expect(screen.queryByRole("button", { name: /مسح الفلاتر/ })).toBeNull();
  });

  it("carries the active filters when loading more invoices", async () => {
    mockApi({
      invoices: (params) => {
        const skip = Number(params.skip ?? 0);
        const all = [
          invoice({ id: 1 }),
          invoice({ id: 2, invoice_no: "INV-2" }),
          invoice({ id: 3, invoice_no: "INV-3" }),
        ];
        return { items: all.slice(skip, skip + 2), total: all.length };
      },
    });
    renderHarness();
    await screen.findByText("أغسطس 2026");
    await expandMonth();

    fireEvent.click(screen.getByRole("button", { name: "ملغاة" }));
    await waitFor(() => expect(invoiceCalls().length).toBe(2));

    fireEvent.click(screen.getByRole("button", { name: /تحميل المزيد/ }));
    await waitFor(() => expect(invoiceCalls().length).toBe(3));
    expect(invoiceCalls()[2]).toEqual(
      expect.objectContaining({ skip: 2, status: "voided" }),
    );
  });

  it("keeps the filters of a month across collapse and re-expand without a redundant refetch", async () => {
    renderHarness();
    await screen.findByText("أغسطس 2026");
    await expandMonth();

    fireEvent.click(screen.getByRole("button", { name: "ملغاة" }));
    await waitFor(() => expect(invoiceCalls().length).toBe(2));

    // Collapse: the filter bar goes away with the panel.
    fireEvent.click(screen.getByText("أغسطس 2026"));
    expect(screen.queryByRole("button", { name: "ملغاة" })).toBeNull();

    // Re-expand: filters are restored and the cached list already matches
    // them, so no extra request is fired.
    fireEvent.click(screen.getByText("أغسطس 2026"));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "ملغاة" })).toBeTruthy(),
    );
    expect(
      screen.getByRole("button", { name: "ملغاة" }).getAttribute("aria-pressed"),
    ).toBe("true");
    expect(invoiceCalls().length).toBe(2);
  });

  it("shows the filter-empty message when the filters match nothing", async () => {
    mockApi({ invoices: () => ({ items: [], total: 0 }) });
    renderHarness();
    await screen.findByText("أغسطس 2026");
    await expandMonth();

    // No filters yet: the plain empty-month copy is shown.
    expect(screen.getByText("لا توجد فواتير في هذا الشهر")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "ملغاة" }));
    await waitFor(() => expect(invoiceCalls().length).toBe(2));
    expect(
      screen.getByText("لا توجد فواتير مطابقة للفلاتر في هذا الشهر"),
    ).toBeTruthy();
    expect(screen.queryByText("لا توجد فواتير في هذا الشهر")).toBeNull();
  });
});