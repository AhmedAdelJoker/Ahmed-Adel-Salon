import { useTranslation } from "react-i18next";
import { PauseCircle, Play, Trash2 } from "lucide-react";

import { usePOS } from "@/features/pos";
import { useIntlLocale } from "@/hooks/useAppLocale";
import { formatCurrency } from "@/lib/core/utils";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface HeldSalesDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Parked sales (F9 to hold, F10 to open this list). Resuming a sale while
 * another is in progress auto-holds the current one first — the hook owns
 * that rule; this dialog only presents the queue.
 */
const HeldSalesDialog = ({ open, onOpenChange }: HeldSalesDialogProps) => {
  const { t } = useTranslation("pos");
  const locale = useIntlLocale();
  const { heldSales, resumeHeldSale, discardHeldSale } = usePOS();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(94vw,26rem)] rounded-3xl border-line/60 bg-raised p-0 text-content">
        <DialogHeader className="border-b border-line/60 bg-transparent px-5 pt-5 text-start">
          <DialogTitle className="flex items-center gap-2">
            <PauseCircle size={18} className="text-accent" aria-hidden="true" />
            {t("held.title")}
          </DialogTitle>
          <DialogDescription>{t("held.empty_hint")}</DialogDescription>
        </DialogHeader>

        <div className="max-h-[55vh] space-y-2 overflow-y-auto p-5 pt-4">
          {heldSales.length === 0 ? (
            <div className="py-8 text-center">
              <p className="text-sm font-black text-content">{t("held.empty_title")}</p>
              <p className="mt-1 text-xs font-bold leading-relaxed text-content-secondary">
                {t("held.empty_hint")}
              </p>
            </div>
          ) : (
            heldSales.map((sale) => (
              <div
                key={sale.id}
                className="flex items-center justify-between gap-3 rounded-2xl border border-line/60 bg-sunken/50 p-3"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-black text-content">{sale.label}</p>
                  <p className="mt-0.5 text-xs font-bold tabular-nums text-content-secondary">
                    {t("held.items", { count: sale.itemCount })} •{" "}
                    {formatCurrency(sale.total)} •{" "}
                    {new Date(sale.createdAt).toLocaleTimeString(locale, {
                      hour: "2-digit",
                      minute: "2-digit",
                      hour12: true,
                    })}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <Button
                    size="sm"
                    className="touch-target h-10 rounded-xl font-black"
                    onClick={() => {
                      if (resumeHeldSale(sale.id)) onOpenChange(false);
                    }}
                  >
                    <Play size={14} aria-hidden="true" />
                    {t("held.resume")}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={t("held.discard")}
                    className="touch-target h-10 w-10 rounded-xl p-0 text-danger hover:bg-danger/10"
                    onClick={() => discardHeldSale(sale.id)}
                  >
                    <Trash2 size={16} aria-hidden="true" />
                  </Button>
                </div>
              </div>
            ))
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default HeldSalesDialog;
