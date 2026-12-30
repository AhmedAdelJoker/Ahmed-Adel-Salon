import { AlertTriangle } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatCurrency } from "@/lib/core/utils";
import type { Transaction } from "@/types/cashbox";

/**
 * The void-transaction confirmation dialog.
 *
 * Fully controlled: the page owns `voidTx`/`voidReason`/`voidBusy` because
 * `confirmVoid` (a page handler) also closes the view dialog, and both tabs
 * open this dialog. The component only renders the form and reports intent.
 */
export function VoidTransactionDialog({
  open,
  onOpenChange,
  transaction,
  reason,
  onReasonChange,
  busy,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  transaction: Transaction | null;
  reason: string;
  onReasonChange: (value: string) => void;
  busy: boolean;
  onConfirm: () => void;
}) {
  const { t } = useTranslation("owner");
  const trimmedLength = reason.trim().length;
  const reasonInvalid = trimmedLength > 0 && trimmedLength < 3;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md rounded-2xl bg-raised p-0">
        <DialogHeader className="border-b border-line p-5 pb-4">
          <DialogTitle className="flex items-center gap-2 text-base font-black text-content">
            <AlertTriangle size={18} className="text-danger" aria-hidden />
            {t("cashbox.voidTitle")}
          </DialogTitle>
          <DialogDescription className="text-xs font-bold leading-relaxed text-content-secondary">
            {transaction ? `${transaction.transaction_no || `#${transaction.id}`} · ${formatCurrency(transaction.amount)}` : ""}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2 p-5">
          <Label htmlFor="cashbox-void-reason" className="text-xs font-black text-content">{t("cashbox.voidReasonLabel")}</Label>
          <textarea
            id="cashbox-void-reason"
            value={reason}
            onChange={(event) => onReasonChange(event.target.value)}
            placeholder={t("cashbox.voidReasonPh")}
            rows={3}
            autoFocus
            aria-invalid={reasonInvalid}
            aria-describedby="cashbox-void-reason-hint"
            className="w-full rounded-xl border border-line bg-sunken/40 px-3 py-2.5 text-sm font-bold text-content outline-none focus:border-accent"
          />
          <p id="cashbox-void-reason-hint" className={reasonInvalid ? "text-[11px] font-bold text-danger-content" : "text-[11px] font-bold text-content-tertiary"}>
            {t("cashbox.voidReasonCount", { count: trimmedLength })}
          </p>
        </div>
        <DialogFooter className="gap-2 border-t border-line bg-sunken/40 p-4">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy} className="h-11 flex-1 rounded-xl font-black">
            {t("cashbox.close")}
          </Button>
          <Button variant="danger" onClick={onConfirm} disabled={busy || trimmedLength < 3} className="h-11 flex-1 rounded-xl font-black">
            {t("cashbox.voidConfirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}