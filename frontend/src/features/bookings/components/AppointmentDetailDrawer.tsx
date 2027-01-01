import { useEffect, useState } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { useTranslation } from "react-i18next";
import {
  Calendar,
  Clock,
  CreditCard,
  Edit3,
  History,
  MessageCircle,
  Phone,
  Scissors,
  Trash2,
  User,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  cn,
  formatCurrency,
  formatDate,
  formatDateTime,
  formatTime12h,
} from "@/lib/core/utils";
import {
  getBookingCustomerName,
  normalizeStatus,
  sendWhatsAppMessage,
  statusConfig,
  timeOnly,
} from "@/features/bookings";
import { useBookings } from "@/features/bookings/state/BookingsContext";
import api from "@/services/api";

type HistoryState = "idle" | "loading" | "error";

/**
 * Appointment detail drawer (end-side sheet).
 *
 * The card is an operating surface, not a document: notes, the full service
 * list and the append-only status history belong here, one deliberate open
 * away. It reads the same booking object the board already holds and reuses
 * the board's actions, so there is no second mutation path.
 */
export default function AppointmentDetailDrawer() {
  const {
    detailBooking: booking,
    setDetailBooking,
    openEdit,
    handleActivateBooking,
    handleTransferToPOS,
    handleChangeBookingStatus,
    actionLoading,
  } = useBookings();
  const { t } = useTranslation("bookings");
  const [history, setHistory] = useState<any[]>([]);
  const [historyState, setHistoryState] = useState<HistoryState>("idle");

  const bookingId = booking?.id;
  useEffect(() => {
    if (!bookingId) return;
    let cancelled = false;
    setHistoryState("loading");
    setHistory([]);
    api
      .get(`/appointments/${bookingId}/status-history`)
      .then((res) => {
        if (cancelled) return;
        setHistory(Array.isArray(res.data) ? res.data : []);
        setHistoryState("idle");
      })
      .catch(() => {
        if (!cancelled) setHistoryState("error");
      });
    return () => {
      cancelled = true;
    };
  }, [bookingId]);

  if (!booking) return null;

  const status = normalizeStatus(booking.status);
  const config = statusConfig(booking.status);
  const services = booking.services || [];
  const total = services.reduce(
    (sum: number, s: any) =>
      sum +
      Number(s.price_snapshot || 0) * Number(s.quantity || 1),
    0,
  );
  const isEarly = status === "WAITING" || status === "CONFIRMED";
  const close = () => setDetailBooking(null);

  return (
    <DialogPrimitive.Root
      open
      onOpenChange={(next) => {
        if (!next) close();
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/45 backdrop-blur-sm data-[state=open]:animate-in data-[state=open]:fade-in" />
        <DialogPrimitive.Content
          className={cn(
            "fixed inset-y-0 end-0 z-50 flex h-full w-full max-w-md flex-col border-s border-line bg-raised text-content shadow-premium focus:outline-none",
            "data-[state=open]:animate-in data-[state=open]:fade-in",
          )}
        >
          <div className="flex items-start justify-between gap-3 border-b border-line bg-sunken px-5 py-5">
            <div className="min-w-0">
              <DialogPrimitive.Title className="truncate text-lg font-bold text-content">
                {getBookingCustomerName(booking)}
              </DialogPrimitive.Title>
              <DialogPrimitive.Description className="mt-1 flex items-center gap-1.5 text-xs font-bold text-content-secondary">
                <Phone size={11} />
                <span className="dir-ltr">{booking.customer_phone || t("card.phoneUnavailable")}</span>
              </DialogPrimitive.Description>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Badge className={cn("rounded-lg border px-2 py-0.5 text-label-sm font-bold", config.bg, config.color)}>
                {t(config.label)}
              </Badge>
              <DialogPrimitive.Close asChild>
                <button
                  type="button"
                  className="rounded-lg p-1.5 text-content-secondary transition-colors hover:bg-raised hover:text-content"
                  aria-label={t("details.close")}
                >
                  <X size={16} />
                </button>
              </DialogPrimitive.Close>
            </div>
          </div>

          <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5 custom-scrollbar">
            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-xl border border-line/60 bg-sunken/50 p-3">
                <p className="mb-0.5 flex items-center gap-1 text-label-sm font-bold text-content-secondary uppercase">
                  <Calendar size={11} /> {t("details.date")}
                </p>
                <p className="text-xs font-bold text-content">{formatDate(booking.appointment_date)}</p>
              </div>
              <div className="rounded-xl border border-line/60 bg-sunken/50 p-3">
                <p className="mb-0.5 flex items-center gap-1 text-label-sm font-bold text-content-secondary uppercase">
                  <Clock size={11} /> {t("details.time")}
                </p>
                <p className="text-xs font-bold text-content dir-ltr text-end">
                  {formatTime12h(timeOnly(booking.appointment_time))}
                </p>
              </div>
              <div className="rounded-xl border border-line/60 bg-sunken/50 p-3">
                <p className="mb-0.5 flex items-center gap-1 text-label-sm font-bold text-content-secondary uppercase">
                  <User size={11} /> {t("details.barber")}
                </p>
                <p className="truncate text-xs font-bold text-content">{booking.barber_name || t("card.barberUnassigned")}</p>
              </div>
              <div className="rounded-xl border border-line/60 bg-sunken/50 p-3">
                <p className="mb-0.5 flex items-center gap-1 text-label-sm font-bold text-content-secondary uppercase">
                  <Clock size={11} /> {t("details.duration")}
                </p>
                <p className="text-xs font-bold text-content">
                  {t("details.minutes", { count: booking.total_estimated_duration_minutes || 30 })}
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <p className="flex items-center gap-1.5 text-label-sm font-bold text-content-secondary uppercase">
                <Scissors size={12} /> {t("details.services")}
              </p>
              {services.length === 0 ? (
                <p className="text-xs font-bold text-content-secondary">{t("details.noServices")}</p>
              ) : (
                <ul className="space-y-1.5">
                  {services.map((s: any, i: number) => (
                    <li
                      key={s.id ?? i}
                      className="flex items-center justify-between gap-2 rounded-xl border border-line/50 bg-sunken/40 px-3 py-2"
                    >
                      <span className="min-w-0 truncate text-xs font-bold text-content">
                        {s.service_name_snapshot || t("card.service")}
                        {Number(s.quantity || 1) > 1 && (
                          <span className="ms-1 text-content-secondary">
                            × {s.quantity}
                          </span>
                        )}
                      </span>
                      <span className="shrink-0 text-xs font-bold tabular-nums text-accent">
                        {formatCurrency(Number(s.price_snapshot || 0) * Number(s.quantity || 1))}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              <div className="flex items-center justify-between rounded-xl border border-accent/20 bg-accent/5 px-3 py-2.5">
                <span className="text-xs font-bold text-content-secondary">{t("details.total")}</span>
                <span className="text-sm font-bold tabular-nums text-accent">
                  {formatCurrency(total || Number(booking.total_estimated_price || 0))}
                </span>
              </div>
            </div>

            <div className="space-y-1.5">
              <p className="text-label-sm font-bold text-content-secondary uppercase">{t("details.notes")}</p>
              <p className="rounded-xl border border-line/50 bg-sunken/40 px-3 py-2 text-xs font-medium leading-relaxed text-content whitespace-pre-wrap">
                {booking.notes || t("details.noNotes")}
              </p>
            </div>

            <div className="space-y-2">
              <p className="flex items-center gap-1.5 text-label-sm font-bold text-content-secondary uppercase">
                <History size={12} /> {t("details.history")}
              </p>
              {historyState === "loading" && (
                <p className="text-xs font-bold text-content-secondary">{t("details.loading")}</p>
              )}
              {historyState === "error" && (
                <p className="text-xs font-bold text-danger">{t("details.historyError")}</p>
              )}
              {historyState === "idle" && history.length === 0 && (
                <p className="text-xs font-bold text-content-secondary">{t("details.historyEmpty")}</p>
              )}
              {history.length > 0 && (
                <ol className="relative space-y-3 border-s border-line/70 ps-4">
                  {history.map((row: any) => (
                    <li key={row.id} className="relative">
                      <span className="absolute -start-[21px] top-1 h-2 w-2 rounded-full bg-accent" />
                      <p className="text-xs font-bold text-content">
                        {t(statusConfig(row.to_status).label)}
                      </p>
                      <p className="text-label-sm font-medium text-content-secondary">
                        {formatDateTime(row.created_at)} ·{" "}
                        {row.changed_by_name || t("details.unknownUser")}
                      </p>
                      {row.reason && (
                        <p className="text-label-sm font-medium text-content-tertiary">
                          {row.reason}
                        </p>
                      )}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t border-line bg-sunken/60 px-5 py-4">
            <Button
              onClick={() => {
                if (isEarly) void handleActivateBooking(booking);
                else handleTransferToPOS(booking);
                close();
              }}
              loading={actionLoading === `${booking.id}-activate`}
              className="h-10 flex-1 rounded-xl text-xs font-bold"
            >
              {isEarly ? <Edit3 size={14} /> : <CreditCard size={14} />}
              <span className="ms-1.5">
                {isEarly ? t("card.activate") : t("card.transferPOS")}
              </span>
            </Button>
            {booking.customer_phone && (
              <Button
                variant="outline"
                onClick={() => sendWhatsAppMessage(booking, "confirm")}
                className="h-10 rounded-xl px-3 text-xs font-bold"
                aria-label={t("card.whatsappAria")}
              >
                <MessageCircle size={14} />
              </Button>
            )}
            <Button
              variant="outline"
              onClick={() => {
                openEdit(booking);
                close();
              }}
              className="h-10 rounded-xl px-3 text-xs font-bold"
              aria-label={t("card.edit")}
            >
              <Edit3 size={14} />
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                handleChangeBookingStatus(booking, "CANCELLED");
                close();
              }}
              className="h-10 rounded-xl px-3 text-xs font-bold text-danger hover:text-danger"
              aria-label={t("card.cancel")}
            >
              <Trash2 size={14} />
            </Button>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
