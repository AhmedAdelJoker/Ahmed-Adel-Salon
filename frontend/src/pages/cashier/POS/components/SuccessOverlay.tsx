import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { usePOS } from "@/pages/cashier/POS/POSContext";
import { useSalon } from "@/context/SalonContext";
import { Button } from "@/components/ui/button";
import { formatCurrency } from "@/lib/core/utils";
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
import { motion } from "framer-motion";
import confetti from "canvas-confetti";
import { toast } from "react-hot-toast";
import { AnimatePresence } from "framer-motion";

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
  const [printMethod, setPrintMethod] = useState("browser"); // "browser" | "native"
   
  const [nativePrinterError, setNativePrinterError] = useState<any>(null);
  const autoPrintedRef = useRef<string | null>(null);

  const printPrefs = (settings?.print_settings ?? settings?.printSettings ?? {}) as Record<string, any>;
  const paperWidth = Number(printPrefs.paper_width ?? printPrefs.paperWidth) === 58 ? 58 : 80;
  const autoPrint = printPrefs.auto_print ?? printPrefs.autoPrint ?? false;

  // Owner preference: print the receipt as soon as a sale completes. Track the
  // invoice id so re-renders (or the confetti effect) cannot print twice.
  useEffect(() => {
    if (!lastInvoice || !autoPrint) return;
    const key = String(lastInvoice.invoice_id ?? lastInvoice.invoiceId ?? lastInvoice.id ?? "");
    if (!key || autoPrintedRef.current === key) return;
    autoPrintedRef.current = key;
    void printThermalReceipt(lastInvoice, settings).catch(() => {
      autoPrintedRef.current = null;
    });
  }, [lastInvoice, autoPrint, settings]);

  useEffect(() => {
    if (lastInvoice) {
      confetti({
        particleCount: 150,
        spread: 70,
        origin: { y: 0.6 },
        colors: ["#6366f1", "#38bdf8", "#10b981"],
      });
    }
  }, [lastInvoice]);

  if (!lastInvoice) return null;

  const buildReceiptData = () => {
    const invoice = lastInvoice;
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
    const createdAt = new Date(
      invoice.created_at || invoice.createdAt || new Date(),
    ).toLocaleString(locale, {
      dateStyle: "short",
      timeStyle: "short",
    });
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

    const items = rows.map((item) => ({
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
    setPrinting(true);
    setNativePrinterError(null);

    try {
      const receiptData = buildReceiptData();

      if (printMethod === "native") {
        await printReceiptNative(receiptData as any);
        toast.success(t("print_toasts.sent_native"));
      } else {
        await printThermalReceipt(lastInvoice, settings);
        toast.success(t("print_toasts.opened_window"));
      }
    } catch (error) {
      console.error("Print error:", error);

      const apiErr = error as { message?: string };
      setNativePrinterError(apiErr.message as string);
      toast.error(t("print_toasts.failed", { msg: apiErr.message }));
      // Fallback to browser print
      if (printMethod === "native") {
        try {
          await printThermalReceipt(lastInvoice, settings);
          toast.success(t("print_toasts.fallback_window"));
        } catch (_fallbackError) {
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

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 bg-slate-900/60 backdrop-blur-md flex items-center justify-center z-[100] p-4"
      >
        <motion.div
          initial={{ scale: 0.9, y: 20, opacity: 0 }}
          animate={{ scale: 1, y: 0, opacity: 1 }}
          className="bg-white dark:bg-slate-900 p-8 rounded-[3rem] w-full max-w-md text-center shadow-2xl relative overflow-hidden border border-white/20"
        >
          {/* Decorative background elements */}
          <div className="absolute top-0 left-0 w-full h-32 bg-gradient-to-b from-success/10 to-transparent" />

          <div className="relative z-10 space-y-6">
            <div className="flex justify-center">
              <div className="h-24 w-24 rounded-[2rem] bg-success flex items-center justify-center text-white shadow-premium">
                <CheckCircle2 size={56} strokeWidth={2.5} />
              </div>
            </div>

            <div className="space-y-2">
              <h2 className="text-3xl font-black text-content tracking-tight">
                {t("success.title")}
              </h2>
              <p className="text-sm font-bold text-content-secondary flex items-center justify-center gap-2">
                <ShoppingBag size={14} />
                {t("success.invoice_no", {
                  no: lastInvoice.invoice_no || lastInvoice.id,
                })}
              </p>
            </div>

            <div className="p-6 rounded-[2.5rem] bg-slate-50 dark:bg-white/5 border border-slate-100 dark:border-white/10 space-y-4">
              <div className="flex justify-between items-center text-right">
                <div className="flex items-center gap-3">
                  <div className="h-10 w-10 rounded-xl bg-white dark:bg-slate-800 flex items-center justify-center text-accent shadow-sm">
                    <User size={20} />
                  </div>
                  <div>
                    <p className="text-[10px] font-black text-content-secondary uppercase">
                      {t("success.customer")}
                    </p>
                    <p className="text-sm font-black text-content">
                      {completedCustomerName || t("success.unknown_customer")}
                    </p>
                  </div>
                </div>
                <div className="text-left">
                  <p className="text-[10px] font-black text-content-secondary uppercase">
                    {t("success.expert")}
                  </p>
                  <p className="text-sm font-black text-accent">
                    {completedBarberName || t("success.expert")}
                  </p>
                </div>
              </div>

              <div className="pt-4 border-t border-slate-200 dark:border-white/10">
                <p className="text-[10px] font-black text-content-secondary uppercase tracking-[0.2em] mb-1">
                  {t("success.collected")}
                </p>
                <p className="text-5xl font-black text-success tabular-nums tracking-tighter">
                  {formatCurrency(lastInvoice.total_amount)}
                </p>
              </div>
            </div>

            {/* Print Method Selector */}
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-white/5 border border-slate-100 dark:border-white/10 space-y-3">
              <p className="text-[10px] font-black text-content-secondary text-right">
                {t("success.print_method")}
              </p>
              <div className="flex gap-2">
                <button
                  onClick={() => setPrintMethod("browser")}
                  className={`flex-1 h-12 rounded-xl font-black text-sm transition-all border-2 ${
                    printMethod === "browser"
                      ? "bg-accent text-white border-accent shadow-md"
                      : "bg-white dark:bg-white/5 text-content-secondary border-slate-200 dark:border-white/10 hover:border-accent/30"
                  }`}
                >
                  <span className="flex items-center justify-center gap-2">
                    <Printer size={18} />
                    {t("success.browser")}
                  </span>
                </button>
                <button
                  onClick={() => setPrintMethod("native")}
                  className={`flex-1 h-12 rounded-xl font-black text-sm transition-all border-2 ${
                    printMethod === "native"
                      ? "bg-indigo-600 text-white border-indigo-600 shadow-md"
                      : "bg-white dark:bg-white/5 text-content-secondary border-slate-200 dark:border-white/10 hover:border-accent/30"
                  }`}
                >
                  <span className="flex items-center justify-center gap-2">
                    <Zap size={18} fill="currentColor" />
                    {t("success.native")}
                  </span>
                </button>
              </div>
              {nativePrinterError && (
                <div className="flex items-center gap-2 p-2 rounded-lg bg-danger border border-danger-line text-danger text-[10px] font-bold">
                  <AlertTriangle size={14} />
                  <span>{nativePrinterError}</span>
                </div>
              )}
              <p className="text-[10px] font-bold text-slate-400 text-center">
                {printMethod === "browser"
                  ? t("success.browser_hint")
                  : t("success.native_hint")}
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3">
              <Button
                size="lg"
                onClick={handlePrint}
                disabled={printing}
                className="h-16 rounded-[1.75rem] font-black text-lg bg-indigo-600 text-white hover:bg-indigo-700 shadow-xl flex items-center justify-center gap-3 group transition-all disabled:opacity-50"
              >
                {printing ? (
                  <>
                    <Loader2 size={22} className="animate-spin" />
                    {t("success.printing")}
                  </>
                ) : (
                  <>
                    <Printer
                      size={22}
                      className="group-hover:rotate-12 transition-transform"
                    />
                    {t("success.print")}
                  </>
                )}
              </Button>
              <Button
                variant="ghost"
                onClick={handleNextCustomer}
                disabled={printing}
                className="h-14 rounded-[1.5rem] font-black text-content-secondary hover:text-content hover:bg-slate-100 group disabled:opacity-50"
              >
                {t("success.next_customer")}
                <ArrowRight
                  size={18}
                  className="me-2 group-hover:-translate-x-1 transition-transform rotate-180"
                />
              </Button>
            </div>
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
};

export default SuccessOverlay;
