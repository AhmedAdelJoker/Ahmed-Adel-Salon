import { useState } from "react";
import { useTranslation } from "react-i18next";
import { CheckCircle2, CreditCard, Printer, Trash2, X } from "lucide-react";
import { toast } from "react-hot-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useBulkAction } from "@/hooks/useAppointments";
import { formatDate, formatTime12h } from "@/lib/core/utils";
import { escapeHtml } from "@/lib/print/a4";
import { getBookingCustomerName, timeOnly } from "@/features/bookings";
import { canWriteBookings } from "@/features/bookings/utils/board";
import { useAuth } from "@/context/AuthContext";
import { useBookings } from "@/features/bookings/state/BookingsContext";

/**
 * Multi-select action bar for the appointments grid.
 *
 * Activate/cancel go through the one bulk endpoint (same status rules as the
 * single PATCH); print is a local document; POS is offered only for a single
 * selection because the till takes one booking at a time.
 */
export default function BulkActionBar() {
  const {
    selectedBookingIds,
    clearBookingSelection,
    bookings,
    handleTransferToPOS,
  } = useBookings();
  const { t } = useTranslation("bookings");
  const { user } = useAuth();
  const bulk = useBulkAction();
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reason, setReason] = useState("");

  const count = selectedBookingIds.length;
  // The bulk endpoint is a desk write: barbers/accountants never see the bar.
  if (count === 0 || !canWriteBookings(user?.role)) return null;

  const selectedBookings = (bookings as any[]).filter((b: any) =>
    selectedBookingIds.includes(b.id),
  );

  const run = async (action: "activate" | "cancel", reasonText?: string) => {
    try {
      const result = (await bulk.mutateAsync({
        ids: selectedBookingIds,
        action,
        ...(reasonText ? { reason: reasonText } : {}),
      })) as { updated?: number[]; skipped?: unknown[] } | undefined;
      toast.success(t("bulk.updated", { count: result?.updated?.length ?? 0 }));
      if (result?.skipped?.length) {
        toast.error(t("bulk.skipped", { count: result.skipped.length }));
      }
      clearBookingSelection();
      setCancelOpen(false);
      setReason("");
    } catch {
      toast.error(t("bulk.failed"));
    }
  };

  const printSelected = () => {
    const win = window.open("", "_blank", "width=820,height=900");
    if (!win) return;
    // The sheet is assembled as HTML strings and written into a real document,
    // so every value that reaches it has to be escaped: a customer or service
    // named `<img src=x onerror=...>` must reach the paper as text, not markup.
    // The filter runs before the escape so a snapshot with no name is still
    // dropped from the cell instead of becoming a placeholder.
    const rows = selectedBookings
      .map(
        (b: any) =>
          `<tr><td>${escapeHtml(formatDate(b.appointment_date))}</td><td>${escapeHtml(
            formatTime12h(timeOnly(b.appointment_time)),
          )}</td><td>${escapeHtml(getBookingCustomerName(b))}</td><td>${escapeHtml(
            b.barber_name || "",
          )}</td><td>${(b.services || [])
            .map((s: any) => s.service_name_snapshot)
            .filter(Boolean)
            .map((s: any) => escapeHtml(s))
            .join("، ")}</td></tr>`,
      )
      .join("");
    win.document.write(
      `<!doctype html><html dir="rtl" lang="ar"><head><title>${escapeHtml(
        t("bulk.printTitle"),
      )}</title><style>body{font-family:system-ui;padding:24px}table{width:100%;border-collapse:collapse}td,th{border:1px solid #ccc;padding:6px;font-size:12px;text-align:right}h1{font-size:18px}</style></head><body><h1>${escapeHtml(
        t("bulk.printTitle"),
      )} (${escapeHtml(count)})</h1><table><thead><tr><th>${escapeHtml(
        t("details.date"),
      )}</th><th>${escapeHtml(t("details.time"))}</th><th>${escapeHtml(
        t("cancel.customer"),
      )}</th><th>${escapeHtml(t("details.barber"))}</th><th>${escapeHtml(
        t("details.services"),
      )}</th></tr></thead><tbody>${rows}</tbody></table></body></html>`,
    );
    win.document.close();
    win.print();
  };

  return (
    <>
      <div className="fixed bottom-24 lg:bottom-6 start-1/2 -translate-x-1/2 z-40 w-[min(96vw,46rem)] rounded-2xl border border-line bg-raised/95 backdrop-blur-md shadow-premium px-3 py-2.5 flex flex-wrap items-center gap-2">
        <span className="px-2 text-xs font-bold text-content whitespace-nowrap">
          {t("bulk.selected", { count })}
        </span>
        <div className="flex flex-wrap items-center gap-1.5 flex-1">
          <Button
            size="sm"
            onClick={() => run("activate")}
            loading={bulk.isPending}
            className="h-9 rounded-xl text-xs font-bold"
          >
            <CheckCircle2 size={14} /> {t("bulk.activate")}
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setCancelOpen(true)}
            className="h-9 rounded-xl text-xs font-bold text-danger hover:text-danger"
          >
            <Trash2 size={14} /> {t("bulk.cancel")}
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={printSelected}
            className="h-9 rounded-xl text-xs font-bold"
          >
            <Printer size={14} /> {t("bulk.print")}
          </Button>
          {count === 1 && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                if (!selectedBookings[0]) return;
                handleTransferToPOS(selectedBookings[0]);
                clearBookingSelection();
              }}
              className="h-9 rounded-xl text-xs font-bold"
            >
              <CreditCard size={14} /> {t("bulk.pos")}
            </Button>
          )}
        </div>
        <button
          type="button"
          onClick={clearBookingSelection}
          aria-label={t("bulk.clear")}
          className="h-9 w-9 rounded-xl flex items-center justify-center text-content-secondary hover:bg-sunken"
        >
          <X size={16} />
        </button>
      </div>

      <Dialog open={cancelOpen} onOpenChange={setCancelOpen}>
        <DialogContent className="max-w-md rounded-3xl">
          <DialogHeader>
            <DialogTitle className="text-base font-bold">
              {t("bulk.cancelTitle", { count })}
            </DialogTitle>
          </DialogHeader>
          <div className="p-1 space-y-2">
            <label className="text-xs font-bold text-content-secondary">
              {t("bulk.cancelReason")}
            </label>
            <Input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={t("cancel.otherPlaceholder")}
              className="h-11 rounded-xl bg-sunken"
            />
          </div>
          <DialogFooter className="gap-2">
            <Button variant="ghost" onClick={() => setCancelOpen(false)}>
              {t("bulk.back")}
            </Button>
            <Button
              variant="danger"
              onClick={() => run("cancel", reason.trim() || undefined)}
              loading={bulk.isPending}
            >
              {t("bulk.confirmCancel")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
