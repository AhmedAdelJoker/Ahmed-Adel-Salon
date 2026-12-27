/**
 * The one appointment-card visual language.
 *
 * Three surfaces render an appointment card (the schedule grid, the reception
 * board and the barber list) and each had grown its own shell, status badge,
 * time chip and service chips with slightly different weights, radii and text
 * sizes. They keep their layouts and behaviour; they share these atoms so a
 * status or a time reads the same everywhere and changes once.
 */
import { Clock, StickyNote, Timer, Wallet } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { cn, formatCurrency, formatTime12h } from "@/lib/core/utils";
import { canonicalStatus, statusLabel } from "@/lib/barberStatus";

export function appointmentCardShell({
  size = "md",
  className,
}: {
  size?: "sm" | "md";
  className?: string;
} = {}) {
  return cn(
    "group relative flex flex-col gap-3 border border-line/60 bg-raised p-3 sm:p-4 shadow-soft transition-all duration-300 hover:border-accent/30 hover:shadow-premium",
    size === "sm" ? "rounded-xl" : "rounded-xl sm:rounded-[1.5rem]",
    className,
  );
}

const STATUS_TONE: Record<string, string> = {
  pending: "bg-warning-bg text-warning border-warning-line",
  confirmed: "bg-warning-bg text-warning border-warning-line",
  waiting: "bg-warning-bg text-warning border-warning-line",
  "in-service": "bg-info-bg text-info-content border-info-line",
  in_progress: "bg-info-bg text-info-content border-info-line",
  ready_for_payment: "bg-success-bg text-success border-success-line",
  completed: "bg-success-bg text-success border-success-line",
  done: "bg-success-bg text-success border-success-line",
  cancelled: "bg-danger-bg text-danger border-danger-line",
  no_show: "bg-danger-bg text-danger border-danger-line",
};

export function AppointmentStatusBadge({
  status,
  label,
  className,
}: {
  status?: string | null;
  label?: string;
  className?: string;
}) {
  const key = canonicalStatus(status);
  return (
    <Badge
      variant="outline"
      className={cn(
        "h-5 shrink-0 rounded-lg border px-2 text-xs font-bold",
        STATUS_TONE[key] ?? "border-line bg-sunken text-content-secondary",
        className,
      )}
    >
      {label ?? statusLabel(status)}
    </Badge>
  );
}

export function AppointmentTimeChip({
  time,
  duration,
  durationLabel,
  className,
}: {
  time?: string | null;
  duration?: number | null;
  durationLabel?: string;
  className?: string;
}) {
  const { t } = useTranslation("bookings");
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-line/40 bg-raised/80 px-2 py-1 text-xs font-bold tabular-nums text-content",
        className,
      )}
    >
      <Clock size={12} className="shrink-0 text-accent" />
      {formatTime12h(String(time || "").slice(0, 5)) || "—"}
      {duration != null && duration > 0 && (
        <span className="font-medium text-content-secondary">
          ({duration} {durationLabel ?? t("card.minutesShort")})
        </span>
      )}
    </span>
  );
}

export function AppointmentServiceChips({
  labels,
  limit = 3,
  moreLabel,
  className,
}: {
  labels?: Array<string | null | undefined>;
  limit?: number;
  moreLabel?: (count: number) => string;
  className?: string;
}) {
  const list = (labels || []).filter(Boolean) as string[];
  if (list.length === 0) return null;
  return (
    <div className={cn("flex flex-wrap items-center gap-1", className)}>
      {list.slice(0, limit).map((label, i) => (
        <span
          key={`${label}-${i}`}
          className="inline-flex max-w-full items-center truncate rounded-lg border border-line/40 bg-sunken px-2 py-0.5 text-xs font-bold text-content-secondary"
        >
          {label}
        </span>
      ))}
      {list.length > limit && (
        <span className="rounded-lg border border-line/40 bg-sunken px-2 py-0.5 text-xs font-bold text-content-secondary">
          {moreLabel
            ? moreLabel(list.length - limit)
            : `+${list.length - limit}`}
        </span>
      )}
    </div>
  );
}

export function AppointmentMetaLine({
  duration,
  price,
  hasNotes,
  minutesLabel,
  className,
}: {
  duration?: number;
  price?: number;
  hasNotes?: boolean;
  minutesLabel?: string;
  className?: string;
}) {
  const { t } = useTranslation("bookings");
  if (!duration && !price && !hasNotes) return null;
  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-bold text-content-secondary",
        className,
      )}
    >
      {duration ? (
        <span className="flex items-center gap-1 tabular-nums">
          <Timer size={12} className="text-content-tertiary" />
          {duration} {minutesLabel ?? t("card.minutesShort")}
        </span>
      ) : null}
      {price ? (
        <span className="flex items-center gap-1 tabular-nums">
          <Wallet size={12} className="text-content-tertiary" />
          {formatCurrency(price)}
        </span>
      ) : null}
      {hasNotes ? (
        <span title={t("details.notes")} aria-label={t("details.notes")}>
          <StickyNote size={12} className="text-warning" />
        </span>
      ) : null}
    </div>
  );
}
