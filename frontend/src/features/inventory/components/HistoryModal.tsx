import { History, Clock, ArrowDown, ArrowUp, AlertTriangle } from "lucide-react";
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
import { EmptyState } from "@/components/shared/EmptyState";
import { cn, formatDateTime } from "@/lib/core/utils";
import { formatCount } from "@/features/inventory";
import type { InventoryProductAny } from "@/features/inventory";

export interface HistoryModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  productName: string | undefined;
  historyLoading: boolean;
  historyLogs: InventoryProductAny[];
  /** How many movements the product has in total (server count). */
  historyTotal?: number | null;
  unitShortLabel: string;
}

export function HistoryModal({
  open,
  onOpenChange,
  productName,
  historyLoading,
  historyLogs,
  historyTotal,
  unitShortLabel,
}: HistoryModalProps) {
  const { t } = useTranslation("owner");
  const total = typeof historyTotal === "number" ? historyTotal : null;
  const missing = total != null ? Math.max(0, total - historyLogs.length) : 0;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg rounded-3xl border-line bg-raised p-0 shadow-elev4">
        <DialogHeader className="border-b border-line p-4 pb-3 sm:p-5">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent/10 sm:h-11 sm:w-11">
              <History size={18} className="text-accent" aria-hidden />
            </div>
            <div className="min-w-0">
              <DialogTitle className="font-display text-base font-bold text-content sm:text-lg">
                {t("inventory.modal.historyTitle")}
              </DialogTitle>
              <DialogDescription className="truncate text-[10px] font-medium text-content-tertiary">
                {productName}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>
        <div className="max-h-[65vh] space-y-2 overflow-y-auto p-4 sm:space-y-3 sm:p-5">
          {historyLoading ? (
            <div className="flex flex-col items-center justify-center gap-3 py-12" aria-live="polite">
              <Clock className="animate-spin text-accent motion-reduce:animate-none" size={24} aria-hidden />
              <p className="text-xs font-bold text-content-tertiary">{t("inventory.modal.loading")}</p>
            </div>
          ) : historyLogs.length > 0 ? (
            <>
              {/*
                The endpoint answers with one page of movements at a time, so
                the modal walks the pages itself. If even that walk hit the
                cap, the owner is told how much of the history is missing --
                a truncated ledger that looks complete is how an audit lies.
              */}
              {missing > 0 && (
                <p
                  role="status"
                  className="flex items-start gap-2 rounded-2xl border border-warning-line bg-warning-bg px-3 py-2 text-[10px] font-bold leading-tight text-warning-content"
                >
                  <AlertTriangle size={13} className="mt-0.5 shrink-0" aria-hidden />
                  {t("inventory.modal.historyTruncated", {
                    shown: historyLogs.length,
                    total: total ?? historyLogs.length,
                    missing,
                  })}
                </p>
              )}
              <ol className="space-y-2">
                {historyLogs.map((log) => {
                  const positive = Number(log.change_amount) > 0;
                  return (
                    <li key={log.id} className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-sunken/60 p-3 transition-colors hover:border-line-strong">
                      <div className="flex min-w-0 items-center gap-3">
                        <div className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-xl", positive ? "bg-success-bg text-success-content" : "bg-danger-bg text-danger-content")}>
                          {positive ? <ArrowUp size={14} aria-hidden /> : <ArrowDown size={14} aria-hidden />}
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-xs font-black text-content">
                            {log.note || (positive ? t("inventory.modal.supplyIn") : t("inventory.modal.issueOut"))}
                          </p>
                          <p className="text-[9px] font-bold tabular-nums text-content-tertiary">{formatDateTime(log.created_at)}</p>
                        </div>
                      </div>
                      <div dir="ltr" className={cn("shrink-0 text-sm font-black tabular-nums", positive ? "text-success-content" : "text-danger-content")}>
                        {positive ? "+" : ""}{formatCount(log.change_amount)} {unitShortLabel}
                      </div>
                    </li>
                  );
                })}
              </ol>
            </>
          ) : (
            <EmptyState variant="inline" title={t("inventory.modal.noMovements")} message={t("inventory.modal.noMovementsHint")} icon={History} />
          )}
        </div>
        <DialogFooter className="border-t border-line bg-inset p-4">
          <Button variant="secondary" onClick={() => onOpenChange(false)} className="h-11 rounded-2xl px-5 text-sm focus-visible:ring-2 focus-visible:ring-accent/50">{t("inventory.modal.close")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default HistoryModal;
