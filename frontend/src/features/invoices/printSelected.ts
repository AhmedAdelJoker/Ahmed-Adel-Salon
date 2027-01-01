import {
  buildA4Sheet,
  escapeHtml,
  printA4Document,
  printMoney,
  printQty,
} from "@/lib/print/a4";
import {
  formatDate,
  invoiceBarber,
  invoiceCreatedAt,
  invoiceCustomer,
  invoiceDiscount,
  invoiceNo,
  invoicePaymentLabel,
  invoiceSubtotal,
  invoiceTaxAmount,
  invoiceTotal,
  itemName,
  itemQty,
  itemTotal,
  itemUnitPrice,
  moneyIsPositive,
  moneyToCents,
  centsToMoney,
  rowsFromInvoice,
  type InvoiceRecord,
} from "@/features/invoices/utils/invoice";

export interface SelectedInvoicesPrintLabels {
  title: string;
  customer: string;
  barber: string;
  date: string;
  payment: string;
  item: string;
  qty: string;
  unitPrice: string;
  amount: string;
  subtotal: string;
  discount: string;
  tax: string;
  total: string;
  grandTotal: string;
}

/**
 * One A4 document holding every selected invoice (one section per invoice,
 * page break between sections) through the shared print engine — instead
 * of N separate thermal prints the cashier would have to dismiss one by one.
 */
export function printSelectedInvoicesA4(
  invoices: InvoiceRecord[],
  labels: SelectedInvoicesPrintLabels,
  options: { locale?: string; direction?: "rtl" | "ltr" } = {},
): void {
  if (!invoices.length) return;

  const grandTotalCents = invoices.reduce(
    (sum, inv) => sum + (moneyToCents(invoiceTotal(inv)) ?? 0),
    0,
  );
  const grandTotal = centsToMoney(grandTotalCents);

  const sections = invoices
    .map((invoice) => {
      const rows = rowsFromInvoice(invoice)
        .map(
          (item) =>
            `<tr><td>${escapeHtml(itemName(item))}</td><td>${printQty(itemQty(item))}</td>` +
            `<td>${printMoney(itemUnitPrice(item))}</td><td>${printMoney(itemTotal(item))}</td></tr>`,
        )
        .join("");
      const discount = invoiceDiscount(invoice);
      const tax = invoiceTaxAmount(invoice);
      return (
        `<section class="inv-section">` +
        `<h2>${escapeHtml(invoiceNo(invoice))}</h2>` +
        `<div class="inv-meta">${escapeHtml(labels.customer)}: ${escapeHtml(invoiceCustomer(invoice))}` +
        ` · ${escapeHtml(labels.barber)}: ${escapeHtml(invoiceBarber(invoice))}` +
        ` · ${escapeHtml(labels.date)}: ${escapeHtml(formatDate(invoiceCreatedAt(invoice)))}` +
        ` · ${escapeHtml(labels.payment)}: ${escapeHtml(invoicePaymentLabel(invoice))}</div>` +
        `<table><thead><tr><th>${escapeHtml(labels.item)}</th><th>${escapeHtml(labels.qty)}</th>` +
        `<th>${escapeHtml(labels.unitPrice)}</th><th>${escapeHtml(labels.amount)}</th></tr></thead>` +
        `<tbody>${rows}</tbody><tfoot>` +
        `<tr><td colspan="3">${escapeHtml(labels.subtotal)}</td><td>${printMoney(invoiceSubtotal(invoice))}</td></tr>` +
        (moneyIsPositive(discount)
          ? `<tr><td colspan="3">${escapeHtml(labels.discount)}</td><td>${printMoney(discount)}</td></tr>`
          : "") +
        (moneyIsPositive(tax)
          ? `<tr><td colspan="3">${escapeHtml(labels.tax)}</td><td>${printMoney(tax)}</td></tr>`
          : "") +
        `<tr><td colspan="3">${escapeHtml(labels.total)}</td><td>${printMoney(invoiceTotal(invoice))}</td></tr>` +
        `</tfoot></table></section>`
      );
    })
    .join("");

  const body =
    sections +
    `<div class="stats"><div class="stat"><div class="stat-label">${escapeHtml(labels.grandTotal)}</div>` +
    `<div class="stat-value">${printMoney(grandTotal)}</div></div></div>`;

  printA4Document(
    buildA4Sheet({
      title: labels.title,
      body,
      locale: options.locale,
      direction: options.direction,
      extraCss:
        ".inv-section{page-break-inside:avoid;margin-bottom:14px}" +
        ".inv-section+.inv-section{page-break-before:always}" +
        ".inv-meta{font-size:9px;color:var(--print-muted);margin:2px 0 8px}",
    }),
    { settleMs: 120 },
  );
}
