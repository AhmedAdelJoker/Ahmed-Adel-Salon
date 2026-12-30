import type { Dispatch, SetStateAction } from "react";
import { ArrowDownCircle, ArrowUpCircle } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/core/utils";
import { currencyLabel } from "@/lib/core/currency";

/**
 * The deposit/withdraw (manual cash entry) dialog.
 *
 * Fully controlled and presentational: the page owns all nine state vars plus
 * `openCashModal` (which clears errors and rotates the idempotency key on
 * open) and `handleCreateCash` (which resets seven fields on success), because
 * moving that state here would need a reset-on-open effect — new logic, not a
 * cut-paste. The compound field handlers (value + clear that field's error)
 * live here verbatim, calling both setters.
 */
export function CashEntryDialog({
  open,
  onOpenChange,
  cashType,
  onCashTypeChange,
  cashAmount,
  onCashAmountChange,
  cashReason,
  onCashReasonChange,
  cashErrors,
  onCashErrorsChange,
  cashMethod,
  onCashMethodChange,
  cashRecipient,
  onCashRecipientChange,
  cashRef,
  onCashRefChange,
  isSubmitting,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  cashType: "in" | "out";
  onCashTypeChange: (value: "in" | "out") => void;
  cashAmount: string;
  onCashAmountChange: (value: string) => void;
  cashReason: string;
  onCashReasonChange: (value: string) => void;
  cashErrors: { amount?: string; reason?: string };
  onCashErrorsChange: Dispatch<SetStateAction<{ amount?: string; reason?: string }>>;
  cashMethod: string;
  onCashMethodChange: (value: string) => void;
  cashRecipient: string;
  onCashRecipientChange: (value: string) => void;
  cashRef: string;
  onCashRefChange: (value: string) => void;
  isSubmitting: boolean;
  onSubmit: () => void;
}) {
  const { t } = useTranslation("owner");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm overflow-hidden rounded-2xl bg-raised p-0">
        <div aria-hidden className={cn("h-1 w-full", cashType === "in" ? "bg-success" : "bg-danger")} />
        <DialogHeader className="p-5 pb-3 text-center">
          <div aria-hidden className={cn("mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-xl border", cashType === "in" ? "border-success-line bg-success-bg text-success-content" : "border-danger-line bg-danger-bg text-danger-content")}>
            {cashType === "in" ? <ArrowUpCircle size={20} /> : <ArrowDownCircle size={20} />}
          </div>
          <DialogTitle className="text-base font-black text-content">{cashType === "in" ? t("cashbox.depositTitle") : t("cashbox.withdrawTitle")}</DialogTitle>
          <DialogDescription className="text-xs text-content-secondary">{t("cashbox.moreDetails")}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 p-5 pt-2">
          <div className="flex rounded-xl border border-line bg-sunken p-1" role="group" aria-label={t("cashbox.badge")}>
            <button type="button" onClick={() => onCashTypeChange("in")} aria-pressed={cashType === "in"} className={cn("h-10 flex-1 rounded-lg text-xs font-bold transition-all", cashType === "in" ? "border border-success-line bg-success-bg text-success-content" : "text-content-secondary")}>
              {t("cashbox.deposit")}
            </button>
            <button type="button" onClick={() => onCashTypeChange("out")} aria-pressed={cashType === "out"} className={cn("h-10 flex-1 rounded-lg text-xs font-bold transition-all", cashType === "out" ? "border border-danger-line bg-danger-bg text-danger-content" : "text-content-secondary")}>
              {t("cashbox.withdraw")}
            </button>
          </div>
          <div>
            <Label htmlFor="cashbox-amount" className="mb-1 block text-xs font-black text-content-secondary">{t("cashbox.amount")}</Label>
            <div className="relative">
              <Input id="cashbox-amount" type="number" inputMode="decimal" min="0" step="0.01" value={cashAmount} onChange={(event) => { onCashAmountChange(event.target.value); onCashErrorsChange((previous) => ({ ...previous, amount: undefined })); }} placeholder="0.00" className="h-12 rounded-xl ps-12 pe-4 text-center font-mono text-xl font-bold tabular-nums" autoFocus aria-invalid={Boolean(cashErrors.amount)} aria-describedby={cashErrors.amount ? "cashbox-amount-error" : undefined} />
              <span aria-hidden className="absolute start-4 top-1/2 -translate-y-1/2 text-xs font-bold text-content-tertiary">{currencyLabel()}</span>
            </div>
            {cashErrors.amount ? (
              <p id="cashbox-amount-error" role="alert" className="mt-1 text-[11px] font-bold text-danger">{cashErrors.amount}</p>
            ) : null}
          </div>
          <div>
            <Label htmlFor="cashbox-method" className="mb-1 block text-xs font-black text-content-secondary">{t("cashbox.paymentMethodLabel")}</Label>
            <Select value={cashMethod} onValueChange={onCashMethodChange}>
              <SelectTrigger id="cashbox-method" className="h-11 rounded-xl text-xs font-bold"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="cash">{t("cashbox.cashDeposit")}</SelectItem>
                <SelectItem value="card">{t("cashbox.cardDigital")}</SelectItem>
                <SelectItem value="bank_transfer">{t("cashbox.bankTransfer")}</SelectItem>
                <SelectItem value="wallet">{t("cashbox.wallet")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label htmlFor="cashbox-recipient" className="mb-1 block text-xs font-black text-content-secondary">{t("cashbox.recipientLabel")} <span className="font-bold text-content-tertiary">({t("cashbox.optional")})</span></Label>
            <Input id="cashbox-recipient" value={cashRecipient} onChange={(event) => onCashRecipientChange(event.target.value)} placeholder={t("cashbox.recipientPlaceholder")} className="h-11 rounded-xl text-sm" />
          </div>
          <div>
            <Label htmlFor="cashbox-reference" className="mb-1 block text-xs font-black text-content-secondary">{t("cashbox.referenceLabel")} <span className="font-bold text-content-tertiary">({t("cashbox.optional")})</span></Label>
            <Input id="cashbox-reference" value={cashRef} onChange={(event) => onCashRefChange(event.target.value)} placeholder={t("cashbox.refPlaceholder")} className="h-11 rounded-xl text-sm" />
          </div>
          <div>
            <Label htmlFor="cashbox-reason" className="mb-1 block text-xs font-black text-content-secondary">{t("cashbox.reasonLabel")}</Label>
            <textarea id="cashbox-reason" value={cashReason} onChange={(event) => { onCashReasonChange(event.target.value); onCashErrorsChange((previous) => ({ ...previous, reason: undefined })); }} placeholder={t("cashbox.reasonPlaceholder")} className="h-20 w-full resize-none rounded-xl border border-line bg-sunken/60 p-3 text-sm text-content outline-none placeholder:text-content-tertiary focus-visible:ring-2 focus-visible:ring-accent/30" maxLength={300} aria-invalid={Boolean(cashErrors.reason)} aria-describedby={cashErrors.reason ? "cashbox-reason-error" : undefined} />
            {cashErrors.reason ? (
              <p id="cashbox-reason-error" role="alert" className="mt-1 text-[11px] font-bold text-danger">{cashErrors.reason}</p>
            ) : null}
          </div>
        </div>
        <DialogFooter className="flex gap-2 p-4 pt-0">
          <Button variant="outline" onClick={() => onOpenChange(false)} className="h-11 flex-1 rounded-xl text-xs">{t("cashbox.cancel")}</Button>
          <Button variant={cashType === "in" ? "success" : "danger"} onClick={onSubmit} disabled={!cashAmount || Number(cashAmount) <= 0 || cashReason.trim().length < 3 || isSubmitting} className={cn("h-11 flex-1 rounded-xl text-[12px] text-content-inverse", cashType === "in" ? "bg-success-content" : "bg-danger-content")}>
            {isSubmitting ? t("cashbox.submitting") : t("cashbox.confirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}