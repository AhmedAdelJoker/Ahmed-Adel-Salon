import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import { MemoryRouter } from "react-router-dom";

import "@/i18n";
import { invoiceService } from "@/services/invoiceService";
import {
  AdjustmentRequestDialog,
  InvoicesTable,
  canRequestInvoiceAdjustment,
  returnQuantitiesToLines,
  validatePartialReturn,
  type AdjustmentDialogState,
  type InvoiceRecord,
  type InvoiceReturnSummary,
} from "@/features/invoices";
import { useInvoicesData } from "@/features/invoices/hooks/useInvoicesData";

/**
 * INV-13: the server already prices partial returns from invoice lines, but
 * the UI had no way to build one. These tests pin the pieces that make the
 * dialog safe to use: per-line caps from the server summary, a refund preview
 * capped at the refundable balance, a payload the endpoint accepts, and the
 * action staying hidden from roles the write gate rejects.
 */

vi.mock("@/services/invoiceService", () => ({
  invoiceService: {
    list: vi.fn(),
    listAdjustments: vi.fn(),
    downloadPdf: vi.fn(),
    sendWhatsappPdf: vi.fn(),
    createAdjustmentRequest: vi.fn(),
    getReturnSummary: vi.fn(),
  },
}));

// Radix menus call pointer-capture APIs that jsdom does not implement.
Element.prototype.hasPointerCapture ??= () => false;
Element.prototype.releasePointerCapture ??= () => {};

const invoice: InvoiceRecord = {
  id: 7,
  invoice_no: "INV-RET-7",
  customer_name: "عميل إرجاع",
  payment_method: "cash",
  subtotal_amount: 200,
  total_amount: 200,
  net_paid_amount: 200,
  refunded_amount: 0,
  is_voided: false,
  created_at: new Date().toISOString(),
  items: [
    {
      id: 11,
      service_name: "حلاقة",
      quantity: 2,
      unit_price: 100,
      total_price: 200,
    },
    {
      id: 12,
      service_name: "منتج",
      quantity: 1,
      unit_price: 50,
      total_price: 50,
    },
  ],
};

const summary: InvoiceReturnSummary = {
  invoice_id: 7,
  paid_amount: "200.00",
  refunded_amount: "50.00",
  returnable_amount: "150.00",
  has_pending_request: false,
  lines: [
    {
      invoice_item_id: 11,
      quantity: 2,
      returned_quantity: 1,
      remaining_quantity: 1,
      unit_price: "100.00",
    },
    {
      invoice_item_id: 12,
      quantity: 1,
      returned_quantity: 0,
      remaining_quantity: 1,
      unit_price: "50.00",
    },
  ],
};

const visibleColumns = {
  invoiceNo: true,
  customer: true,
  date: true,
  payment: true,
  status: true,
  amount: true,
  actions: true,
};

function DialogHarness({
  onSubmit = vi.fn(),
  returnSummary = summary,
  initialReason = "سبب الإرجاع",
}: {
  onSubmit?: () => void;
  returnSummary?: InvoiceReturnSummary | null;
  initialReason?: string;
}) {
  const [state, setState] = useState<AdjustmentDialogState>({
    open: true,
    invoice,
    type: "partial_return",
    reason: initialReason,
    new_value: "",
    notes: "",
    return_quantities: {},
  });
  return (
    <AdjustmentRequestDialog
      adjustmentDialog={state}
      onAdjustmentDialogChange={setState}
      adjustmentSubmitting={false}
      onSubmit={onSubmit}
      returnSummary={returnSummary}
      returnSummaryLoading={false}
      returnSummaryError={null}
    />
  );
}

describe("partial return helpers", () => {
  it("drops blank, zero and fractional-negative quantities from the payload", () => {
    expect(
      returnQuantitiesToLines({ "11": 2, "12": 0, "13": -1, "14": "1" }),
    ).toEqual([
      { invoice_item_id: 11, quantity: 2 },
      { invoice_item_id: 14, quantity: 1 },
    ]);
    expect(returnQuantitiesToLines(null)).toEqual([]);
  });

  it("caps quantities at the server's remaining amount", () => {
    const lines = returnQuantitiesToLines({ "11": 2 });
    expect(validatePartialReturn(invoice, lines, summary).issue).toBe(
      "lineQuantity",
    );
    expect(
      validatePartialReturn(invoice, returnQuantitiesToLines({ "11": 1 }), summary)
        .issue,
    ).toBeNull();
  });

  it("refuses a refund above the refundable balance and previews what remains", () => {
    // The invoice is 200 with items 100 + 100; only 40 is still refundable.
    const limited: InvoiceReturnSummary = {
      ...summary,
      returnable_amount: "40.00",
      lines: [
        { invoice_item_id: 11, quantity: 2, returned_quantity: 0, remaining_quantity: 2 },
      ],
    };
    const check = validatePartialReturn(
      invoice,
      returnQuantitiesToLines({ "11": 1 }),
      limited,
    );
    expect(check.issue).toBe("exceedsReturnable");
    expect(check.refundTotal).toBe("100.00");
    expect(check.returnable).toBe("40.00");
    expect(check.remainingAfter).toBe("-60.00");
  });

  it("requires at least one line and a non-zero refund", () => {
    expect(validatePartialReturn(invoice, [], summary).issue).toBe("noLines");
    const freeInvoice: InvoiceRecord = { ...invoice, total_amount: 0 };
    expect(
      validatePartialReturn(
        freeInvoice,
        returnQuantitiesToLines({ "11": 1 }),
        summary,
      ).issue,
    ).toBe("nothingToReturn");
  });
});

describe("adjustment requester roles", () => {
  it("mirrors the server write gate", () => {
    for (const role of ["cashier", "MANAGER", "admin", "owner", "SUPER_ADMIN"]) {
      expect(canRequestInvoiceAdjustment(role), role).toBe(true);
    }
    for (const role of ["accountant", "barber", "", null, undefined]) {
      expect(canRequestInvoiceAdjustment(role), String(role)).toBe(false);
    }
  });
});

describe("partial return dialog", () => {
  it("opens with the server's remaining quantities and refundable balance", () => {
    render(<DialogHarness />);

    expect(screen.getByText("حلاقة")).toBeInTheDocument();
    expect(screen.getByText("منتج")).toBeInTheDocument();
    // Item 11 was returned once already: original 2, returned 1, remaining 1.
    expect(
      screen.getByText("الأصل 2 • مرتجع سابقًا 1 • المتبقي 1"),
    ).toBeInTheDocument();
    expect(screen.getByText(/القابل للإرجاع الآن/)).toBeInTheDocument();
  });

  it("blocks a quantity above the remaining amount and enables a valid one", () => {
    const onSubmit = vi.fn();
    render(<DialogHarness onSubmit={onSubmit} />);

    const submit = screen.getByRole("button", { name: "إرسال الطلب" });
    expect(submit).toBeDisabled();

    const quantity = screen.getByLabelText("الكمية المرتجعة من حلاقة");
    fireEvent.change(quantity, { target: { value: "2" } });

    expect(
      screen.getByText("الكمية تتجاوز المتاح للإرجاع لهذا البند"),
    ).toBeInTheDocument();
    expect(submit).toBeDisabled();

    fireEvent.change(quantity, { target: { value: "1" } });
    expect(
      screen.queryByText("الكمية تتجاوز المتاح للإرجاع لهذا البند"),
    ).not.toBeInTheDocument();
    expect(submit).toBeEnabled();
  });

  it("shows the refund preview and submits the chosen lines", () => {
    const onSubmit = vi.fn();
    render(<DialogHarness onSubmit={onSubmit} />);

    fireEvent.change(screen.getByLabelText("الكمية المرتجعة من حلاقة"), {
      target: { value: "1" },
    });
    // 200 total × 100 returned subtotal / 200 subtotal = 100 refund, so the
    // refundable balance (150 from the summary) drops to 50.
    expect(
      screen.getByText("المتبقي بعد الإرجاع: 50 ج.م"),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "إرسال الطلب" }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });
});

describe("partial return submission", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(invoiceService.list).mockResolvedValue({
      data: {
        items: [invoice],
        total: 1,
        summary: { count: 1, total: 200, average: 200, closed: 0 },
      },
      headers: {},
    } as never);
    vi.mocked(invoiceService.listAdjustments).mockResolvedValue({
      data: [],
      headers: {},
    } as never);
    vi.mocked(invoiceService.getReturnSummary).mockResolvedValue({
      data: summary,
    } as never);
    vi.mocked(invoiceService.createAdjustmentRequest).mockResolvedValue({
      data: { id: 3 },
    } as never);
  });

  it("sends lines and refreshes the ledger, summary and pending badge", async () => {
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <MemoryRouter initialEntries={["/invoices"]}>{children}</MemoryRouter>
    );
    const { result } = renderHook(() => useInvoicesData(), { wrapper });

    await act(async () => {
      await Promise.resolve();
    });

    act(() => {
      result.current.openAdjustmentDialog(invoice);
      result.current.setAdjustmentDialog((prev) => ({
        ...prev,
        type: "partial_return",
        reason: "إرجاع قطعة",
        return_quantities: { "11": 1 },
      }));
    });

    // The summary is fetched when the return tab opens.
    await act(async () => {
      await Promise.resolve();
    });
    expect(invoiceService.getReturnSummary).toHaveBeenCalledWith(7);
    expect(result.current.returnSummary).toEqual(summary);

    const listCallsBefore = vi.mocked(invoiceService.list).mock.calls.length;

    await act(async () => {
      await result.current.submitAdjustmentRequest();
    });

    expect(invoiceService.createAdjustmentRequest).toHaveBeenCalledWith(7, {
      request_type: "partial_return",
      reason: "إرجاع قطعة",
      notes: "",
      requested_values: {
        lines: [{ invoice_item_id: 11, quantity: 1 }],
      },
    });
    // No query cache here: a successful request refetches the ledger.
    expect(vi.mocked(invoiceService.list).mock.calls.length).toBeGreaterThan(
      listCallsBefore,
    );
  });

  it("does not call the API when the refund exceeds the balance", async () => {
    vi.mocked(invoiceService.getReturnSummary).mockResolvedValue({
      data: { ...summary, returnable_amount: "40.00" },
    } as never);
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <MemoryRouter initialEntries={["/invoices"]}>{children}</MemoryRouter>
    );
    const { result } = renderHook(() => useInvoicesData(), { wrapper });
    await act(async () => {
      await Promise.resolve();
    });

    act(() => {
      result.current.openAdjustmentDialog(invoice);
      result.current.setAdjustmentDialog((prev) => ({
        ...prev,
        type: "partial_return",
        reason: "إرجاع قطعة",
        return_quantities: { "11": 1 },
      }));
    });
    await act(async () => {
      await Promise.resolve();
    });

    await act(async () => {
      await result.current.submitAdjustmentRequest();
    });

    expect(invoiceService.createAdjustmentRequest).not.toHaveBeenCalled();
  });
});

describe("adjustment action visibility", () => {
  function renderTable(canRequestAdjustment: boolean) {
    return render(
      <InvoicesTable
        loading={false}
        error={null}
        filteredInvoices={[invoice]}
        visibleColumns={visibleColumns}
        sortConfig={{ key: "date", direction: "desc" }}
        handleSort={vi.fn()}
        busyPdfId={null}
        busyWhatsappId={null}
        hasFilters={false}
        onSelectInvoice={vi.fn()}
        onPrintInvoice={vi.fn()}
        onOpenPdf={vi.fn()}
        onSendWhatsapp={vi.fn()}
        onRequestAdjustment={vi.fn()}
        canRequestAdjustment={canRequestAdjustment}
        onResetFilters={vi.fn()}
      />,
    );
  }

  it("hides the adjustment action from roles the server rejects", async () => {
    renderTable(false);
    fireEvent.pointerDown(
      screen.getAllByLabelText("إجراءات الفاتورة INV-RET-7")[0],
    );
    expect(await screen.findByRole("menu")).toBeInTheDocument();
    expect(
      screen.queryByRole("menuitem", { name: "طلب تعديل" }),
    ).not.toBeInTheDocument();
  });

  it("keeps the adjustment action for cashiers and managers", async () => {
    renderTable(true);
    fireEvent.pointerDown(
      screen.getAllByLabelText("إجراءات الفاتورة INV-RET-7")[0],
    );
    expect(await screen.findByRole("menu")).toBeInTheDocument();
    expect(
      screen.getByRole("menuitem", { name: "طلب تعديل" }),
    ).toBeInTheDocument();
  });
});
