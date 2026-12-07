import type { Dispatch, SetStateAction } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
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
import { Input } from "@/components/ui/input";
import type {
  AdjustmentFormState,
  InvoiceDialogState,
} from "@/features/cashier-dashboard/types";

export interface AdjustmentRequestModalProps {
  adjInvoice: InvoiceDialogState;
  setAdjInvoice: Dispatch<SetStateAction<InvoiceDialogState>>;
  adjForm: AdjustmentFormState;
  setAdjForm: Dispatch<SetStateAction<AdjustmentFormState>>;
  submittingAdj: boolean;
  onSubmit: () => void;
}

export function AdjustmentRequestModal({
  adjInvoice,
  setAdjInvoice,
  adjForm,
  setAdjForm,
  submittingAdj,
  onSubmit,
}: AdjustmentRequestModalProps) {
  const { t } = useTranslation("dashboards");
  return (
    <Dialog
      open={adjInvoice.open}
      onOpenChange={(open) => setAdjInvoice({ open, data: null })}
    >
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="text-xl font-black">
            {t("cashier.adjustment.title")}
          </DialogTitle>
          <DialogDescription className="text-[11px] font-bold text-content-secondary">
            {t("cashier.adjustment.description")}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-5 p-1">
          <div className="space-y-2">
            <label className="text-[11px] font-black text-content-secondary">
              {t("cashier.adjustment.typeLabel")}
            </label>
            <Select
              value={adjForm.type}
              onValueChange={(v) => setAdjForm((p) => ({ ...p, type: v }))}
            >
              <SelectTrigger className="font-black h-11 rounded-xl">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="discount" className="font-bold">
                  {t("cashier.adjustment.typeDiscount")}
                </SelectItem>
                <SelectItem value="payment_method" className="font-bold">
                  {t("cashier.adjustment.typePaymentMethod")}
                </SelectItem>
                <SelectItem value="void" className="font-bold">
                  {t("cashier.adjustment.typeVoid")}
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <label className="text-[11px] font-black text-content-secondary">
              {t("cashier.adjustment.reasonLabel")}
            </label>
            <textarea
              className="w-full h-24 rounded-xl bg-sunken p-4 text-sm font-bold border border-line focus:outline-none focus:ring-4 focus:ring-accent/10 transition-all placeholder:text-content-secondary/40"
              placeholder={t("cashier.adjustment.reasonPlaceholder")}
              value={adjForm.reason}
              onChange={(e) =>
                setAdjForm((p) => ({ ...p, reason: e.target.value }))
              }
            />
          </div>
          {adjForm.type !== "void" && (
            <div className="space-y-2">
              <label className="text-[11px] font-black text-content-secondary">
                {t("cashier.adjustment.newValueLabel")}
              </label>
              <Input
                value={adjForm.newValue}
                onChange={(e) =>
                  setAdjForm((p) => ({ ...p, newValue: e.target.value }))
                }
                placeholder={t("cashier.adjustment.newValuePlaceholder")}
                className="text-center font-black h-11"
              />
            </div>
          )}
        </div>
        <DialogFooter className="gap-2 pt-6">
          <Button
            variant="ghost"
            onClick={() => setAdjInvoice({ open: false, data: null })}
            className="h-11 rounded-xl"
          >
            {t("cashier.adjustment.cancel")}
          </Button>
          <Button
            variant="warning"
            loading={submittingAdj}
            onClick={onSubmit}
            className="h-11 rounded-xl px-8 font-black"
          >
            {t("cashier.adjustment.submit")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
