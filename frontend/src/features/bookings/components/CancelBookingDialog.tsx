import { AlertTriangle } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn, formatDate, formatTime12h } from "@/lib/core/utils";
import {
  getBookingCustomerName,
  timeOnly,
} from "@/features/bookings";
import { useBookings } from "@/features/bookings/state/BookingsContext";

export default function CancelBookingDialog() {
  const {
    isCancelDialogOpen: open,
    setIsCancelDialogOpen: onOpenChange,
    bookingToCancel,
    cancellationReason,
    setCancellationReason,
    confirmCancellation: onConfirm,
    saving,
  } = useBookings();
  const { t } = useTranslation("bookings");
  // `cancellationReason` holds the chosen chip (a preset label or «أخرى»),
  // never the typed text: the input's own value used to overwrite the choice
  // on focus, which unmounted the field on the first keystroke.
  const [customReason, setCustomReason] = useState("");

  useEffect(() => {
    if (!open) return;
    setCustomReason("");
    setCancellationReason("");
  }, [open, setCancellationReason]);

  const isOther = cancellationReason === t("cancel.reasonOther");
  const finalReason = isOther ? customReason.trim() : cancellationReason;
  // Reasons are stored by their (translated) label — same shape the API
  // received before i18n, while the bilingual UI stays fully translatable.
  const otherReasonLabel = t("cancel.reasonOther");
  const reasonOptions = [
    t("cancel.reasonReschedule"),
    t("cancel.reasonEmergency"),
    t("cancel.reasonNoAnswer"),
    otherReasonLabel,
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-w-md rounded-[2rem] p-0 border-0 bg-raised shadow-premium overflow-hidden"
      >
        <div className="p-6 bg-danger relative overflow-hidden text-center text-white">
          <div className="absolute top-0 end-0 w-32 h-32 bg-white/10 rounded-full -me-16 -mt-16 blur-2xl" />
          <div className="mx-auto w-14 h-14 bg-white/20 rounded-2xl flex items-center justify-center mb-3 relative z-10">
            <AlertTriangle size={28} className="text-white" />
          </div>
          <DialogTitle className="text-lg font-bold relative z-10 mb-1">
            {t("cancel.title")}
          </DialogTitle>
          <p className="text-white/80 text-xs font-medium relative z-10">
            {t("cancel.description")}
          </p>
        </div>

        <div className="p-6 space-y-4">
          <div className="p-3.5 rounded-xl bg-sunken border border-line/50">
            <p className="text-label-sm font-bold text-content-secondary uppercase mb-0.5">
              {t("cancel.customer")}
            </p>
            <p className="font-bold text-xs text-content break-words">
              {getBookingCustomerName(bookingToCancel)}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="p-3 rounded-xl bg-sunken border border-line/50">
              <p className="text-label-sm font-bold text-content-secondary uppercase mb-0.5">
                {t("cancel.date")}
              </p>
              <p className="font-bold text-xs text-content">
                {formatDate(bookingToCancel?.appointment_date)}
              </p>
            </div>
            <div className="p-3 rounded-xl bg-sunken border border-line/50">
              <p className="text-label-sm font-bold text-content-secondary uppercase mb-0.5">
                {t("cancel.time")}
              </p>
              <p className="font-bold text-xs text-content dir-ltr text-right">
                {formatTime12h(timeOnly(bookingToCancel?.appointment_time))}
              </p>
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-xs font-bold text-content-secondary uppercase block">
              {t("cancel.reasonLabel")}
            </label>
            <div className="grid grid-cols-2 gap-2">
              {reasonOptions.map(
                (reason) => (
                  <button
                    key={reason}
                    onClick={() => setCancellationReason(reason)}
                    aria-pressed={cancellationReason === reason}
                    className={cn(
                      "p-2.5 rounded-xl text-xs font-bold border transition-all text-center",
                      cancellationReason === reason
                        ? "bg-danger text-white border-danger-line shadow-sm"
                        : "bg-raised text-content-secondary border-line hover:border-danger-line",
                    )}
                  >
                    {reason}
                  </button>
                ),
              )}
            </div>
            {isOther && (
              <Input
                placeholder={t("cancel.otherPlaceholder")}
                className="h-10 rounded-xl bg-sunken border-line text-xs mt-2"
                value={customReason}
                onChange={(e) => setCustomReason(e.target.value)}
                aria-label={t("cancel.otherPlaceholder")}
              />
            )}
          </div>
        </div>

        <DialogFooter className="p-6 pt-0 flex gap-3">
          <Button
            variant="ghost"
            onClick={() => onOpenChange(false)}
            className="flex-1 rounded-xl font-bold text-xs h-11"
          >
            {t("cancel.back")}
          </Button>
          <Button
            onClick={() => onConfirm(finalReason)}
            loading={saving}
            disabled={!finalReason}
            className={cn(
              "flex-1 rounded-xl font-bold text-xs h-11 shadow-md",
              finalReason
                ? "bg-danger hover:bg-danger text-white"
                : "bg-muted text-content-secondary-foreground",
            )}
          >
            {t("cancel.confirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
