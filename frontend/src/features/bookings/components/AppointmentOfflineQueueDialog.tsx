import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { CloudOff, RefreshCw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogTitle,
} from "@/components/ui/dialog";
import { useAuth } from "@/context/AuthContext";
import { useBookings } from "@/features/bookings/state/BookingsContext";
import {
  discardOfflineAppointment,
  loadOfflineAppointmentQueue,
  subscribeOfflineAppointmentQueue,
  type PendingOfflineAppointment,
} from "@/lib/offline/appointmentQueue";

/**
 * Review surface for booking changes queued while the server was
 * unreachable. Rejected entries stay listed with the server's own message
 * until the cashier discards them — a queued mutation is never auto-deleted
 * on an error replay cannot fix (same contract as the POS queue dialog).
 */
export default function AppointmentOfflineQueueDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation("bookings");
  const { user } = useAuth();
  const { retryOfflineQueue } = useBookings();
  const userId = user?.id ?? user?.user_id ?? null;

  const [entries, setEntries] = useState<PendingOfflineAppointment[]>([]);
  const [confirmDiscardId, setConfirmDiscardId] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);

  useEffect(() => {
    if (!open) return;
    const refresh = () => setEntries(loadOfflineAppointmentQueue(userId));
    refresh();
    const unsubscribe = subscribeOfflineAppointmentQueue(refresh);
    return unsubscribe;
  }, [open, userId]);

  const handleRetryAll = async () => {
    setRetrying(true);
    try {
      await retryOfflineQueue();
    } finally {
      setRetrying(false);
      setEntries(loadOfflineAppointmentQueue(userId));
    }
  };

  const handleDiscard = (id: string) => {
    if (confirmDiscardId !== id) {
      setConfirmDiscardId(id);
      return;
    }
    discardOfflineAppointment(id);
    setConfirmDiscardId(null);
    setEntries(loadOfflineAppointmentQueue(userId));
  };

  const describe = (entry: PendingOfflineAppointment): string => {
    const { mutation } = entry;
    if (mutation.kind === "create") {
      const date = String(mutation.payload.appointment_date ?? "");
      const time = String(mutation.payload.appointment_time ?? "");
      return `${t("offlineQueue.createBooking")}${date ? ` — ${date} ${time}` : ""}`;
    }
    return t("offlineQueue.patchBooking");
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md rounded-[2rem] p-0 border-0 bg-raised shadow-premium overflow-hidden">
        <div className="p-6 pb-4 flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-warning-bg text-warning">
            <CloudOff size={18} />
          </span>
          <DialogTitle className="text-base font-black text-content">
            {t("offlineQueue.title")}
          </DialogTitle>
        </div>

        <div className="px-6 pb-2 space-y-2 max-h-[50vh] overflow-y-auto">
          {entries.length === 0 ? (
            <p className="py-6 text-center text-sm font-bold text-content-secondary">
              {t("offlineQueue.empty")}
            </p>
          ) : (
            entries.map((entry) => (
              <div
                key={entry.id}
                className="rounded-2xl border border-line bg-sunken/50 p-3 space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-black text-content truncate">
                    {describe(entry)}
                  </p>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => handleDiscard(entry.id)}
                    className={
                      confirmDiscardId === entry.id
                        ? "h-8 px-2 text-danger hover:text-danger shrink-0"
                        : "h-8 px-2 text-content-secondary hover:text-danger shrink-0"
                    }
                    aria-label={t("offlineQueue.discard")}
                  >
                    <Trash2 size={14} className="me-1" />
                    {confirmDiscardId === entry.id
                      ? t("offlineQueue.discardConfirm")
                      : t("offlineQueue.discard")}
                  </Button>
                </div>
                <p className="text-label-sm font-bold text-content-secondary">
                  {t("offlineQueue.queuedAt", {
                    time: new Date(entry.createdAt).toLocaleString(),
                  })}
                </p>
                {entry.lastError && (
                  <p className="text-label-sm font-bold text-danger">
                    {t("offlineQueue.lastError", { error: entry.lastError })}
                  </p>
                )}
              </div>
            ))
          )}
        </div>

        <DialogFooter className="p-6 pt-3">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            className="h-10 px-4 text-xs font-black"
          >
            {t("offlineQueue.close")}
          </Button>
          <Button
            type="button"
            onClick={() => void handleRetryAll()}
            disabled={retrying || entries.length === 0}
            className="h-10 px-4 text-xs font-black gap-1.5"
          >
            <RefreshCw size={13} className={retrying ? "animate-spin" : undefined} />
            {t("offlineQueue.retryAll")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
