import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import axe from "axe-core";
import "@testing-library/jest-dom";
import {
  AdjustmentRequestDialog,
  InvoicesTable,
  InvoicesToolbar,
  type AdjustmentDialogState,
  type InvoiceRecord,
} from "@/features/invoices";

/**
 * The live axe run on /invoices reported two real violations:
 *   - [critical] button-name x2 on the Radix Select triggers (payment/status)
 *   - [serious] nested-interactive on the ledger rows, which were
 *     role="button" wrappers around checkboxes and the row-actions menu.
 *
 * These tests pin the fixes at the component level: every Select trigger has a
 * translated accessible name, and a data row is no longer exposed as a button
 * wrapping other interactive controls.
 */

const invoice: InvoiceRecord = {
  id: 1,
  invoice_no: "INV-A11Y-1",
  customer_name: "عميل اختبار",
  barber_name: "احمد",
  payment_method: "cash",
  total_amount: 200,
  is_voided: false,
  created_at: new Date().toISOString(),
  items: [
    {
      id: 1,
      service_name: "حلاقة",
      quantity: 1,
      unit_price: 200,
      total_price: 200,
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

async function runTargetedAxe(
  container: HTMLElement,
  rules: string[],
): Promise<void> {
  const results = await axe.run(container, {
    runOnly: { type: "rule", values: rules },
  });
  expect(
    results.violations.map((violation) => ({
      id: violation.id,
      nodes: violation.nodes.map((node) => node.target),
    })),
  ).toEqual([]);
}

describe("invoices accessibility (axe)", () => {
  it("names every Radix Select trigger in the toolbar", async () => {
    const { container } = render(
      <InvoicesToolbar
        query=""
        setQuery={vi.fn()}
        searchPending={false}
        fromDate="2026-12-01"
        toDate="2026-12-19"
        timePreset="month"
        onApplyPreset={vi.fn()}
        onApplyRange={vi.fn()}
        onShiftMonth={vi.fn()}
        paymentFilter="all"
        setPaymentFilter={vi.fn()}
        statusFilter="all"
        setStatusFilter={vi.fn()}
        setCurrentPage={vi.fn()}
        showColumnPicker={false}
        setShowColumnPicker={vi.fn()}
        visibleColumns={visibleColumns}
        toggleColumn={vi.fn()}
        exportToCSV={vi.fn()}
      />,
    );

    expect(
      screen.getByRole("combobox", { name: "فلتر طريقة الدفع" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("combobox", { name: "فلتر الحالة" }),
    ).toBeInTheDocument();

    await runTargetedAxe(container, ["button-name"]);
  });

  it("does not nest interactive controls inside a button-role row", async () => {
    const { container } = render(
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
        onResetFilters={vi.fn()}
      />,
    );

    const row = container.querySelector("tbody tr");
    expect(row).toBeTruthy();
    expect(row).not.toHaveAttribute("role", "button");

    await runTargetedAxe(container, ["button-name", "nested-interactive"]);
  });

  it("names the payment-method Select in the adjustment dialog", async () => {
    const adjustmentDialog: AdjustmentDialogState = {
      open: true,
      invoice,
      type: "payment_method",
      reason: "",
      new_value: "",
      notes: "",
      return_quantities: {},
    };

    render(
      <AdjustmentRequestDialog
        adjustmentDialog={adjustmentDialog}
        onAdjustmentDialogChange={vi.fn()}
        adjustmentSubmitting={false}
        onSubmit={vi.fn()}
      />,
    );

    expect(
      screen.getByRole("combobox", { name: "طريقة الدفع" }),
    ).toBeInTheDocument();
  });
});
