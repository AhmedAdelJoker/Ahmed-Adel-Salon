import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "react-hot-toast";
import { AlertTriangle, RefreshCw, Trash2, UploadCloud, WifiOff } from "lucide-react";

import { useAuth } from "@/context/AuthContext";
import { useIntlLocale } from "@/hooks/useAppLocale";
import {
  approveOfflineInvoiceReprice,
  discardOfflineInvoice,
  loadOfflineQueue,
  replayOfflineQueue,
  subscribeOfflineQueue,
  type PendingOfflineInvoice,
} from "@/lib/offline/invoiceQueue";
import { cn, formatCurrency } from "@/lib/core/utils";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface OfflineQueueDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const payloadRecord = (entry: PendingOfflineInvoice): Record<string, unknown> =>
  entry.payload && typeof entry.payload === "object"
    ? (entry.payload as Record<string, unknown>)
    : {};

/**
 * Management view for invoices parked while the LAN/server was down.
 *
 * Auto-replay handles the happy path; this dialog is for everything else:
 * a replay the server rejected (kept with its detail, never auto-deleted),
 * an expired manager-approval token on a high-value sale, or a deliberate
 * discard. Discarding a money record always takes a second confirm click.
 * The list is scoped to the signed-in user, like the queue itself.
 */
const OfflineQueueDialog = ({ open, onOpenChange }: OfflineQueueDialogProps) => {
  const { t } = useTranslation("pos");
  const locale = useIntlLocale();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const userId = user?.id ?? user?.user_id ?? null;

  const [entries, setEntries] = useState<PendingOfflineInvoice[]>([]);
  const [confirmDiscardId, setConfirmDiscardId] = useState<string | null>(null);
  const [replaying, setReplaying] = useState(false);

  const refresh = useCallback(() => {
    setEntries(loadOfflineQueue(userId));
  }, [userId]);

  useEffect(() => {
    if (!open) return;
    refresh();
    setConfirmDiscardId(null);
    return subscribeOfflineQueue(refresh);
  }, [open, refresh]);

  const handleReplayAll = async () => {
    if (!userId) return;
    try {
      setReplaying(true);
      const result = await replayOfflineQueue(userId);
      // Stock/sales moved server-side: refresh the till catalogue shell.
      void queryClient.invalidateQueries({ queryKey: ["pos", "catalog"] });
      if (result.sent > 0) {
        toast.success(t("offline_queue.replayed", { count: result.sent }));
      }
      refresh();
    } finally {
      setReplaying(false);
    }
  };

  const handleDiscard = (id: string) => {
    if (confirmDiscardId !== id) {
      setConfirmDiscardId(id);
      return;
    }
    if (discardOfflineInvoice(id)) {
      setConfirmDiscardId(null);
      refresh();
    } else {
      toast.error(t("checkout.failed"));
    }
  };

  // Explicit approval of a server re-price: the queued payload is unchanged,
  // only the comparison baseline moves, so the next replay re-quotes again.
  const handleApproveReprice = (id: string) => {
    if (approveOfflineInvoiceReprice(id)) {
      refresh();
    } else {
      toast.error(t("checkout.failed"));
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(94vw,28rem)] rounded-3xl border-line/60 bg-raised p-0 text-content">
        <DialogHeader className="border-b border-line/60 bg-transparent px-5 pt-5 text-start">
          <DialogTitle className="flex items-center gap-2">
            <WifiOff size={18} className="text-warning" aria-hidden="true" />
            {t("offline_queue.title")}
          </DialogTitle>
          <DialogDescription>{t("offline_queue.hint")}</DialogDescription>
        </DialogHeader>

        <div className="max-h-[58vh] space-y-2 overflow-y-auto p-5 pt-4">
          {entries.length === 0 ? (
            <p className="py-8 text-center text-sm font-black text-content-secondary">
              {t("offline_queue.empty")}
            </p>
          ) : (
            entries.map((entry) => {
              const payload = payloadRecord(entry);
              const customerName =
                typeof payload.customer_name === "string" && payload.customer_name.trim()
                  ? payload.customer_name
                  : t("checkout.generic_customer");
              const items = Array.isArray(payload.items) ? payload.items : [];
              const method =
                typeof payload.payment_method === "string" ? payload.payment_method : "cash";
              const confirming = confirmDiscardId === entry.id;

              return (
                <div
                  key={entry.id}
                  className="rounded-2xl border border-line/60 bg-sunken/50 p-3"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-black text-content">{customerName}</p>
                      <p className="mt-0.5 text-xs font-bold tabular-nums text-content-secondary">
                        {t("held.items", { count: items.length })} •{" "}
                        {new Date(entry.createdAt).toLocaleString(locale, {
                          dateStyle: "short",
                          timeStyle: "short",
                        })}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-lg bg-sunken px-2 py-1 text-[11px] font-black text-content-secondary">
                      {t(`payments.${method}`, { defaultValue: method })}
                    </span>
                  </div>

                  {entry.lastError && (
                    <div className="mt-2 flex items-start gap-2 rounded-lg border border-danger-line bg-danger-bg p-2 text-xs font-bold leading-relaxed text-danger">
                      <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
                      <span>
                        {entry.lastError}
                        <span className="mt-0.5 block text-[11px] text-danger/80">
                          {t("offline_queue.needs_attention")}
                        </span>
                      </span>
                    </div>
                  )}

                  {entry.priceReview && (
                    <div className="mt-2 rounded-lg border border-warning-line bg-warning-bg p-2 text-xs font-bold leading-relaxed text-warning">
                      <div className="flex items-start gap-2">
                        <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
                        <div className="min-w-0 flex-1">
                          <p>{t("checkout.prices_changed")}</p>
                          <p className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 tabular-nums">
                            <span>
                              {t("offline_queue.price_before", { defaultValue: "وقت الحفظ" })}:{" "}
                              {formatCurrency(entry.priceReview.expectedTotal)}
                            </span>
                            <span>
                              {t("offline_queue.price_now", { defaultValue: "الآن" })}:{" "}
                              {formatCurrency(entry.priceReview.quotedTotal)}
                            </span>
                          </p>
                          <Button
                            size="sm"
                            className="touch-target mt-2 h-9 rounded-lg bg-warning font-black text-white hover:bg-warning/90"
                            onClick={() => handleApproveReprice(entry.id)}
                          >
                            {t("offline_queue.approve_reprice", {
                              defaultValue: "اعتماد السعر الجديد",
                            })}
                          </Button>
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="mt-2.5 flex gap-1.5">
                    {confirming ? (
                      <>
                        <Button
                          size="sm"
                          variant="danger"
                          className="touch-target h-9 rounded-lg font-black"
                          onClick={() => handleDiscard(entry.id)}
                        >
                          {t("offline_queue.confirm_discard")}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="touch-target h-9 rounded-lg font-black text-content-secondary"
                          onClick={() => setConfirmDiscardId(null)}
                        >
                          {t("offline_queue.cancel")}
                        </Button>
                      </>
                    ) : (
                      <Button
                        size="sm"
                        variant="ghost"
                        className={cn(
                          "touch-target h-9 rounded-lg font-black",
                          "text-danger hover:bg-danger/10",
                        )}
                        onClick={() => handleDiscard(entry.id)}
                      >
                        <Trash2 size={14} aria-hidden="true" />
                        {t("offline_queue.discard")}
                      </Button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {entries.length > 0 && (
          <div className="border-t border-line/60 p-4">
            <Button
              className="touch-target h-12 w-full rounded-2xl font-black shadow-accent"
              disabled={replaying}
              onClick={() => void handleReplayAll()}
            >
              {replaying ? (
                <RefreshCw size={18} className="animate-spin" aria-hidden="true" />
              ) : (
                <UploadCloud size={18} aria-hidden="true" />
              )}
              {t("offline_queue.retry_all")}
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default OfflineQueueDialog;
