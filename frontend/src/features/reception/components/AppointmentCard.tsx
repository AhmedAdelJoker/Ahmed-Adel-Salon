/**
 * Reception appointment card.
 *
 * Two layouts share one component (and one draggable root):
 * - waiting: a wide horizontal triage row for fast queue scanning;
 * - in_service/review/cashier: a compact vertical card, enriched with
 *   duration/price/notes meta so the stage data reads at a glance.
 */
import { motion } from "framer-motion";
import { memo } from "react";
import { useDraggable } from "@dnd-kit/core";
import { ArrowUpRight, CheckCircle2, Clock, Edit3, GripVertical, Move, Phone, Play, RefreshCw, StickyNote, Timer, Trash2, UserCheck, Wallet, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Badge } from "@/components/ui/badge";
import { EmployeeAvatar } from "@/components/shared/EmployeeAvatar";
import { cn, formatCurrency, formatTime12h } from "@/lib/core/utils";
import { getWaitMinutes } from "@/features/reception/utils/wait";
import { useTranslation } from "react-i18next";
import { COLUMNS } from "@/features/reception/constants";
import type { BoardColumnDef } from "@/features/reception/constants";
import type { ReceptionAppointment } from "@/features/reception/types";

// Move targets derive from COLUMNS (the board's single stage source)
// instead of a second hand-kept copy that can drift from it.
const MOVE_TARGETS = COLUMNS.map((c) => ({ key: c.key, status: c.targetStatus }));

function AppointmentCard({
  appt,
  col,
  now,
  dragging,
  onEdit,
  onCancel,
  onReassign,
  onUpdateStatus,
  onOpenDetails,
}: {
  appt: ReceptionAppointment;
  col: BoardColumnDef;
  now: number;
  dragging: boolean;
  onEdit: (appt: ReceptionAppointment) => void;
  onCancel: (appt: ReceptionAppointment) => void;
  onReassign: (appt: ReceptionAppointment) => void;
  onUpdateStatus: (apptId: number, status: string) => void;
  onOpenDetails?: (appt: ReceptionAppointment) => void;
}) {
  // dnd-kit draggable (mouse/touch/keyboard). The source card stays in its
  // column (dimmed); a DragOverlay in the board follows the pointer.
  const { attributes, listeners, setNodeRef } = useDraggable({ id: appt.id });
  const { t } = useTranslation("reception");
  const isOnline = appt.booking_source === "online";
  const status = String(appt.status || "").toLowerCase();
  const waitMins = getWaitMinutes(appt, now);
  const waitLabel =
    waitMins == null || waitMins < 0
      ? null
      : waitMins < 1
        ? t("card.waiting_now")
        : waitMins < 60
          ? t("card.waiting_minutes", { mins: waitMins })
          : waitMins % 60
            ? t("card.waiting_hours", { h: Math.floor(waitMins / 60), m: waitMins % 60 })
            : t("card.waiting_hours_only", { h: Math.floor(waitMins / 60) });
  const timeLabel = appt.appointment_time
    ? formatTime12h(String(appt.appointment_time).slice(0, 5))
    : "—";
  // Estimated duration/price were invisible on the card before (only in
  // the details drawer) — reception needs them while scanning the queue.
  const metaDuration =
    appt.total_estimated_duration_minutes ||
    (appt.services || []).reduce(
      (sum, s) => sum + (s.duration_snapshot_minutes || 0) * (s.quantity || 1),
      0,
    );
  const metaPrice = Number(appt.total_estimated_price || 0);
  const hasNotes = Boolean(appt.notes?.trim());
  // Explicit queue state for the waiting column (it groups three raw
  // statuses behind one column title, and reception must tell them apart).
  const statusLabel =
    status === "pending"
      ? t("card.status_pending")
      : status === "confirmed"
        ? t("card.status_confirmed")
        : t("card.status_waiting");

  // Shared fragments for both card layouts. The waiting column renders a
  // wide triage row (rail + compact lines); the other three keep the
  // stacked card but reuse the same pieces, enriched with price/duration.
  const nameNode = onOpenDetails ? (
    <button
      type="button"
      title={`${appt.customer_name || t("card.unknown_customer")} — ${t("card.view_details")}`}
      onClick={(e) => {
        e.stopPropagation();
        onOpenDetails(appt);
      }}
      onDragStart={(e) => e.preventDefault()}
      className={cn(
        "block max-w-full text-start font-black text-base text-content leading-tight group-hover:text-accent transition-colors hover:underline underline-offset-4",
        // Waiting scans truncate to one line; operational columns wrap
        // long names to two lines so identity is never lost.
        col.key === "waiting" ? "truncate" : "line-clamp-2",
      )}
    >
      {appt.customer_name || t("card.unknown_customer")}
    </button>
  ) : (
    <h4
      className={cn(
        "font-black text-base text-content leading-tight group-hover:text-accent transition-colors",
        col.key === "waiting" ? "truncate" : "line-clamp-2",
      )}
    >
      {appt.customer_name || t("card.unknown_customer")}
    </h4>
  );

  const phoneNode = (
    <div className="flex items-center gap-2 text-[11px] font-bold text-content-secondary min-w-0">
      <Phone size={12} className="text-content-secondary/60 shrink-0" />
      {appt.customer_phone ? (
        <a
          href={`tel:${appt.customer_phone}`}
          className="truncate hover:text-accent hover:underline underline-offset-2"
          dir="ltr"
          title={appt.customer_phone}
          onClick={(e) => e.stopPropagation()}
          onDragStart={(e) => e.preventDefault()}
        >
          {appt.customer_phone}
        </a>
      ) : (
        <span className="truncate" dir="ltr">
          {t("card.phone_unavailable")}
        </span>
      )}
    </div>
  );

  const onlineBadge = isOnline ? (
    <Badge className="bg-info-bg text-info-content text-[11px] font-black h-5 px-2 rounded-lg border border-info-line">
      {t("card.online_badge")}
    </Badge>
  ) : null;

  const waitBadge =
    waitLabel && (col.key === "waiting" || col.key === "in_service") ? (
      <Badge
        className={cn(
          "text-[11px] font-black h-5 px-2 rounded-lg border",
          (waitMins ?? 0) > 20
            ? "bg-danger-bg text-danger border-danger-line"
            : (waitMins ?? 0) > 10
              ? "bg-warning-bg text-warning border-warning-line"
              : "bg-success-bg text-success border-success-line",
        )}
      >
        <Timer size={13} className="ms-1" />
        {waitLabel}
      </Badge>
    ) : null;

  const serviceChips = (limit: number) => (
    <>
      {(appt.services || []).slice(0, limit).map((s, i) => (
        <Badge
          key={i}
          variant="outline"
          className="text-[11px] font-black text-content-secondary flex items-center gap-1.5 uppercase tracking-tighter bg-sunken border-line/40 px-2 py-0.5 rounded-lg"
          title={s.service_name_snapshot || t("card.service_general")}
        >
          <Zap size={13} className="text-accent" />{" "}
          {s.service_name_snapshot || t("card.service_general")}
        </Badge>
      ))}
      {(appt.services?.length ?? 0) > limit && (
        <Badge
          variant="outline"
          className="text-[11px] font-black text-content-secondary bg-sunken border-line/40 px-2 py-0.5 rounded-lg"
        >
          {t("card.more_services", { count: (appt.services?.length ?? 0) - limit })}
        </Badge>
      )}
    </>
  );

  // Duration + estimated price + notes flag — the data reception quotes
  // to the customer, previously only visible inside the details drawer.
  const metaLine =
    metaDuration > 0 || metaPrice > 0 || hasNotes ? (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-bold text-content-secondary">
        {metaDuration > 0 && (
          <span className="flex items-center gap-1 tabular-nums" title={t("details.duration")}>
            <Timer size={13} className="text-content-tertiary" />
            {metaDuration} {t("details.minutes")}
          </span>
        )}
        {metaPrice > 0 && (
          <span className="flex items-center gap-1 tabular-nums" title={t("details.total_estimated")}>
            <Wallet size={13} className="text-content-tertiary" />
            {formatCurrency(metaPrice)}
          </span>
        )}
        {hasNotes && (
          <span title={t("card.notes_indicator")} aria-label={t("card.notes_indicator")}>
            <StickyNote size={12} className="text-warning-content" />
          </span>
        )}
      </div>
    ) : null;

  return (
    <motion.div
      layout
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      role="group"
      aria-label={`${appt.customer_name || t("card.unknown_customer")} — ${timeLabel}`}
      onKeyDown={(e) => {
        // Keyboard path to the edit dialog (dnd-kit's own keyboard sensor
        // handles Space-to-lift; Enter opens details instead).
        if (e.key === "Enter" && (e.target === e.currentTarget || (e.target as HTMLElement).tagName === "DIV")) {
          e.preventDefault();
          onEdit(appt);
        }
      }}
      initial={{ opacity: 0, y: 14, scale: 0.97 }}
      animate={{
        opacity: 1,
        y: 0,
        scale: 1,
        rotate: dragging ? 1.5 : 0,
      }}
      exit={{ opacity: 0, scale: 0.92 }}
      whileHover={{ y: -3 }}
      className={cn(
        // One fixed height for every card in every column: identical
        // boxes aligned in a symmetric grid, actions pinned to the
        // bottom (mt-auto below). Internal layouts are compacted to
        // fit this height with all data visible (no clipping).
        "p-3 sm:p-4 bg-raised border border-line/60 rounded-xl sm:rounded-[1.5rem] flex flex-col gap-3 transition-all duration-300 relative overflow-hidden group shadow-soft hover:shadow-premium hover:border-accent/30 cursor-grab active:cursor-grabbing h-[380px]",
        dragging && "opacity-60 ring-2 ring-accent/30 shadow-2xl",
      )}
    >
      {/* Drag Handle */}
      <div className="pointer-events-none absolute top-3 start-3 text-content-secondary/30 opacity-0 group-hover:opacity-100 transition-opacity">
        <GripVertical size={16} />
      </div>

      {col.key === "waiting" ? (
        // Wide triage row: rail + identity/meta/barber lines in one
        // compact block, so the queue scans in about half the height.
        <div className="flex gap-3">
          <div
            className={cn("w-1.5 shrink-0 self-stretch rounded-full", col.theme.dot)}
            aria-hidden="true"
          />
          <div className="flex min-w-0 flex-1 flex-col gap-1.5 pt-0.5">
            {/* Name at full width: the clock used to sit beside it and
                truncated long Arabic names at equal column width. */}
            {nameNode}
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-line/40 bg-sunken px-2 py-1 text-[11px] font-black text-content-secondary">
                <span
                  className={cn("h-2 w-2 shrink-0 rounded-full", col.theme.dot)}
                  aria-hidden="true"
                />
                {statusLabel}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-line/40 bg-sunken px-2 py-1 text-[11px] font-black tabular-nums text-content">
                <Clock size={13} className="text-accent" />
                {timeLabel}
              </span>
              {onlineBadge}
              {waitBadge}
            </div>
            <div className="min-w-0">{phoneNode}</div>
            <div className="flex flex-wrap items-center gap-1.5">
              {serviceChips(3)}
              {metaLine && <div className="ms-auto">{metaLine}</div>}
            </div>
            {hasNotes && (
              <p
                className="line-clamp-2 rounded-lg border border-warning-line bg-warning-bg px-2.5 py-1.5 text-[11px] font-bold text-warning-content"
                title={appt.notes ?? undefined}
              >
                {appt.notes}
              </p>
            )}
            <div className="flex min-w-0 items-center gap-2">
              <EmployeeAvatar
                name={appt.barber_name}
                size="sm"
                className="h-7 w-7 shrink-0"
                imageUrl={undefined}
                role={undefined}
              />
              <span className="shrink-0 text-[11px] font-bold text-content-secondary">
                {t("card.barber_label")}
              </span>
              <p
                className="truncate text-xs font-black text-content"
                title={appt.barber_name || t("card.barber_auto")}
              >
                {appt.barber_name || t("card.barber_auto")}
              </p>
            </div>
          </div>
        </div>
      ) : (
        <>
      {/* Stacked layout: name at full card width with the time/status
          badges on their own row below it. The old side-by-side header
          squeezed long Arabic names into a narrow column next to the
          badges, which read as overlapping/cramped text. */}
      <div className="space-y-2.5 pt-1">
        {nameNode}
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex items-center gap-1.5 text-[11px] font-black text-content bg-sunken px-3 py-1 rounded-xl border border-line/40 shadow-sm tabular-nums">
            <Clock size={12} className="text-accent" />
            {timeLabel}
          </div>
          {onlineBadge}
          {/* Elapsed-in-stage only reads correctly in waiting/in_service;
              in review/cashier it would show "since the booked slot". */}
          {waitBadge}
        </div>
        {phoneNode}
        <div className="flex flex-wrap items-center gap-1.5">
          {serviceChips(3)}
          {metaLine && <div className="ms-auto">{metaLine}</div>}
        </div>
      </div>

      {/* Barber inline (one line, same as the waiting layout): the old
          boxed two-line row cost ~26px that the fixed card height needs. */}
      <div className="flex min-w-0 items-center gap-2">
        <EmployeeAvatar
          name={appt.barber_name}
          size="sm"
          className="h-8 w-8 shrink-0"
          imageUrl={undefined}
          role={undefined}
        />
        <span className="shrink-0 text-[11px] font-bold text-content-secondary">
          {t("card.barber_label")}
        </span>
        <p
          className="truncate text-xs font-black text-content group-hover:text-accent transition-colors"
          title={appt.barber_name || t("card.barber_auto")}
        >
          {appt.barber_name || t("card.barber_auto")}
        </p>
      </div>
        </>
      )}

      {/* Actions — pinned to the card bottom (mt-auto) so tall uniform
          cards align their buttons across the column. */}
      <div className="mt-auto pt-3 space-y-2.5">
        {col.key === "waiting" &&
          status !== "done" &&
          status !== "cancelled" && (
            <>
              {/* One compact row: primary stage action flexes, edit/cancel
                  are icon buttons (44px targets, labelled for a11y) so the
                  wide card stays scannable instead of stacking 3 rows. */}
              <div className="flex gap-2">
                {status === "waiting" ? (
                  <Button
                    onClick={() => onUpdateStatus(appt.id, "in_progress")}
                    className="h-11 min-w-0 flex-1 rounded-xl bg-accent px-3 text-white shadow-lg shadow-accent/20 font-black text-xs hover:scale-[1.02] transition-all"
                  >
                    <Play size={15} className="ms-1 shrink-0" fill="currentColor" />
                    <span className="truncate">{t("card.action_direct_barber")}</span>
                  </Button>
                ) : (
                  <Button
                    onClick={() => onUpdateStatus(appt.id, "waiting")}
                    className="h-11 min-w-0 flex-1 rounded-xl bg-warning px-3 text-white shadow-lg shadow-warning/20 font-black text-xs hover:scale-[1.02] transition-all"
                  >
                    <UserCheck size={15} className="ms-1 shrink-0" />
                    <span className="truncate">{t("card.action_confirm_arrival")}</span>
                  </Button>
                )}
                <Button
                  variant="ghost"
                  onClick={() => onEdit(appt)}
                  aria-label={t("card.action_edit")}
                  title={t("card.action_edit")}
                  className="h-11 w-11 shrink-0 rounded-xl bg-white dark:bg-white/5 px-0 text-content-secondary hover:text-accent border border-line/40 transition-all"
                >
                  <Edit3 size={16} className="text-accent" />
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => onCancel(appt)}
                  aria-label={t("card.action_cancel")}
                  title={t("card.action_cancel")}
                  className="h-11 w-11 shrink-0 rounded-xl px-0 text-danger hover:bg-danger hover:text-white border border-danger-line transition-all"
                >
                  <Trash2 size={16} />
                </Button>
              </div>
            </>
          )}

        {col.key === "in_service" && (
          <Button
            onClick={() => onUpdateStatus(appt.id, "completed")}
            className="w-full h-11 rounded-xl bg-accent text-white shadow-lg shadow-accent/20 font-black text-xs hover:scale-[1.02] transition-all"
          >
            <CheckCircle2 size={15} className="ms-2" /> {t("card.action_complete")}
          </Button>
        )}

        {col.key === "review" && (
          <Button
            onClick={() => onUpdateStatus(appt.id, "ready_for_payment")}
            className="w-full h-11 rounded-xl bg-success text-white shadow-lg shadow-success/20 font-black text-xs hover:scale-[1.02] transition-all"
          >
            {t("card.action_ready_payment")} <ArrowUpRight size={15} className="me-2" />
          </Button>
        )}

        {col.key === "cashier" && (
          <div className="w-full h-11 rounded-xl bg-info-bg border border-info-line flex items-center justify-center gap-3">
            <div className="w-2 h-2 rounded-full bg-info animate-pulse" />
            <span className="text-[11px] font-black text-info-content">
              {t("card.status_collecting")}
            </span>
          </div>
        )}

        <div className="flex gap-2">
          <Button
            variant="ghost"
            onClick={() => onReassign(appt)}
            className="flex-1 h-11 text-[11px] font-black text-content-secondary hover:text-accent hover:bg-white/5 rounded-xl border border-dashed border-line/40 hover:border-accent/40 transition-all"
          >
            <RefreshCw size={13} className="ms-2" /> {t("card.action_reassign")}
          </Button>
          {/* No-drag path to any column (touch users who don't long-press,
              and keyboard users): the same move as a plain menu. */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                aria-label={t("card.move_to")}
                className="h-11 px-3 text-[11px] font-black text-content-secondary hover:text-accent hover:bg-white/5 rounded-xl border border-dashed border-line/40 hover:border-accent/40 transition-all"
              >
                <Move size={13} className="me-1" /> {t("card.move_to")}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {MOVE_TARGETS.filter((target) => target.key !== col?.key).map((target) => (
                <DropdownMenuItem
                  key={target.key}
                  onSelect={() => onUpdateStatus?.(appt.id, target.status)}
                >
                  {t(`columns.${target.key}.title`)}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </motion.div>
  );
}

// Memoized: BoardColumn passes stable handlers + the cached appointment
// object, so search typing / unrelated column updates don't re-render
// every card (the 30s `now` tick still refreshes wait badges).
export default memo(AppointmentCard);
