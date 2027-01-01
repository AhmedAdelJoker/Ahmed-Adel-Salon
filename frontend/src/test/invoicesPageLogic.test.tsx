import type { ReactNode } from "react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import { MemoryRouter } from "react-router-dom";

import { invoiceService } from "@/services/invoiceService";
import {
  DEFAULT_VISIBLE_COLUMNS,
  buildInvoicesCsv,
  loadVisibleColumns,
  saveVisibleColumns,
  useInvoicesData,
} from "@/features/invoices/hooks/useInvoicesData";
import { InvoicesTable } from "@/features/invoices";
import type { InvoiceRecord } from "@/features/invoices";

vi.mock("@/services/invoiceService", () => ({
  invoiceService: {
    list: vi.fn(),
    listAdjustments: vi.fn(),
    downloadPdf: vi.fn(),
    sendWhatsappPdf: vi.fn(),
    createAdjustmentRequest: vi.fn(),
  },
}));

beforeEach(() => {
  vi.mocked(invoiceService.list).mockResolvedValue({
    data: {
      items: [],
      total: 0,
      summary: { count: 0, total: 0, average: 0, closed: 0 },
    },
    headers: {},
  } as never);
  vi.mocked(invoiceService.listAdjustments).mockResolvedValue({
    data: [],
    headers: {},
  } as never);
});

const visibleColumns = { ...DEFAULT_VISIBLE_COLUMNS };

const invoices: InvoiceRecord[] = [
  {
    id: 1,
    invoice_no: "INV-1",
    customer_name: "عميل أول",
    payment_method: "cash",
    total_amount: 100,
    created_at: "2026-12-01T10:00:00",
  },
  {
    id: 2,
    invoice_no: "INV-2",
    customer_name: "عميل ثان",
    payment_method: "card",
    total_amount: 200,
    created_at: "2026-12-01T11:00:00",
  },
];

function renderTable(overrides: Partial<Parameters<typeof InvoicesTable>[0]> = {}) {
  return render(
    <InvoicesTable
      loading={false}
      error={null}
      filteredInvoices={invoices}
      visibleColumns={visibleColumns}
      sortConfig={{ key: "date", direction: "desc" }}
      handleSort={vi.fn()}
      busyPdfId={null}
      hasFilters={false}
      onSelectInvoice={vi.fn()}
      onPrintInvoice={vi.fn()}
      onOpenPdf={vi.fn()}
      onSendWhatsapp={vi.fn()}
      onRequestAdjustment={vi.fn()}
      onResetFilters={vi.fn()}
      {...overrides}
    />,
  );
}

describe("useInvoicesData URL state", () => {
  it("keeps ?page=3 from a deep link after the search debounce", async () => {
    const wrapper = ({ children }: { children: ReactNode }) => (
      <MemoryRouter
        initialEntries={["/invoices?page=3&from=2026-12-01&to=2026-12-20"]}
      >
        {children}
      </MemoryRouter>
    );
    const { result } = renderHook(() => useInvoicesData(), { wrapper });

    // The old debounce effect ran on mount and reset the page to 1.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 400));
    });

    expect(result.current.currentPage).toBe(3);
    const calls = vi
      .mocked(invoiceService.list)
      .mock.calls.map(([params]) => params as { skip?: number });
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.every((params) => params.skip === 40)).toBe(true);
  });
});

describe("invoice CSV export", () => {
  it("is one shared builder with a BOM and a formula-injection guard", () => {
    const csv = buildInvoicesCsv([
      {
        id: 1,
        invoice_no: "INV-1",
        customer_name: "=cmd()",
        payment_method: "cash",
        total_amount: 10,
        discount_amount: 1,
        tax_amount: 0.5,
        created_at: "2026-12-01T10:00:00",
      },
    ]);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=cmd()");
    expect(csv.split("\r\n")).toHaveLength(2);
  });
});

describe("invoice column preferences", () => {
  it("persists visibility and ignores unknown or invalid stored keys", () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
    } as unknown as Storage;

    saveVisibleColumns({ ...DEFAULT_VISIBLE_COLUMNS, payment: false }, storage);
    const loaded = loadVisibleColumns(storage);
    expect(loaded.payment).toBe(false);
    expect(loaded.invoiceNo).toBe(true);

    store.set(
      "salonpro.invoices.columns",
      JSON.stringify({ hacker: true, amount: "no" }),
    );
    const fallback = loadVisibleColumns(storage);
    expect(fallback).not.toHaveProperty("hacker");
    expect(fallback.amount).toBe(true);
  });
});

describe("InvoicesTable states", () => {
  it("announces loading through a polite status instead of a silent skeleton", () => {
    renderTable({ loading: true, filteredInvoices: [] });
    expect(screen.getByRole("status")).toHaveTextContent("جارٍ تحميل الفواتير…");
  });

  it("marks the page checkbox indeterminate when only some rows are selected", () => {
    renderTable({
      selectedIds: new Set([1]),
      onToggleInvoiceSelect: vi.fn(),
      onToggleSelectPage: vi.fn(),
    });
    const box = screen.getByRole("checkbox", {
      name: "تحديد كل فواتير الصفحة",
    });
    expect(box).toHaveAttribute("aria-checked", "mixed");
  });

  it("selects the whole page when the indeterminate checkbox is clicked", () => {
    const onToggleSelectPage = vi.fn();
    renderTable({
      selectedIds: new Set([1]),
      onToggleInvoiceSelect: vi.fn(),
      onToggleSelectPage,
    });
    fireEvent.click(
      screen.getByRole("checkbox", { name: "تحديد كل فواتير الصفحة" }),
    );
    expect(onToggleSelectPage).toHaveBeenCalledWith(invoices, true);
  });
});
