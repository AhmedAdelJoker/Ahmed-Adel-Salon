/** Reception AppointmentCard (moved from ReceptionBoard page, no logic changes). */
import { motion } from "framer-motion";
import { ArrowUpRight, CheckCircle2, ChevronLeft, Clock, Edit3, GripVertical, Move, Phone, Play, RefreshCw, Timer, Trash2, UserCheck, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Badge } from "@/components/ui/badge";
import { EmployeeAvatar } from "@/components/shared/EmployeeAvatar";
import { cn, formatTime12h } from "@/lib/core/utils";
import { getWaitMinutes } from "@/features/reception/utils/wait";
import { useTranslation } from "react-i18next";

// Column keys + the status each column's drop target writes (mirrors the
// board's COLUMNS targetStatus values, kept local so the card does not
// depend on the Arabic-hardcoded column titles).
const MOVE_TARGETS = [
  { key: "waiting", status: "waiting" },
  { key: "in_service", status: "in_progress" },
  { key: "review", status: "completed" },
  { key: "cashier", status: "ready_for_payment" },
] as const;

export default function AppointmentCard({
  appt,
  col,
  now,
  dragging,
  onEdit,
  onCancel,
  onReassign,
  onUpdateStatus,
}: any) {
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

  return (
    <motion.div
      layout
      draggable
      tabIndex={0}
      role="group"
      aria-label={`${appt.customer_name || t("card.unknown_customer")} — ${timeLabel}`}
      onKeyDown={(e) => {
        // Keyboard path to the edit/reassign dialog (drag is mouse-only).
        if (e.key === "Enter" && (e.target === e.currentTarget || (e.target as HTMLElement).tagName === "DIV")) {
          e.preventDefault();
          onEdit?.();
        }
      }}
      onDragStart={(e) => {
        const dragEvent = e as unknown as React.DragEvent;
        dragEvent.dataTransfer.setData("text/plain", String(appt.id));
        dragEvent.dataTransfer.effectAllowed = "move";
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
        "p-3 sm:p-4 bg-raised border border-line/60 rounded-xl sm:rounded-[1.5rem] flex flex-col gap-3 sm:gap-4 transition-all duration-300 relative overflow-hidden group shadow-soft hover:shadow-premium hover:border-accent/30 cursor-grab active:cursor-grabbing",
        dragging && "opacity-60 ring-2 ring-accent/30 shadow-2xl",
      )}
    >
      {/* Drag Handle */}
      <div className="absolute top-3 left-3 text-content-secondary/30 opacity-0 group-hover:opacity-100 transition-opacity">
        <GripVertical size={16} />
      </div>

      {/* Top Row */}
      <div className="flex justify-between items-start gap-3 pt-1">
        <div className="min-w-0 space-y-2 flex-1">
          <h4 className="font-black text-base text-content truncate leading-tight group-hover:text-accent transition-colors">
            {appt.customer_name || t("card.unknown_customer")}
          </h4>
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
          <div className="flex flex-wrap gap-1.5">
            {(appt.services || []).map((s, i) => (
              <Badge
                key={i}
                variant="outline"
                className="text-[10px] font-black text-content-secondary flex items-center gap-1.5 uppercase tracking-tighter bg-sunken border-line/40 px-2 py-0.5 rounded-lg"
                title={s.service_name_snapshot || t("card.service_general")}
              >
                <Zap size={10} className="text-accent" />{" "}
                {s.service_name_snapshot || t("card.service_general")}
              </Badge>
            ))}
          </div>
        </div>

        <div className="flex flex-col items-end gap-2 shrink-0">
          <div className="flex items-center gap-1.5 text-[11px] font-black text-content bg-sunken px-3 py-1 rounded-xl border border-line/40 shadow-sm tabular-nums">
            <Clock size={12} className="text-accent" />
            {timeLabel}
          </div>
          {isOnline && (
            <Badge className="bg-sky-500/10 text-sky-600 dark:text-sky-400 text-[9px] font-black h-5 px-2 rounded-lg border border-sky-500/20">
              ONLINE
            </Badge>
          )}
          {waitLabel && (
            <Badge
              className={cn(
                "text-[9px] font-black h-5 px-2 rounded-lg border",
                (waitMins ?? 0) > 20
                  ? "bg-danger-bg text-danger border-danger-line"
                  : (waitMins ?? 0) > 10
                    ? "bg-warning-bg text-warning border-warning-line"
                    : "bg-success-bg text-success border-success-line",
              )}
            >
              <Timer size={10} className="ms-1" />
              {waitLabel}
            </Badge>
          )}
        </div>
      </div>

      {/* Barber Row */}
      <div className="flex items-center justify-between p-3 bg-sunken/50 rounded-[1.25rem] border border-line/40 group-hover:bg-raised group-hover:border-accent/10 transition-all duration-300">
        <div className="flex items-center gap-2.5 min-w-0">
          <EmployeeAvatar
            name={appt.barber_name}
            size="sm"
            className="h-8 w-8 shrink-0"
           imageUrl={undefined} role={undefined} />
          <div className="min-w-0">
            <p className="text-[9px] font-black text-content-secondary uppercase leading-none mb-1 tracking-widest" title={t("card.barber_label")}>
              {t("card.barber_label")}
            </p>
            <p
              className="text-xs font-black text-content truncate group-hover:text-accent transition-colors"
              title={appt.barber_name || t("card.barber_auto")}
            >
              {appt.barber_name || t("card.barber_auto")}
            </p>
          </div>
        </div>
        <ChevronLeft
          size={14}
          className="text-content-secondary group-hover:text-accent transition-all group-hover:translate-x-[-2px] shrink-0"
        />
      </div>

      {/* Actions */}
      <div className="pt-1 space-y-2.5">
        {col.key === "waiting" &&
          status !== "done" &&
          status !== "cancelled" && (
            <>
              {status === "waiting" ? (
                <Button
                  onClick={() => onUpdateStatus(appt.id, "in_progress")}
                  className="w-full h-11 rounded-xl bg-indigo-600 text-white shadow-lg shadow-indigo-600/20 font-black text-xs hover:scale-[1.02] transition-all"
                >
                  <Play size={15} className="ms-2" fill="currentColor" /> {t("card.action_direct_barber")}
                </Button>
              ) : (
                <Button
                  onClick={() => onUpdateStatus(appt.id, "waiting")}
                  className="w-full h-11 rounded-xl bg-warning text-white shadow-lg shadow-warning/20 font-black text-xs hover:scale-[1.02] transition-all"
                >
                  <UserCheck size={15} className="ms-2" /> {t("card.action_confirm_arrival")}
                </Button>
              )}

              <div className="flex gap-2">
                <Button
                  variant="ghost"
                  onClick={onEdit}
                  className="flex-1 h-10 rounded-xl bg-white dark:bg-white/5 text-content-secondary hover:text-accent border border-line/40 transition-all flex items-center justify-center gap-2 text-[11px] font-black"
                >
                  <Edit3 size={13} className="text-accent" /> {t("card.action_edit")}
                </Button>
                <Button
                  variant="ghost"
                  onClick={onCancel}
                  className="flex-1 h-10 rounded-xl bg-danger text-danger hover:bg-danger hover:text-white border border-danger-line transition-all flex items-center justify-center gap-2 text-[11px] font-black"
                >
                  <Trash2 size={13} /> {t("card.action_cancel")}
                </Button>
              </div>
            </>
          )}

        {col.key === "in_service" && (
          <Button
            onClick={() => onUpdateStatus(appt.id, "completed")}
            className="w-full h-11 rounded-xl bg-indigo-500 text-white shadow-lg shadow-indigo-500/20 font-black text-xs hover:scale-[1.02] transition-all"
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
          <div className="w-full h-11 rounded-xl bg-sky-500/5 border border-sky-500/20 flex items-center justify-center gap-3">
            <div className="w-2 h-2 rounded-full bg-sky-500 animate-pulse" />
            <span className="text-[10px] font-black text-sky-600 dark:text-sky-400">
              {t("card.status_collecting")}
            </span>
          </div>
        )}

        <div className="flex gap-2">
          <Button
            variant="ghost"
            onClick={onReassign}
            className="flex-1 h-10 text-[11px] font-black text-content-secondary hover:text-accent hover:bg-white/5 rounded-xl border border-dashed border-line/40 hover:border-accent/40 transition-all"
          >
            <RefreshCw size={13} className="ms-2" /> {t("card.action_reassign")}
          </Button>
          {/* Keyboard/no-drag path to any column: drag-and-drop is mouse-only,
              so every card also offers the same move as a plain menu. */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                aria-label={t("card.move_to")}
                className="h-10 px-3 text-[11px] font-black text-content-secondary hover:text-accent hover:bg-white/5 rounded-xl border border-dashed border-line/40 hover:border-accent/40 transition-all"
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
