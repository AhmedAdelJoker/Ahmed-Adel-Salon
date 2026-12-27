import type { SetStateAction } from "react";
import {
  Ban,
  CreditCard,
  FileDown,
  Percent,
  Printer,
  Receipt,
  RotateCcw,
  ShieldCheck,
  User,
  Wallet,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/core/utils";
import { currencyLabel, getCurrency } from "@/lib/core/currency";
import {
  PAYMENT_METHOD_VALUES,
  formatCurrency,
  formatDate,
  invoiceBarber,
  invoiceCreatedAt,
  invoiceCustomer,
  invoiceDiscount,
  invoiceIsClosed,
  invoiceNo,
  invoicePaymentLabel,
  invoicePaymentRows,
  invoiceReturnableAmount,
  invoiceSubtotal,
  invoiceTaxAmount,
  invoiceTaxRate,
  invoiceTotal,
  itemName,
  itemQty,
  itemTotal,
  itemUnitPrice,
  moneyIsPositive,
  moneyToCents,
  centsToMoney,
  paymentMethodLabel,
  returnQuantitiesToLines,
  rowsFromInvoice,
  validatePartialReturn,
  type InvoiceRecord,
  type InvoiceReturnSummary,
} from "@/features/invoices";

const ADJUSTMENT_PAYMENTS = PAYMENT_METHOD_VALUES.filter((value) =>
  ["cash", "card", "wallet", "bank_transfer"].includes(value),
);

export interface AdjustmentDialogState {
  open: boolean;
  invoice: InvoiceRecord | null;
  type: string;
  reason: string;
  new_value: string;
  notes: string;
  /** Item id -> quantity for a partial return. */
  return_quantities: Record<string, number>;
}

export interface InvoiceDetailsDialogProps {
  selectedInvoice: InvoiceRecord | null;
  onClose: () => void;
  onPrintSelected: () => void;
  onOpenPdfSelected?: () => void;
}

export function InvoiceDetailsDialog({
  selectedInvoice,
  onClose,
  onPrintSelected,
  onOpenPdfSelected,
}: InvoiceDetailsDialogProps) {
  const { t } = useTranslation("invoices");
  const closed = invoiceIsClosed(selectedInvoice);
  const items = selectedInvoice ? rowsFromInvoice(selectedInvoice) : [];
  const discount = selectedInvoice ? invoiceDiscount(selectedInvoice) : "0.00";
  const subtotal = selectedInvoice ? invoiceSubtotal(selectedInvoice) : "0.00";
  const taxAmount = selectedInvoice ? invoiceTaxAmount(selectedInvoice) : "0.00";
  const taxRate = selectedInvoice ? invoiceTaxRate(selectedInvoice) : 0;
  const paymentRows = selectedInvoice ? invoicePaymentRows(selectedInvoice) : [];
  const hasPaymentSplit =
    paymentRows.length > 0 &&
    (new Set(paymentRows.map((row) => String(row?.payment_method || ""))).size > 1 ||
      paymentRows.length > 1);

  return (
    <Dialog
      open={Boolean(selectedInvoice)}
      onOpenChange={(open) => !open && onClose()}
    >
      <DialogContent className="max-w-lg p-0 sm:max-w-xl">
        <div className="border-b border-dashed border-line p-5 sm:p-6">
          <DialogHeader className="text-start">
            <div className="mb-3 flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-accent-soft text-accent">
                  <Receipt size={20} />
                </div>
                <div className="min-w-0">
                  <DialogTitle className="text-base font-black sm:text-lg">
                    <span dir="ltr" className="whitespace-nowrap font-mono tracking-tight">
                      {selectedInvoice ? invoiceNo(selectedInvoice) : "—"}
                    </span>
                  </DialogTitle>
                  <DialogDescription className="mt-0.5 text-[10px] font-bold text-content-secondary">
                    {selectedInvoice
                      ? formatDate(invoiceCreatedAt(selectedInvoice))
                      : ""}
                  </DialogDescription>
                </div>
              </div>
              <Badge variant={closed ? "danger" : "success"} size="sm">
                {closed ? t("details.closedBadge") : t("details.completedBadge")}
              </Badge>
            </div>
          </DialogHeader>

          <div className="mt-5 rounded-2xl bg-accent-soft/70 p-4 text-center">
            <p className="text-[9px] font-black uppercase tracking-[0.2em] text-accent">
              {t("details.total")}
            </p>
            <p className="mt-1 text-3xl font-black tabular-nums text-accent">
              {selectedInvoice ? formatCurrency(invoiceTotal(selectedInvoice)) : "—"}
            </p>
            {moneyIsPositive(discount) && (
              <p className="mt-1 text-[10px] font-bold text-content-secondary">
                {t("details.beforeDiscount", {
                  subtotal: formatCurrency(subtotal),
                  discount: formatCurrency(discount),
                })}
              </p>
            )}
          </div>
        </div>

        {selectedInvoice && (
          <div className="max-h-[52vh] overflow-y-auto p-5 sm:p-6">
            <div className="grid grid-cols-2 gap-2">
              <InfoCell
                icon={<User size={13} />}
                label={t("details.customer")}
                value={invoiceCustomer(selectedInvoice)}
              />
              <InfoCell
                icon={<User size={13} />}
                label={t("details.barber")}
                value={invoiceBarber(selectedInvoice)}
              />
              <InfoCell
                icon={<Wallet size={13} />}
                label={t("details.paymentMethod")}
                value={invoicePaymentLabel(selectedInvoice)}
              />
              <InfoCell
                icon={<Percent size={13} />}
                label={t("details.itemsCount")}
                value={t("details.itemsCountText", { count: items.length })}
              />
            </div>

            {(moneyIsPositive(discount) || moneyIsPositive(taxAmount)) && (
              <div className="mt-4 space-y-1 rounded-2xl border border-line/60 bg-sunken/40 p-3 text-[10px] font-bold text-content-secondary">
                {moneyIsPositive(discount) && (
                  <div className="flex items-center justify-between">
                    <span>{t("details.discount")}</span>
                    <span className="tabular-nums text-content">-{formatCurrency(discount)}</span>
                  </div>
                )}
                {moneyIsPositive(taxAmount) && (
                  <div className="flex items-center justify-between">
                    <span>{taxRate > 0 ? t("details.taxRateLabel", { rate: taxRate }) : t("details.tax")}</span>
                    <span className="tabular-nums text-content">{formatCurrency(taxAmount)}</span>
                  </div>
                )}
              </div>
            )}

            {hasPaymentSplit && (
              <div className="mt-4">
                <p className="mb-1.5 text-[10px] font-black text-content-secondary">
                  {t("details.paymentBreakdown")}
                </p>
                <div className="divide-y divide-border/60 rounded-2xl border border-line/60">
                  {paymentRows.map((row, index) => (
                    <div
                      key={index}
                      className="flex items-center justify-between gap-3 px-3.5 py-2 text-[11px] font-bold"
                    >
                      <span className="text-content">{paymentMethodLabel(row?.payment_method)}</span>
                      <span className="tabular-nums text-accent">
                        {formatCurrency(row?.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="mt-5">
              <div className="mb-2 flex items-center justify-between">
                <p className="text-[10px] font-black text-content-secondary">
                  {t("details.itemsTitle")}
                </p>
                <Badge size="sm" variant="secondary">
                  {t("details.itemsCountText", { count: items.length })}
                </Badge>
              </div>
              <div className="divide-y divide-dashed divide-border/70 rounded-2xl border border-line/60">
                {items.length === 0 && (
                  <p className="p-4 text-center text-xs font-bold text-content-secondary">
                    {t("details.noItems")}
                  </p>
                )}
                {items.map((item, index) => (
                  <div
                    key={item.id ?? index}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-black text-content">
                        {itemName(item)}
                      </p>
                      <p className="mt-0.5 text-[10px] font-bold text-content-secondary">
                        {itemQty(item)} × {formatCurrency(itemUnitPrice(item))}
                      </p>
                    </div>
                    <p className="shrink-0 text-xs font-black tabular-nums text-content">
                      {formatCurrency(itemTotal(item))}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        <DialogFooter className="gap-2 border-t border-dashed border-line p-4 sm:p-5">
          <Button
            variant="ghost"
            onClick={onClose}
            className="h-10 rounded-xl px-4"
          >
            {t("details.close")}
          </Button>
          {onOpenPdfSelected && (
            <Button
              variant="outline"
              onClick={onOpenPdfSelected}
              className="h-10 rounded-xl px-4"
            >
              <FileDown size={14} className="ms-1.5" /> {t("details.pdf")}
            </Button>
          )}
          <Button
            onClick={onPrintSelected}
            className="h-10 rounded-xl px-5 premium-button"
          >
            <Printer size={14} className="ms-1.5" /> {t("details.printReceipt")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function InfoCell({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-xl border border-line/60 bg-sunken/50 p-2.5">
      <p className="flex items-center gap-1 text-[9px] font-bold text-content-secondary">
        {icon} {label}
      </p>
      <p className="mt-1 truncate text-xs font-black text-content">{value}</p>
    </div>
  );
}

export interface AdjustmentRequestDialogProps {
  adjustmentDialog: AdjustmentDialogState;
  onAdjustmentDialogChange: (
    updater: SetStateAction<AdjustmentDialogState>,
  ) => void;
  adjustmentSubmitting: boolean;
  onSubmit: () => void;
  /** Server-side per-line return eligibility, loaded when the return type opens. */
  returnSummary?: InvoiceReturnSummary | null;
  returnSummaryLoading?: boolean;
  returnSummaryError?: string | null;
}

const ADJUSTMENT_TYPES = [
  { value: "discount", labelKey: "discount", descriptionKey: "discountDesc", icon: Percent },
  { value: "payment_method", labelKey: "paymentMethod", descriptionKey: "paymentMethodDesc", icon: CreditCard },
  { value: "void", labelKey: "void", descriptionKey: "voidDesc", icon: Ban },
  { value: "partial_return", labelKey: "partialReturn", descriptionKey: "partialReturnDesc", icon: RotateCcw },
];

export function AdjustmentRequestDialog({
  adjustmentDialog,
  onAdjustmentDialogChange,
  adjustmentSubmitting,
  onSubmit,
  returnSummary,
  returnSummaryLoading = false,
  returnSummaryError,
}: AdjustmentRequestDialogProps) {
  const { t } = useTranslation("invoices");
  const invoice = adjustmentDialog.invoice;
  const type = adjustmentDialog.type;
  const paymentValue = String(adjustmentDialog.new_value || "");
  const discountCents = moneyToCents(adjustmentDialog.new_value);
  const subtotal = invoice ? invoiceSubtotal(invoice) : "0.00";
  const subtotalCents = moneyToCents(subtotal) ?? 0;
  const currencySuffix = currencyLabel(getCurrency());

  const returnableItems = invoice
    ? rowsFromInvoice(invoice).filter(
        (item) => item.id !== undefined && item.id !== null,
      )
    : [];
  const summaryLines = new Map(
    (returnSummary?.lines ?? []).map(
      (line) => [String(line.invoice_item_id), line] as const,
    ),
  );
  const requestedReturnLines = returnQuantitiesToLines(
    adjustmentDialog.return_quantities,
  );
  const returnCheck = validatePartialReturn(
    invoice,
    requestedReturnLines,
    returnSummary,
  );
  // Wait for the summary before allowing a return submit: without it the
  // per-line cap is only the original quantity and the request would be built
  // on a number the server may reject. A failed summary falls back to the
  // invoice's own refundable balance, and the server re-checks anyway.
  const invalidReturn =
    type === "partial_return" &&
    (returnSummaryLoading || returnCheck.issue !== null);

  const invalidDiscount =
    type === "discount" &&
    (!adjustmentDialog.new_value ||
      discountCents === null ||
      discountCents < 0 ||
      discountCents > subtotalCents);
  const invalidPayment = type === "payment_method" && !paymentValue;
  const canSubmit =
    Boolean(adjustmentDialog.reason.trim()) &&
    !invalidDiscount &&
    !invalidPayment &&
    !invalidReturn &&
    !adjustmentSubmitting;

  const returnIssueMessage = (() => {
    if (type !== "partial_return") return null;
    switch (returnCheck.issue) {
      case "lineQuantity":
        return t("adjustment.returnQtyExceeds");
      case "nothingToReturn":
        return t("adjustment.returnNothing");
      case "exceedsReturnable":
        return t("adjustment.returnAmountExceeds", {
          refund: formatCurrency(returnCheck.refundTotal),
          max: formatCurrency(returnCheck.returnable),
        });
      default:
        return null;
    }
  })();

  return (
    <Dialog
      open={adjustmentDialog.open}
      onOpenChange={(open) => onAdjustmentDialogChange((prev) => ({ ...prev, open }))}
    >
      <DialogContent className="max-h-[92dvh] max-w-md overflow-y-auto">
        <DialogHeader>
          <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-warning-soft text-warning">
            <ShieldCheck size={20} />
          </div>
          <DialogTitle className="text-center text-lg font-black">
            {t("adjustment.title")}
          </DialogTitle>
          <DialogDescription className="text-center text-[10px] font-bold text-content-secondary">
            {t("adjustment.subtitle")}
          </DialogDescription>
        </DialogHeader>

        {invoice && (
          <div className="flex items-center justify-between rounded-xl bg-sunken/70 px-3 py-2 text-[11px] font-bold">
            <span dir="ltr" className="font-mono text-content">
              {invoiceNo(invoice)}
            </span>
            <span className="text-accent">{formatCurrency(invoiceTotal(invoice))}</span>
          </div>
        )}

        <div className="space-y-4">
          <div>
            <label className="mb-1.5 block text-[10px] font-black text-content-secondary">
              {t("adjustment.typeLabel")}
            </label>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
              {ADJUSTMENT_TYPES.map((option) => {
                const Icon = option.icon;
                const active = type === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() =>
                      onAdjustmentDialogChange((prev) => ({
                        ...prev,
                        type: option.value,
                        new_value: "",
                      }))
                    }
                    className={cn(
                      "rounded-xl border p-2.5 text-center transition-all",
                      active
                        ? "border-accent bg-accent-soft text-accent shadow-sm"
                        : "border-line bg-raised text-content-secondary hover:border-accent/40 hover:text-content",
                    )}
                    aria-pressed={active}
                    aria-label={t(`adjustment.${option.labelKey}`)}
                  >
                    <Icon size={16} className="mx-auto" />
                    <span className="mt-1 block text-[10px] font-black">
                      {t(`adjustment.${option.labelKey}`)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {type === "discount" && (
            <div>
              <label className="mb-1.5 block text-[10px] font-black text-content-secondary">
                {t("adjustment.newDiscountValue")}
              </label>
              <div className="relative">
                <Input
                  type="number"
                  min={0}
                  step="0.01"
                  inputMode="decimal"
                  value={adjustmentDialog.new_value}
                  onChange={(event) =>
                    onAdjustmentDialogChange((prev) => ({
                      ...prev,
                      new_value: event.target.value,
                    }))
                  }
                  placeholder="0.00"
                  className="h-10 pe-14 text-center font-black tabular-nums"
                />
                <span className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-[10px] font-bold text-content-secondary">
                  {currencySuffix}
                </span>
              </div>
              <p className="mt-1 text-[9px] font-bold text-content-secondary">
                {t("adjustment.currentDiscountMax", {
                  current: formatCurrency(invoiceDiscount(invoice)),
                  max: formatCurrency(subtotal),
                })}
              </p>
              {invalidDiscount && adjustmentDialog.new_value !== "" && (
                <p className="mt-1 text-[9px] font-bold text-danger">
                  {t("adjustment.discountRangeError", {
                    max: formatCurrency(subtotal),
                  })}
                </p>
              )}
            </div>
          )}

          {type === "payment_method" && (
            <div>
              <label className="mb-1.5 block text-[10px] font-black text-content-secondary">
                {t("adjustment.correctPaymentMethod")}
              </label>
              <Select
                value={paymentValue}
                onValueChange={(value) =>
                  onAdjustmentDialogChange((prev) => ({
                    ...prev,
                    new_value: value,
                  }))
                }
              >
                <SelectTrigger
                  className="h-10 rounded-xl font-bold"
                  aria-label={t("adjustment.paymentMethod")}
                >
                  <SelectValue placeholder={t("adjustment.choosePaymentMethod")} />
                </SelectTrigger>
                <SelectContent>
                  {ADJUSTMENT_PAYMENTS.map((method) => (
                    <SelectItem key={method} value={method}>
                      {paymentMethodLabel(method)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="mt-1 text-[9px] font-bold text-content-secondary">
                {t("adjustment.currentPaymentMethod", {
                  method: invoicePaymentLabel(invoice),
                })}
              </p>
            </div>
          )}

          {type === "void" && (
            <div className="rounded-xl border border-danger/20 bg-danger-soft p-3 text-[10px] font-bold leading-relaxed text-danger">
              {t("adjustment.voidWarning")}
            </div>
          )}

          {type === "partial_return" && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-sunken/70 px-3 py-2 text-[10px] font-bold">
                <span className="text-content">
                  {t("adjustment.returnableAmount", {
                    amount: formatCurrency(returnCheck.returnable),
                  })}
                </span>
                {returnSummary &&
                  returnSummary.refunded_amount !== undefined && (
                    <span className="text-content-secondary">
                      {t("adjustment.returnPaidRefunded", {
                        paid: formatCurrency(returnSummary.paid_amount),
                        refunded: formatCurrency(returnSummary.refunded_amount),
                      })}
                    </span>
                  )}
              </div>

              {returnSummary?.has_pending_request && (
                <div className="rounded-xl border border-warning/30 bg-warning-soft p-2.5 text-[10px] font-bold text-warning">
                  {t("adjustment.returnPendingRequest")}
                </div>
              )}

              {returnSummaryLoading && (
                <p className="text-[10px] font-bold text-content-secondary" role="status">
                  {t("adjustment.returnSummaryLoading")}
                </p>
              )}
              {returnSummaryError && !returnSummaryLoading && (
                <p className="text-[10px] font-bold text-danger">
                  {returnSummaryError}
                </p>
              )}

              <div>
                <p className="mb-1.5 text-[10px] font-black text-content-secondary">
                  {t("adjustment.returnLinesTitle")}
                </p>
                <div className="divide-y divide-border/60 rounded-xl border border-line/60">
                  {returnableItems.length === 0 && (
                    <p className="p-3 text-center text-[10px] font-bold text-content-secondary">
                      {t("details.noItems")}
                    </p>
                  )}
                  {returnableItems.map((item) => {
                    const key = String(item.id);
                    const summaryLine = summaryLines.get(key);
                    const original = summaryLine?.quantity ?? itemQty(item);
                    const returned = summaryLine?.returned_quantity ?? 0;
                    const remaining =
                      summaryLine?.remaining_quantity ??
                      Math.max(original - returned, 0);
                    const value =
                      adjustmentDialog.return_quantities?.[key] ?? 0;
                    return (
                      <div
                        key={key}
                        className="flex items-center justify-between gap-3 px-3 py-2"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-xs font-black text-content">
                            {itemName(item)}
                          </p>
                          <p className="mt-0.5 text-[9px] font-bold text-content-secondary">
                            {t("adjustment.returnLineMeta", {
                              quantity: original,
                              returned,
                              remaining,
                            })}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <span className="text-[10px] font-bold tabular-nums text-content-secondary">
                            {formatCurrency(itemUnitPrice(item))}
                          </span>
                          <Input
                            type="number"
                            min={0}
                            max={remaining}
                            step={1}
                            inputMode="numeric"
                            disabled={remaining <= 0}
                            aria-label={t("adjustment.returnQtyLabel", {
                              name: itemName(item),
                            })}
                            value={value > 0 ? value : ""}
                            placeholder="0"
                            onChange={(event) => {
                              const parsed = Math.max(
                                0,
                                Math.floor(Number(event.target.value) || 0),
                              );
                              onAdjustmentDialogChange((prev) => ({
                                ...prev,
                                return_quantities: {
                                  ...(prev.return_quantities ?? {}),
                                  [key]: parsed,
                                },
                              }));
                            }}
                            className="h-9 w-16 text-center font-black tabular-nums"
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
                {returnCheck.issue === "noLines" && (
                  <p className="mt-1 text-[9px] font-bold text-content-secondary">
                    {t("adjustment.returnNoLines")}
                  </p>
                )}
                {returnIssueMessage && (
                  <p className="mt-1 text-[9px] font-bold text-danger">
                    {returnIssueMessage}
                  </p>
                )}
              </div>

              <div className="rounded-xl border border-accent/25 bg-accent-soft/60 p-3 text-[11px] font-bold">
                <div className="flex items-center justify-between">
                  <span className="text-content-secondary">
                    {t("adjustment.returnRefundPreview")}
                  </span>
                  <span className="tabular-nums text-accent">
                    {formatCurrency(returnCheck.refundTotal)}
                  </span>
                </div>
                <div className="mt-1 flex items-center justify-between">
                  <span className="text-content-secondary">
                    {t("adjustment.returnRemainingAfter", {
                      amount: formatCurrency(
                        centsToMoney(
                          Math.max(moneyToCents(returnCheck.remainingAfter) ?? 0, 0),
                        ),
                      ),
                    })}
                  </span>
                </div>
              </div>

              <p className="text-[9px] font-bold leading-relaxed text-content-secondary">
                {t("adjustment.returnServerNote")}
              </p>
            </div>
          )}

          <div>
            <label className="mb-1.5 block text-[10px] font-black text-content-secondary">
              {t("adjustment.reasonLabel")} <span className="text-danger">*</span>
            </label>
            <textarea
              className="min-h-[76px] w-full rounded-xl border border-line bg-sunken p-3 text-sm font-bold transition-all placeholder:text-content-secondary/40 focus:outline-none focus:ring-4 focus:ring-accent/10"
              placeholder={t("adjustment.reasonPlaceholder")}
              value={adjustmentDialog.reason}
              onChange={(event) =>
                onAdjustmentDialogChange((prev) => ({
                  ...prev,
                  reason: event.target.value,
                }))
              }
            />
          </div>

          <div>
            <label className="mb-1.5 block text-[10px] font-black text-content-secondary">
              {t("adjustment.notesLabel")}
            </label>
            <Input
              value={adjustmentDialog.notes}
              onChange={(event) =>
                onAdjustmentDialogChange((prev) => ({
                  ...prev,
                  notes: event.target.value,
                }))
              }
              placeholder={t("adjustment.notesPlaceholder")}
              className="h-10"
            />
          </div>
        </div>

        <DialogFooter className="gap-2 pt-2">
          <Button
            variant="ghost"
            onClick={() =>
              onAdjustmentDialogChange((prev) => ({ ...prev, open: false }))
            }
            className="h-10 rounded-xl"
          >
            {t("adjustment.cancel")}
          </Button>
          <Button
            variant="warning"
            loading={adjustmentSubmitting}
            disabled={!canSubmit}
            onClick={onSubmit}
            className="h-10 rounded-xl px-6 font-black"
          >
            {t("adjustment.submit")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
