/**
 * Customer details sheet for the reception board.
 *
 * Clicking a customer name on a card opens this instead of bouncing the
 * receptionist to the bookings list: the full appointment (services,
 * estimated total, arrival/service-start stamps) plus the same stage
 * actions, without losing the board context.
 */
import { ArrowUpRight, Clock, Edit3, History, Phone, RefreshCw, Scissors, Timer, Trash2, User } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatCurrency } from "@/lib/core/utils";
import { getWaitMinutes, parseServerTimestamp } from "@/features/reception/utils/wait";
import {
  canAssignBarber,
  canCancelAppointment,
  canMoveTo,
  canOpenPOS,
} from "@/features/reception/utils/actionGuard";
import { useAuth } from "@/context/AuthContext";
import { fetchAppointmentStatusHistory } from "@/features/reception/api";
import { useTranslation } from "react-i18next";
import type { ReceptionAppointment } from "@/features/reception/types";

const DATE_FMT_OPTIONS: Intl.DateTimeFormatOptions = {
  dateStyle: "medium",
  timeStyle: "short",
};

/** Server stamps (started_at/checked_in_at/history) are UTC-naive in
 * SQLite — parse them as UTC so the displayed local time is correct. */
function formatDateTime(value: string | null | undefined, locale: string): string | null {
  const d = parseServerTimestamp(value);
  if (!d) return null;
  return new Intl.DateTimeFormat(locale === "ar" ? "ar-EG" : "en-US", DATE_FMT_OPTIONS).format(d);
}

/** The booked slot (date + time) is salon-local wall time built in the
 * browser, so it parses as local — the opposite convention on purpose. */
function formatLocalDateTime(value: string | null | undefined, locale: string): string | null {
  if (!value) return null;
  const d = new Date(value);
  if (isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat(locale === "ar" ? "ar-EG" : "en-US", DATE_FMT_OPTIONS).format(d);
}

export default function ReceptionDetailsDrawer({
  appt,
  now,
  onClose,
  onEdit,
  onCancel,
  onReassign,
  onUpdateStatus,
  onOpenPOS,
}: {
  appt: ReceptionAppointment | null;
  now: number;
  onClose: () => void;
  onEdit: (appt: ReceptionAppointment) => void;
  onCancel: (appt: ReceptionAppointment) => void;
  onReassign: (appt: ReceptionAppointment) => void;
  onUpdateStatus: (apptId: number, status: string) => void;
  onOpenPOS?: (appt: ReceptionAppointment) => void;
}) {
  const { t, i18n } = useTranslation("reception");
  const { user } = useAuth();
  const role = user?.role;
  const status = String(appt?.status || "").toLowerCase();
  const waitMins = getWaitMinutes(appt, now);
  const showWait =
    waitMins != null &&
    waitMins >= 0 &&
    (status === "waiting" || status === "in_progress");

  const nextAction = (() => {
    if (!appt) return null;
    if (status === "pending" || status === "confirmed")
      return { status: "waiting", label: t("card.action_confirm_arrival") };
    if (status === "waiting")
      return { status: "in_progress", label: t("card.action_direct_barber") };
    if (status === "in_progress")
      return { status: "completed", label: t("card.action_complete") };
    if (status === "completed")
      return { status: "ready_for_payment", label: t("card.action_ready_payment") };
    return null;
  })();

  // Audit timeline, fetched lazily on open (enabled only with an
  // appointment) so the board itself never pays for history payloads.
  const { data: history = [], isLoading: historyLoading } = useQuery({
    queryKey: ["appointment-status-history", appt?.id],
    queryFn: () => fetchAppointmentStatusHistory(appt!.id),
    enabled: !!appt,
    staleTime: 30_000,
  });

  // Raw status -> human stage label (columns.* for board stages, dedicated
  // keys for the terminal states that have no column).
  const stageLabel = (status: string | null | undefined): string => {
    switch (String(status || "").toLowerCase()) {
      case "pending":
      case "confirmed":
      case "waiting":
        return t("columns.waiting.title");
      case "in_progress":
        return t("columns.in_service.title");
      case "completed":
        return t("columns.review.title");
      case "ready_for_payment":
        return t("columns.cashier.title");
      case "done":
        return t("details.history_done");
      case "cancelled":
      case "auto_cancelled":
        return t("details.history_cancelled");
      case "no_show":
        return t("details.history_no_show");
      default:
        return status ?? "";
    }
  };

  const dotClass = (status: string): string => {
    switch (String(status || "").toLowerCase()) {
      case "waiting":
      case "pending":
      case "confirmed":
        return "bg-warning";
      case "in_progress":
        return "bg-accent";
      case "completed":
      case "done":
        return "bg-success";
      case "ready_for_payment":
        return "bg-info";
      case "cancelled":
      case "auto_cancelled":
      case "no_show":
        return "bg-danger";
      default:
        return "bg-content-secondary";
    }
  };

  const act = (fn: () => void) => () => {
    fn();
    onClose();
  };

  return (
    <Dialog open={!!appt} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-[440px] bg-raised border-none text-content rounded-3xl shadow-premium max-h-[90vh] overflow-y-auto custom-scrollbar p-5 sm:p-6">
        {appt && (
          <>
            <DialogHeader>
              <DialogTitle className="text-lg font-black">
                {appt.customer_name || t("card.unknown_customer")}
              </DialogTitle>
              <DialogDescription className="font-bold text-content-secondary">
                {t("details.title")}
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-2">
              <div className="flex flex-wrap items-center gap-2">
                {appt.customer_phone ? (
                  <a
                    href={`tel:${appt.customer_phone}`}
                    dir="ltr"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-sunken border border-line/40 px-2.5 py-1.5 text-xs font-black tabular-nums hover:text-accent"
                  >
                    <Phone size={12} /> {appt.customer_phone}
                  </a>
                ) : null}
                {appt.booking_source === "online" && (
                  <Badge className="bg-info-bg text-info-content border border-info-line text-[11px] font-black">
                    {t("card.online_badge")}
                  </Badge>
                )}
                {showWait && (
                  <Badge
                    className={
                      waitMins > 20
                        ? "bg-danger-bg text-danger border-danger-line text-[11px] font-black"
                        : waitMins > 10
                          ? "bg-warning-bg text-warning-content border-warning-line text-[11px] font-black"
                          : "bg-success-bg text-success-content border-success-line text-[11px] font-black"
                    }
                  >
                    <Timer size={13} className="ms-1" />
                    {t("details.waiting_for", { mins: waitMins })}
                  </Badge>
                )}
              </div>

              <dl className="space-y-2 text-xs font-bold">
                <div className="flex items-center justify-between gap-3">
                  <dt className="flex items-center gap-1.5 text-content-secondary">
                    <User size={13} /> {t("card.barber_label")}
                  </dt>
                  <dd className="font-black">{appt.barber_name || t("card.barber_auto")}</dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="flex items-center gap-1.5 text-content-secondary">
                    <Clock size={13} /> {t("details.appointment_time")}
                  </dt>
                  <dd className="font-black tabular-nums">
                    {formatLocalDateTime(
                      appt.appointment_date && appt.appointment_time
                        ? `${appt.appointment_date}T${String(appt.appointment_time).slice(0, 5)}:00`
                        : null,
                      i18n.language,
                    ) || "—"}
                  </dd>
                </div>
                {formatDateTime(appt.checked_in_at, i18n.language) && (
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-content-secondary">{t("details.checked_in_at")}</dt>
                    <dd className="font-black tabular-nums">
                      {formatDateTime(appt.checked_in_at, i18n.language)}
                    </dd>
                  </div>
                )}
                {formatDateTime(appt.started_at, i18n.language) && (
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-content-secondary">{t("details.started_at")}</dt>
                    <dd className="font-black tabular-nums">
                      {formatDateTime(appt.started_at, i18n.language)}
                    </dd>
                  </div>
                )}
              </dl>

              <div className="rounded-2xl border border-line/50 bg-sunken/60 p-3">
                <h4 className="mb-2 flex items-center gap-1.5 text-[11px] font-black text-content-secondary">
                  <Scissors size={13} className="text-accent" /> {t("details.services")}
                </h4>
                {(appt.services ?? []).length === 0 ? (
                  <p className="text-xs font-bold text-content-secondary">
                    {t("details.no_services")}
                  </p>
                ) : (
                  <ul className="space-y-1.5 text-xs font-bold">
                    {(appt.services ?? []).map((s, i) => (
                      <li key={i} className="flex items-center justify-between gap-2">
                        <span className="truncate">
                          {s.service_name_snapshot || t("card.service_general")}
                          {(s.quantity ?? 1) > 1 && (
                            <span className="text-content-secondary"> ×{s.quantity}</span>
                          )}
                        </span>
                        <span className="tabular-nums font-black">
                          {formatCurrency(Number(s.price_snapshot ?? 0) * (s.quantity ?? 1))}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="mt-3 flex items-center justify-between border-t border-line/50 pt-2 text-xs">
                  <span className="font-bold text-content-secondary">
                    {t("details.total_estimated")}
                    {appt.total_estimated_duration_minutes
                      ? ` · ${appt.total_estimated_duration_minutes} ${t("details.minutes")}`
                      : ""}
                  </span>
                  <span className="text-base font-black tabular-nums text-success-content">
                    {formatCurrency(appt.total_estimated_price ?? 0)}
                  </span>
                </div>
              </div>

              {appt.notes && (
                <p className="rounded-2xl border border-warning-line bg-warning-bg p-3 text-xs font-bold text-warning-content">
                  {appt.notes}
                </p>
              )}

              {/* Audit timeline: every recorded stage transition, oldest
                  first, with who made it and when. */}
              <section aria-label={t("details.history_title")}>
                <h4 className="mb-2 flex items-center gap-1.5 text-[11px] font-black text-content-secondary">
                  <History size={13} className="text-accent" /> {t("details.history_title")}
                </h4>
                {historyLoading ? (
                  <p className="text-xs font-bold text-content-secondary">
                    {t("details.history_loading")}
                  </p>
                ) : history.length === 0 ? (
                  <p className="text-xs font-bold text-content-secondary">
                    {t("details.history_empty")}
                  </p>
                ) : (
                  <ol className="relative ms-2 space-y-3 border-s border-line ps-4">
                    {history.map((entry) => (
                      <li key={entry.id} className="relative">
                        <span
                          aria-hidden="true"
                          className={`absolute -start-[1.32rem] top-1 h-2.5 w-2.5 rounded-full ring-2 ring-raised ${dotClass(entry.to_status)}`}
                        />
                        <p className="text-xs font-black text-content">
                          {entry.from_status
                            ? t("details.history_transition", {
                                from: stageLabel(entry.from_status),
                                to: stageLabel(entry.to_status),
                              })
                            : stageLabel(entry.to_status)}
                        </p>
                        <p className="mt-0.5 text-[11px] font-bold text-content-secondary tabular-nums">
                          {[
                            formatDateTime(entry.created_at, i18n.language),
                            entry.changed_by_name
                              ? t("details.history_by", { name: entry.changed_by_name })
                              : null,
                            entry.reason,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      </li>
                    ))}
                  </ol>
                )}
              </section>
            </div>

            {/* Sticky footer: stage actions stay reachable while the
                details/history above scroll inside the drawer. */}
            <DialogFooter className="sticky bottom-0 flex flex-col gap-2 bg-raised pb-1 pt-3">
              {status === "ready_for_payment" && canOpenPOS(role) && (
                <Button
                  onClick={() => onOpenPOS?.(appt)}
                  className="h-11 w-full rounded-xl bg-info text-white font-black text-xs shadow-lg shadow-info/20"
                >
                  <ArrowUpRight size={15} className="ms-1" />
                  {t("card.action_open_pos")}
                </Button>
              )}
              {nextAction && canMoveTo(role, status, nextAction.status) && (
                <Button
                  onClick={act(() => onUpdateStatus(appt.id, nextAction.status))}
                  className="h-11 w-full rounded-xl bg-accent text-white font-black text-xs shadow-lg shadow-accent/20"
                >
                  {nextAction.label}
                </Button>
              )}
              <div className="flex gap-2">
                <Button
                  variant="ghost"
                  onClick={act(() => onEdit(appt))}
                  className="h-11 flex-1 rounded-xl border border-line/40 text-[11px] font-black text-content-secondary hover:text-accent"
                >
                  <Edit3 size={13} className="ms-1" /> {t("card.action_edit")}
                </Button>
                {canAssignBarber(role) && (
                  <Button
                    variant="ghost"
                    onClick={() => {
                      onClose();
                      onReassign(appt);
                    }}
                    className="h-11 flex-1 rounded-xl border border-dashed border-line/40 text-[11px] font-black text-content-secondary hover:text-accent"
                  >
                    <RefreshCw size={13} className="ms-1" /> {t("card.action_reassign")}
                  </Button>
                )}
                {canCancelAppointment(role, status) && (
                  <Button
                    variant="ghost"
                    onClick={() => {
                      onClose();
                      onCancel(appt);
                    }}
                    className="h-11 flex-1 rounded-xl border border-danger-line text-[11px] font-black text-danger hover:bg-danger hover:text-white"
                  >
                    <Trash2 size={13} className="ms-1" /> {t("card.action_cancel")}
                  </Button>
                )}
              </div>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
