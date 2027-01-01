import { toast } from "react-hot-toast";

import { formatCurrency } from "@/lib/core/utils";
import { printReceiptNative } from "@/lib/print/thermal";
import type { TranslateFn } from "@/i18n";
import type {
  BusinessSettingsRecord,
  POSRecord,
  ShiftRecord,
} from "@/features/pos/types";

/** The money figures a shift report reads off `/pos-shifts/{id}/stats`. */
interface ShiftReportStats extends POSRecord {
  cashier_name?: string;
  cash_sales?: number;
  card_sales?: number;
  split_sales?: number;
  total_expenses?: number;
  service_count?: number;
  product_count?: number;
}

/**
 * Escape a value before it is concatenated into the fallback print document.
 *
 * Every field below comes from the database (employee names, shop identity),
 * and the print window is same-origin with an opener holding the JWT in
 * localStorage -- an unescaped `<img onerror>` in a cashier's name would be
 * script execution on the till. Mirrors `receipt.ts`.
 */
function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export interface ShiftReportContext {
  t: TranslateFn;
  locale: string;
  businessSettings: BusinessSettingsRecord | null | undefined;
}

/**
 * Print the shift close report: native thermal first, browser print window
 * as fallback. Extracted from ShiftSidebar so the component keeps only
 * open/close/history state; the paper layout can evolve (or be tested)
 * without touching the dialog tree.
 *
 * The fallback document is generated in the active UI language and uses a
 * system Arabic-capable font stack — no webfont @import, because the
 * fallback must work offline.
 */
export async function printShiftReport(
  data: POSRecord,
  { t, locale, businessSettings }: ShiftReportContext,
): Promise<void> {
  const shift = (data.shift ?? data) as ShiftRecord;
  const stats = (data.stats ?? {}) as ShiftReportStats;

  const receiptData = {
    invoiceId: `shift-${shift.id}`,
    invoiceNo: `SHIFT-${shift.id}`,
    customerName: t("shift_sidebar.report.cashier_line", {
      name: stats.cashier_name || "—",
    }),
    createdAt: new Date().toLocaleString(locale),
    paymentMethod: "cash",
    items: [
      {
        name: t("shift_sidebar.report.opening_balance"),
        qty: 1,
        price: Number(shift.opening_cash || 0),
        barber: "",
      },
      {
        name: t("shift_sidebar.report.cash_sales"),
        qty: 1,
        price: Number(stats.cash_sales || 0),
        barber: "",
      },
      {
        name: t("shift_sidebar.report.card_sales"),
        qty: 1,
        price: Number(stats.card_sales || 0),
        barber: "",
      },
      {
        name: t("shift_sidebar.report.split_sales"),
        qty: 1,
        price: Number(stats.split_sales || 0),
        barber: "",
      },
      {
        name: t("shift_sidebar.report.discounts_total"),
        qty: 1,
        price: Number(shift.discount_total || 0),
        barber: "",
      },
      {
        name: t("shift_sidebar.report.expenses_total"),
        qty: 1,
        price: Number(stats.total_expenses || 0),
        barber: "",
      },
    ],
    subtotal: Number(shift.total_sales || 0),
    discount: Number(shift.discount_total || 0),
    total: Number(shift.expected_closing_cash || 0),
    // Shop identity comes from the owner's business settings (same source
    // the invoice PDF uses), not a hardcoded brand string.
    shopName: `${String(businessSettings?.salon_name || t("receipt.default_shop")).trim()} - ${t("shift_sidebar.report.title")}`,
    shopPhone: businessSettings?.shop_phone || "",
    shopAddress: businessSettings?.shop_address || "",
    footer: t("shift_sidebar.report.footer", {
      year: new Date().getFullYear(),
    }),
    qrDataUrl: "",
    widthMm: 80,
  };

  try {
    await printReceiptNative(receiptData as never);
    toast.success(t("shift_sidebar.toasts.report_sent"));
  } catch (error) {
    console.error("Shift report print error:", error);
    toast.error(t("shift_sidebar.toasts.report_print_failed"));
    // Fallback to browser print. The document is generated in the active UI
    // language rather than a hardcoded Arabic page. Every database-sourced
    // value goes through escapeHtml: this window is same-origin with the till.
    const lang = escapeHtml(locale.split("-")[0]);
    const reportHtml = `
        <html lang="${lang}">
          <head>
            <meta charset="UTF-8">
            <style>
              /* No @import from fonts.googleapis.com: the fallback print window
                 must work offline, and Cairo may not even be installed locally —
                 the Arabic-capable system font stack renders it either way. */
              body { font-family: 'Cairo', 'Segoe UI', Tahoma, Arial, sans-serif; padding: 30px; color: #1f2937; background: #fff; line-height: 1.5; }
              .header { text-align: center; border-bottom: 3px solid #D4AF37; padding-bottom: 15px; margin-bottom: 25px; }
              .header h1 { margin: 0; font-size: 26px; font-weight: 900; color: #111827; }
              .header-meta { font-size: 14px; color: #4b5563; margin-top: 8px; font-weight: 700; }

              .section-title { font-size: 12px; font-weight: 900; color: #D4AF37; text-transform: uppercase; margin: 30px 0 15px; border-bottom: 1px solid #f3f4f6; padding-bottom: 5px; }

              .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 15px; }
              .item { padding: 15px; border: 1px solid #e5e7eb; border-radius: 16px; background: #f9fafb; }
              .label { font-size: 11px; color: #6b7280; font-weight: 900; margin-bottom: 4px; }
              .value { font-size: 18px; font-weight: 900; color: #111827; }

              .stats-table { width: 100%; border-collapse: collapse; margin-top: 10px; }
              .stats-table td { padding: 12px; border-bottom: 1px solid #f3f4f6; font-size: 14px; font-weight: 700; }
              .stats-table td:last-child { text-align: left; font-weight: 900; }

              .footer { text-align: center; margin-top: 50px; font-size: 11px; color: #9ca3af; border-top: 1px dashed #e5e7eb; padding-top: 20px; }
              @media print { body { padding: 0; } }
            </style>
          </head>
          <body>
            <div class="header">
              <h1>${escapeHtml(t("shift_sidebar.report.close_title"))}</h1>
              <div class="header-meta">${escapeHtml(t("shift_sidebar.report.staff_line", { name: stats.cashier_name || "—" }))}</div>
              <div class="header-meta">${escapeHtml(t("shift_sidebar.report.shift_no_line", { id: shift.id, date: new Date().toLocaleString(locale) }))}</div>
            </div>

            <div class="section-title">${escapeHtml(t("shift_sidebar.report.cash_summary_title"))}</div>
            <div class="grid">
              <div class="item">
                <div class="label">${escapeHtml(t("shift_sidebar.report.opening_balance"))}</div>
                <div class="value">${escapeHtml(formatCurrency(shift.opening_cash || 0))}</div>
              </div>
              <div class="item">
                <div class="label">${escapeHtml(t("shift_sidebar.report.cash_sales"))}</div>
                <div class="value" style="color: #059669">${escapeHtml(formatCurrency(stats.cash_sales || 0))}</div>
              </div>
              <div class="item" style="grid-column: span 2; background: #f3f4f6; border: 2px solid #D4AF37;">
                <div class="label">${escapeHtml(t("shift_sidebar.report.expected_drawer"))}</div>
                <div class="value" style="font-size: 24px;">${escapeHtml(formatCurrency(shift.expected_closing_cash || 0))}</div>
              </div>
              <div class="item" style="grid-column: span 2; background: #fff; border: 2px solid #111827;">
                <div class="label">${escapeHtml(t("shift_sidebar.report.counted_drawer"))}</div>
                <div class="value" style="font-size: 24px;">${escapeHtml(formatCurrency(shift.actual_closing_cash || 0))}</div>
              </div>
            </div>

            <div class="section-title">${escapeHtml(t("shift_sidebar.report.operations_title"))}</div>
            <table class="stats-table">
              <tr><td>${escapeHtml(t("shift_sidebar.report.all_sales"))}</td><td>${escapeHtml(formatCurrency(shift.total_sales || 0))}</td></tr>
              <tr><td>${escapeHtml(t("shift_sidebar.report.card_sales"))}</td><td>${escapeHtml(formatCurrency(stats.card_sales || 0))}</td></tr>
              <tr><td>${escapeHtml(t("shift_sidebar.report.split_sales"))}</td><td>${escapeHtml(formatCurrency(stats.split_sales || 0))}</td></tr>
              <tr><td>${escapeHtml(t("shift_sidebar.report.discounts_total"))}</td><td style="color: #dc2626">${escapeHtml(formatCurrency(shift.discount_total || 0))}</td></tr>
              <tr><td>${escapeHtml(t("shift_sidebar.report.services_count"))}</td><td>${escapeHtml(stats.service_count || 0)}</td></tr>
              <tr><td>${escapeHtml(t("shift_sidebar.report.products_count"))}</td><td>${escapeHtml(stats.product_count || 0)}</td></tr>
              <tr><td>${escapeHtml(t("shift_sidebar.report.expenses_during_shift"))}</td><td style="color: #dc2626">${escapeHtml(formatCurrency(stats.total_expenses || 0))}</td></tr>
            </table>

            <div class="footer">
              ${escapeHtml(t("shift_sidebar.report.footer", { year: new Date().getFullYear() }))}
              <br/>${escapeHtml(t("shift_sidebar.report.auto_generated", { name: stats.cashier_name || t("shift_sidebar.report.system_fallback") }))}
            </div>
          </body>
        </html>
      `;
    const win = window.open("", "_blank", "width=800,height=600");
    if (!win) {
      toast.error(t("shift_sidebar.toasts.report_print_failed"));
      return;
    }
    win.document.write(reportHtml);
    win.document.close();
    // Print explicitly from the opener instead of an inline <script> in the
    // generated document: the CSP (and the Electron file:// origin) can block
    // inline script, which left the fallback window silently unprinted.
    win.focus();
    win.print();
  }
}
