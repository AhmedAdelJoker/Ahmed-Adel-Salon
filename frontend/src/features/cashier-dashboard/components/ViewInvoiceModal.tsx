import type { Dispatch, SetStateAction } from "react";
import { useTranslation } from "react-i18next";
import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatCurrency } from "@/lib/core/utils";
import type {
  InvoiceDialogState,
  TodayInvoice,
} from "@/features/cashier-dashboard/types";

export interface ViewInvoiceModalProps {
  viewInvoice: InvoiceDialogState;
  setViewInvoice: Dispatch<SetStateAction<InvoiceDialogState>>;
  onPrint: (invoice: TodayInvoice | null) => void;
}

/** Matches the receipt's instruments — the five a POS invoice can carry,
 * plus the split umbrella. Keys into `cashier.paymentMethods`. */
const PAYMENT_METHOD_KEYS: Record<string, string> = {
  cash: "cashier.paymentMethods.cash",
  card: "cashier.paymentMethods.card",
  wallet: "cashier.paymentMethods.wallet",
  bank_transfer: "cashier.paymentMethods.bank_transfer",
  split: "cashier.paymentMethods.split",
};

export function ViewInvoiceModal({
  viewInvoice,
  setViewInvoice,
  onPrint,
}: ViewInvoiceModalProps) {
  const { t } = useTranslation("dashboards");
  const paymentMethodKey =
    PAYMENT_METHOD_KEYS[
      String(viewInvoice.data?.payment_method || "").toLowerCase()
    ];
  return (
    <Dialog
      open={viewInvoice.open}
      onOpenChange={(open) => setViewInvoice({ open, data: null })}
    >
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="text-xl font-black">
            {t("cashier.invoiceDetails.title", {
              no: viewInvoice.data?.invoice_no || "---",
            })}
          </DialogTitle>
        </DialogHeader>
        {viewInvoice.data && (
          <div className="space-y-6">
            <div className="grid grid-cols-3 gap-4">
              <div className="rounded-xl bg-sunken p-4 border border-line">
                <p className="text-[11px] font-bold text-content-secondary mb-1">
                  {t("cashier.invoiceDetails.customer")}
                </p>
                <p className="font-black text-content">
                  {viewInvoice.data.customer_name ||
                    t("cashier.invoicesList.generalCustomer")}
                </p>
              </div>
              <div className="rounded-xl bg-sunken p-4 border border-line">
                <p className="text-[11px] font-bold text-content-secondary mb-1">
                  {t("cashier.invoiceDetails.paymentMethod")}
                </p>
                <p className="font-black text-content">
                  {paymentMethodKey
                    ? t(paymentMethodKey)
                    : viewInvoice.data.payment_method}
                </p>
              </div>
              <div className="rounded-xl bg-sunken p-4 border border-line">
                <p className="text-[11px] font-bold text-content-secondary mb-1">
                  {t("cashier.invoiceDetails.total")}
                </p>
                <p className="text-xl font-black text-accent tabular-nums">
                  {formatCurrency(viewInvoice.data.total_amount)}
                </p>
                {Number(viewInvoice.data.tax_amount || 0) > 0 && (
                  <p className="text-[11px] font-bold text-content-secondary mt-1 tabular-nums">
                    {t("cashier.invoiceDetails.includingTax", {
                      rate: Number(viewInvoice.data.tax_rate || 0),
                      amount: formatCurrency(viewInvoice.data.tax_amount),
                    })}
                  </p>
                )}
              </div>
            </div>
            <div className="space-y-3">
              <h4 className="text-[11px] font-black text-content-secondary uppercase tracking-[0.2em]">
                {t("cashier.invoiceDetails.items")}
              </h4>
              <div className="rounded-2xl border border-line overflow-hidden">
                <Table>
                  <TableHeader className="bg-sunken/30">
                    <TableRow>
                      <TableHead className="text-[11px]">{t("cashier.invoiceDetails.item")}</TableHead>
                      <TableHead className="text-[11px] text-center">
                        {t("cashier.invoiceDetails.quantity")}
                      </TableHead>
                      <TableHead className="text-[11px] text-left">
                        {t("cashier.invoiceDetails.price")}
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {viewInvoice.data.items?.map((item, idx) => (
                      <TableRow key={idx}>
                        <TableCell className="text-xs font-bold text-content">
                          {item.service_name}
                        </TableCell>
                        <TableCell className="text-center text-xs font-black tabular-nums">
                          {item.quantity}
                        </TableCell>
                        <TableCell className="text-left text-xs font-black text-content tabular-nums">
                          {formatCurrency(item.total_price)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </div>
          </div>
        )}
        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => setViewInvoice({ open: false, data: null })}
            className="h-11 rounded-xl px-6"
          >
            {t("cashier.invoiceDetails.close")}
          </Button>
          <Button
            onClick={() => onPrint(viewInvoice.data)}
            className="h-11 rounded-xl px-6 premium-button"
          >
            <Printer size={16} className="ms-2" /> {t("cashier.invoiceDetails.printReceipt")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
