import { useTranslation } from "react-i18next";
import { CheckCircle2, Clock, Timer } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn, formatCurrency, formatNumber } from "@/lib/core/utils";
import { salonTime } from "@/lib/format/salonTime";
import {
  calcShiftDurationMinutes,
  formatDurationShort,
  getShiftDisplayName,
  getShiftInitial,
} from "./utils";
import type { DailySummaryShift } from "./types";
import type { DailySummaryLabels } from "./labels";

export interface ShiftRowProps {
  shift: DailySummaryShift;
  labels: DailySummaryLabels;
  /**
   * The day's revenue — the denominator of the shift's share-of-day bar.
   *
   * It is the same figure the headline shows, so the bars add up to 100%.
   */
  daySales: number;
}

/**
 * One structured row per shift: identity + time window on the start side,
 * money figures on the end side, a share-of-day bar underneath.
 *
 * Rendered as a plain list row inside the shifts panel — NOT a nested card.
 * The clock is the salon's, not the browser's.
 */
export function ShiftRow({ shift, labels, daySales }: ShiftRowProps) {
  const { t } = useTranslation("owner");
  const isOpen = shift.status === "open";
  const fallbackName = t("dailyFeature.shiftFallback", { id: shift.id });
  const name = getShiftDisplayName(shift, fallbackName);
  const openingTime = salonTime(shift.opened_at);
  const closingTime = shift.closed_at ? salonTime(shift.closed_at) : null;
  const durationMin = calcShiftDurationMinutes(shift.opened_at, shift.closed_at);
  const durationLabel =
    durationMin === null
      ? null
      : formatDurationShort(durationMin, labels.hoursAbbr, labels.minutesAbbr);

  const sales = Number(shift.total_sales || 0);
  const invoices = Number(shift.invoice_count || 0);
  const share =
    daySales > 0 ? Math.min(100, Math.max(0, (sales / daySales) * 100)) : 0;

  const openingCash =
    shift.opening_cash != null ? formatCurrency(shift.opening_cash) : null;
  const closingCash =
    shift.actual_closing_cash != null
      ? formatCurrency(shift.actual_closing_cash)
      : null;
  const surplusSign =
    shift.actual_closing_cash != null && shift.expected_closing_cash != null
      ? Number(shift.actual_closing_cash) -
        Number(shift.expected_closing_cash)
      : null;
  const surplusLabel =
    surplusSign !== null && Math.abs(surplusSign) > 0.01
      ? surplusSign > 0
        ? labels.surplus
        : labels.shortage
      : null;
  const hasCashData = openingCash !== null || closingCash !== null;

  return (
    <li
      className="min-w-0 border-t border-line-subtle pt-3 first:border-t-0 first:pt-0 print:break-inside-avoid"
      data-shift-id={shift.id}
    >
      <div className="flex min-w-0 flex-col gap-3 md:flex-row md:items-center md:justify-between">
        {/* Identity + time window */}
        <div className="flex min-w-0 items-center gap-3">
          <div
            aria-hidden="true"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-accent/15 bg-accent/10 font-display text-lg font-bold text-content-accent"
          >
            {getShiftInitial(shift, fallbackName)}
          </div>
          <div className="min-w-0">
            <h4 className="truncate text-sm font-bold leading-tight text-content">
              {name}
            </h4>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-label-sm font-semibold tabular-nums text-content-tertiary">
              <span className="inline-flex items-center gap-1.5">
                <Clock size={12} aria-hidden="true" />
                <span dir="ltr">{openingTime}</span>
              </span>
              {closingTime ? (
                <span className="inline-flex items-center gap-1.5 text-success-content">
                  <CheckCircle2 size={12} aria-hidden="true" />
                  <span dir="ltr">{closingTime}</span>
                </span>
              ) : null}
              {durationLabel ? (
                <span className="inline-flex items-center gap-1 rounded-md bg-inset px-1.5 py-0.5 text-label-sm font-bold text-content-secondary">
                  <Timer size={11} aria-hidden="true" />
                  {durationLabel}
                </span>
              ) : null}
            </div>
          </div>
        </div>

        {/* Money figures + status */}
        <div className="flex w-full min-w-0 flex-wrap items-center gap-x-4 gap-y-1.5 md:w-auto md:justify-end">
          <span className="min-w-0">
            <span className="block text-label-sm font-bold uppercase tracking-widest text-content-tertiary">
              {t("daily.sales")}
            </span>
            <span className="font-display text-sm font-bold leading-tight tabular-nums text-success-content">
              <span dir="ltr">{formatCurrency(sales)}</span>
            </span>
          </span>
          <span className="min-w-0">
            <span className="block text-label-sm font-bold uppercase tracking-widest text-content-tertiary">
              {t("daily.invoices")}
            </span>
            <span className="font-display text-sm font-bold leading-tight tabular-nums text-content">
              <span dir="ltr">{formatNumber(invoices)}</span>
            </span>
          </span>
          <Badge
            variant={isOpen ? "success" : "outline"}
            className={cn(
              "rounded-xl px-2.5 py-1.5 text-label-sm font-bold",
              !isOpen && "text-content-secondary",
            )}
          >
            {isOpen ? (
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 rounded-full bg-current motion-safe:animate-pulse"
              />
            ) : (
              <CheckCircle2 size={11} aria-hidden="true" />
            )}
            {isOpen ? t("daily.shiftOpen") : t("daily.shiftCompleted")}
          </Badge>
        </div>
      </div>

      {/* Cash drawer + surplus/shortage — data present only */}
      {hasCashData ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {openingCash ? (
            <span className="rounded-lg bg-inset px-2.5 py-1.5 text-label-sm font-bold">
              <span className="text-content-tertiary">{labels.openingCash} </span>
              <span className="font-display tabular-nums text-content" dir="ltr">
                {openingCash}
              </span>
            </span>
          ) : null}
          {closingCash ? (
            <span className="rounded-lg bg-inset px-2.5 py-1.5 text-label-sm font-bold">
              <span className="text-content-tertiary">{labels.closingCash} </span>
              <span
                className="font-display tabular-nums text-success-content"
                dir="ltr"
              >
                {closingCash}
              </span>
            </span>
          ) : null}
          {surplusLabel ? (
            <Badge
              variant={surplusLabel === labels.surplus ? "success" : "danger"}
              className="rounded-pill px-2.5 py-1 text-label-sm font-bold"
            >
              {surplusLabel}
            </Badge>
          ) : null}
        </div>
      ) : null}

      {/* Share-of-day sales bar — decorative, hidden in print */}
      <div className="mt-3 print:hidden">
        <div
          aria-hidden="true"
          className="h-1 min-w-0 flex-1 overflow-hidden rounded-full bg-inset"
        >
          <div
            className="h-full rounded-full bg-accent-500/70 transition-all duration-slow"
            style={{ width: `${share}%` }}
          />
        </div>
        <span className="mt-1.5 block w-full text-end text-label-sm font-bold tabular-nums text-content-tertiary">
          <span dir="ltr">{Math.round(share)}%</span>
          <span className="sr-only"> {labels.shareOfDay}</span>
        </span>
      </div>
    </li>
  );
}

export default ShiftRow;
