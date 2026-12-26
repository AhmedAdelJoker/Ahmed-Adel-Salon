/** Customers CustomerDeleteDialog. */
import { useEffect, useState } from "react";
import { Button } from "@/components/ui";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { useTranslation } from "react-i18next";
import { customerName } from "@/features/customers/utils/customer";

export default function CustomerDeleteDialog({
  open,
  onOpenChange,
  customer,
  loading,
  onConfirm,
  onClose,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  customer: any;
  loading: boolean;
  onConfirm: (reason?: string) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation("customers");
  const [reason, setReason] = useState("");

  // Each customer starts with a clean reason field.
  useEffect(() => {
    if (customer) setReason("");
  }, [customer]);

  return (
      <Dialog
        open={!!customer}
        onOpenChange={(open) => !open && onClose()}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("delete.title")}</DialogTitle>
            <DialogDescription>
              {t("delete.description", {
                name: customer ? customerName(customer) : "",
              })}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <label
              htmlFor="customer-archive-reason"
              className="text-xs font-black text-content"
            >
              {t("delete.reasonLabel")}
            </label>
            <Textarea
              id="customer-archive-reason"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder={t("delete.reasonPlaceholder")}
              rows={3}
              maxLength={500}
              className="rounded-xl"
            />
            <p className="text-[11px] font-bold text-content-secondary">
              {t("delete.reasonHint")}
            </p>
          </div>
          <DialogFooter>
            <Button
              variant="secondary"
              disabled={loading}
              onClick={() => onClose()}
              aria-label={t("delete.cancel")}
            >
              {t("delete.cancel")}
            </Button>
            <Button
              variant="danger"
              disabled={loading}
              onClick={() => onConfirm(reason.trim() || undefined)}
              aria-label={t("delete.confirm")}
            >
              {t("delete.confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
  );
}
