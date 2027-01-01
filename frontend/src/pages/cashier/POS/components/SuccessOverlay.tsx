import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { usePOS } from "@/pages/cashier/POS/POSContext";
import { useSalon } from "@/context/SalonContext";
import { Button } from "@/components/ui/button";
import { formatCurrency, cn } from "@/lib/core/utils";
import { useIntlLocale } from "@/hooks/useAppLocale";
import { printThermalReceipt } from "@/lib/print/receipt";
import { printReceiptNative } from "@/lib/print/thermal";
import {
  Printer,
  CheckCircle2,
  User,
  Zap,
  ArrowRight,
  ShoppingBag,
  Loader2,
  AlertTriangle,
} from "lucide-react";
import { toast } from "react-hot-toast";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

/**
 * Post-sale success dialog.
 *
 * A real Radix Dialog now (focus trap, Escape/Esc-to-next-customer, focus
 * return to the till) instead of a hand-rolled fixed overlay, and every
 * surface resolves through Royal OS semantic tokens — no raw slate/indigo
 * utilities, so accent/dark-mode switching re-themes it like every other
 * ERP surface. Printing logic is unchanged.
 */
const SuccessOverlay = () => {
  const { t } = useTranslation("pos");
  const locale = useIntlLocale();
  const {
    lastInvoice,
    setLastInvoice,
    completedCustomerName,
    completedBarberName,
    resetPOS,
  } = usePOS();
  const { settings } = useSalon();
  const [printing, setPrinting] = useState(false);
  const [printMethod, setPrintMethod] = useState<"browser" | "native">("browser");

  const [nativePrinterError, setNativePrinterError] = useState<string | null>(null);
  const autoPrintedRef = useRef<string | null>(null);

  const printPrefs = (settings?.print_settings ?? settings?.printSettings ?? {}) as Record<
    string,
    unknown
  >;
  const paperWidth = Number(printPrefs.paper_width ?? printPrefs.paperWidth) === 58 ? 58 : 80;
  const autoPrint = Boolean(printPrefs.auto_print ?? printPrefs.autoPrint ?? false);

  // Owner preference: print the receipt as soon as a sale completes. Track
  // the invoice id so re-renders cannot print twice.
  useEffect(() => {
    if (!lastInvoice || !autoPrint) return;
    const key = String(lastInvoice.invoice_id ?? lastInvoice.invoiceId ?? lastInvoice.id ?? "");
    if (!key || autoPrintedRef.current === key) return;
    autoPrintedRef.current = key;
    void printThermalReceipt(lastInvoice, settings).catch(() => {
      autoPrintedRef.current = null;
    });
  }, [lastInvoice, autoPrint, settings]);

  const buildReceiptData = (invoice: NonNullable<typeof lastInvoice>) => {
    const shopName = settings?.salon_name || settings?.salonName || t("receipt.default_shop");
    const shopPhone = settings?.shop_phone || settings?.shopPhone || "";
    const shopAddress = settings?.address || settings?.shopAddress || "";
    const footer =
      settings?.receipt_footer || settings?.receiptFooter || t("receipt.thank_you_default");
    const publicSlug = settings?.public_slug || "default-salon";

    const invoiceNo =
      invoice.invoice_no ||
      invoice.invoiceNo ||
      invoice.number ||
      invoice.invoice_id ||
      invoice.id ||
      "-";
    const customerName =
      invoice.customer_name ||
      invoice.customerName ||
      completedCustomerName ||
      t("receipt.walk_in_customer");
    const createdAtValue = invoice.created_at || invoice.createdAt;
    const createdAt = (createdAtValue ? new Date(createdAtValue) : new Date()).toLocaleString(
      locale,
      {
        dateStyle: "short",
        timeStyle: "short",
      },
    );
    const paymentMethod = (
      invoice.payment_method ||
      invoice.paymentMethod ||
      "cash"
    ).toLowerCase();

    const rows = Array.isArray(invoice.items)
      ? invoice.items
      : Array.isArray(invoice.invoice_items)
        ? invoice.invoice_items
        : [];

    const items = rows.map((item: Record<string, unknown>) => ({
      name:
        item.service_name ||
        item.serviceName ||
        item.product_name ||
        item.productName ||
        item.name ||
        t("receipt.item_fallback"),
      qty: Number(item.quantity || item.qty || 1),
      price: Number(
        item.total_price ||
          item.totalPrice ||
          item.unit_price ||
          item.price ||
          0,
      ),
      barber:
        item.barber_name ||
        item.barberName ||
        item.employee_name ||
        item.employeeName ||
        "",
    }));

    const taxAmount = Number(invoice.tax_amount || invoice.taxAmount || 0);
    const taxRate = Number(invoice.tax_rate || invoice.taxRate || 0);
    const pointsRedeemed = Number(invoice.points_redeemed || invoice.pointsRedeemed || 0);
    const redemptionDiscount = Number(
      invoice.redemption_discount_amount || invoice.redemptionDiscountAmount || 0,
    );
    const rawDiscount = Number(
      invoice.discount_amount || invoice.discountAmount || 0,
    );
    const discount = Math.max(0, rawDiscount - redemptionDiscount);
    const total = Number(invoice.total_amount || invoice.totalAmount || 0);
    // Mirrors receipt.ts: derive the pre-tax subtotal for legacy invoices
    // that never snapshotted one (total_amount is tax-inclusive now).
    const subtotal = Number(
      invoice.subtotal_amount ||
        invoice.subtotalAmount ||
        Math.max(0, total - rawDiscount - taxAmount) ||
        0,
    );

    // Generate QR code data URL for native printing
    const qrDataUrl = `https://salon-pro.com/${publicSlug}?invoice=${invoiceNo}`;

    return {
      invoiceId: invoice.invoice_id || invoice.invoiceId || invoice.id || "",
      invoiceNo,
      customerName,
      createdAt,
      paymentMethod,
      items,
      subtotal,
      discount,
      taxRate,
      taxAmount,
      pointsRedeemed,
      redemptionDiscount,
      total,
      shopName,
      shopPhone,
      shopAddress,
      footer,
      qrDataUrl,
      widthMm: paperWidth,
    };
  };

  const handlePrint = async () => {
    if (!lastInvoice) return;
    setPrinting(true);
    setNativePrinterError(null);

    try {
      const receiptData = buildReceiptData(lastInvoice);

      if (printMethod === "native") {
        await printReceiptNative(receiptData as never);
        toast.success(t("print_toasts.sent_native"));
      } else {
        await printThermalReceipt(lastInvoice, settings);
        toast.success(t("print_toasts.opened_window"));
      }
    } catch (error) {
      console.error("Print error:", error);

      const message = error instanceof Error ? error.message : String(error);
      setNativePrinterError(message);
      toast.error(t("print_toasts.failed", { msg: message }));
      // Fallback to browser print
      if (printMethod === "native") {
        try {
          await printThermalReceipt(lastInvoice, settings);
          toast.success(t("print_toasts.fallback_window"));
        } catch {
          toast.error(t("print_toasts.failed_completely"));
        }
      }
    } finally {
      setPrinting(false);
    }
  };

  const handleNextCustomer = () => {
    setLastInvoice(null);
    resetPOS();
  };

  const handleOpenChange = (open: boolean) => {
    // Escape / overlay click = done with this sale, same as the explicit
    // next-customer action — but never while a print is in flight.
    if (!open && !printing) handleNextCustomer();
  };

  return (
    <Dialog open={Boolean(lastInvoice)} onOpenChange={handleOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="max-h-[92dvh] w-[min(94vw,28rem)] overflow-y-auto border-line/60 bg-raised p-6 text-content shadow-premium sm:rounded-3xl"
      >
        {lastInvoice && (
          <div className="space-y-5 text-center">
            <DialogHeader className="border-0 bg-transparent p-0 text-center">
              <div className="mx-auto mb-4 flex h-20 w-20 items-center justify-center rounded-3xl bg-success text-white shadow-accent">
                <CheckCircle2 size={44} strokeWidth={2.5} aria-hidden="true" />
              </div>
              <DialogTitle className="text-2xl font-black tracking-tight text-content">
                {t("success.title")}
              </DialogTitle>
              <DialogDescription className="flex items-center justify-center gap-2 pt-1 text-sm font-bold text-content-secondary">
                <ShoppingBag size={14} aria-hidden="true" />
                {t("success.invoice_no", {
                  no: lastInvoice.invoice_no || lastInvoice.id,
                })}
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 rounded-2xl border border-line/60 bg-sunken/60 p-5">
              <div className="flex items-start justify-between gap-3 text-start">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-raised text-accent shadow-sm">
                    <User size={20} aria-hidden="true" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-label-sm font-black uppercase tracking-wide text-content-secondary">
                      {t("success.customer")}
                    </span>
                    <span className="block truncate text-sm font-black text-content">
                      {completedCustomerName || t("success.unknown_customer")}
                    </span>
                  </span>
                </div>
                <span className="shrink-0">
                  <span className="block text-label-sm font-black uppercase tracking-wide text-content-secondary">
                    {t("success.expert")}
                  </span>
                  <span className="block text-sm font-black text-accent">
                    {completedBarberName || t("success.expert")}
                  </span>
                </span>
              </div>

              <div className="border-t border-line/60 pt-4">
                <p className="mb-1 text-label-sm font-black uppercase tracking-widest text-content-secondary">
                  {t("success.collected")}
                </p>
                <p className="font-mono text-4xl font-black tabular-nums tracking-tight text-success sm:text-5xl">
                  {formatCurrency(lastInvoice.total_amount)}
                </p>
              </div>
            </div>

            {/* Print Method Selector */}
            <div className="space-y-3 rounded-2xl border border-line/60 bg-sunken/60 p-4">
              <p className="text-start text-label-sm font-black uppercase tracking-wide text-content-secondary">
                {t("success.print_method")}
              </p>
              <div className="flex gap-2" role="group" aria-label={t("success.print_method")}>
                <button
                  type="button"
                  aria-pressed={printMethod === "browser"}
                  onClick={() => setPrintMethod("browser")}
                  className={cn(
                    "touch-target flex flex-1 items-center justify-center gap-2 rounded-xl border px-3 py-3 text-sm font-black transition-colors",
                    printMethod === "browser"
                      ? "border-accent bg-accent text-primary-foreground shadow-sm"
                      : "border-line/60 bg-raised text-content-secondary hover:border-accent/40 hover:text-content",
                  )}
                >
                  <Printer size={18} aria-hidden="true" />
                  {t("success.browser")}
                </button>
                <button
                  type="button"
                  aria-pressed={printMethod === "native"}
                  onClick={() => setPrintMethod("native")}
                  className={cn(
                    "touch-target flex flex-1 items-center justify-center gap-2 rounded-xl border px-3 py-3 text-sm font-black transition-colors",
                    printMethod === "native"
                      ? "border-accent bg-accent text-primary-foreground shadow-sm"
                      : "border-line/60 bg-raised text-content-secondary hover:border-accent/40 hover:text-content",
                  )}
                >
                  <Zap size={18} fill="currentColor" aria-hidden="true" />
                  {t("success.native")}
                </button>
              </div>
              {nativePrinterError && (
                <div className="flex items-center gap-2 rounded-lg border border-danger-line bg-danger-bg p-2 text-start text-xs font-bold text-danger">
                  <AlertTriangle size={14} className="shrink-0" aria-hidden="true" />
                  <span>{nativePrinterError}</span>
                </div>
              )}
              <p className="text-center text-xs font-bold leading-relaxed text-content-secondary">
                {printMethod === "browser"
                  ? t("success.browser_hint")
                  : t("success.native_hint")}
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3">
              <Button
                size="lg"
                onClick={() => void handlePrint()}
                disabled={printing}
                className="touch-target h-14 rounded-2xl text-base font-black shadow-accent"
              >
                {printing ? (
                  <>
                    <Loader2 size={22} className="animate-spin" aria-hidden="true" />
                    {t("success.printing")}
                  </>
                ) : (
                  <>
                    <Printer size={22} aria-hidden="true" />
                    {t("success.print")}
                  </>
                )}
              </Button>
              <Button
                variant="ghost"
                onClick={handleNextCustomer}
                disabled={printing}
                className="touch-target h-12 rounded-2xl font-black text-content-secondary hover:bg-sunken hover:text-content"
              >
                {t("success.next_customer")}
                <ArrowRight
                  size={18}
                  className="ms-2 transition-transform rtl:rotate-180"
                  aria-hidden="true"
                />
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default SuccessOverlay;
