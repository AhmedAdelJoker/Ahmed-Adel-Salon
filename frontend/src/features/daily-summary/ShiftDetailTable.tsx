import { CheckCircle2, Clock, Timer } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { formatCurrency, formatNumber } from "@/lib/core/utils";
import { salonTime } from "@/lib/format/salonTime";
import { calcShiftDurationMinutes, formatDurationShort, getShiftDisplayName } from "./utils";
import type { DailySummaryShift } from "./types";
import type { DailySummaryLabels } from "./labels";

export interface ShiftDetailTableProps {
  shifts: DailySummaryShift[];
  labels: DailySummaryLabels;
  /** Fallback name when a shift has no signed user. */
  shiftNameFallback: (id: number) => string;
  /** Salon timezone label (for the caption). */
  timezone?: string;
}

/**
 * Detailed per-shift table for the whole day.
 *
 * Every shift on the day, with full detail: identity, open/close times,
 * duration, sales, invoices, cash drawer (opening / expected / actual /
 * difference), discount, and status. Reads the same `summary`-backed rows
 * the rest of the page uses; nothing is invented. RTL-safe (`text-start`),
 * numbers LTR-isolated, accessible table semantics.
 */
export function ShiftDetailTable({
  shifts,
  labels,
  shiftNameFallback,
  timezone,
}: ShiftDetailTableProps) {
  const { t } = useTranslation("owner");
  if (shifts.length === 0) {
    return null;
  }

  const num = (v: number | string | null | undefined) =>
    Number(v ?? 0) || 0;

  return (
    <div className="overflow-x-auto rounded-2xl border border-line">
      <table className="w-full min-w-[44rem] text-sm" role="table">
        <caption className="sr-only">{labels.shiftDetailsTitle}</caption>
        <thead className="bg-inset text-label-sm font-bold uppercase tracking-widest text-content-tertiary">
          <tr>
            <th scope="col" className="px-3 py-2.5 text-start">{labels.employee}</th>
            <th scope="col" className="px-3 py-2.5 text-start">{labels.openedAt}</th>
            <th scope="col" className="px-3 py-2.5 text-start">{labels.closedAt}</th>
            <th scope="col" className="px-3 py-2.5 text-start">{labels.duration}</th>
            <th scope="col" className="px-3 py-2.5 text-start">{t("daily.sales")}</th>
            <th scope="col" className="px-3 py-2.5 text-start">{labels.invoices}</th>
            <th scope="col" className="px-3 py-2.5 text-start">{labels.openingCash}</th>
            <th scope="col" className="px-3 py-2.5 text-start">{labels.closingCash}</th>
            <th scope="col" className="px-3 py-2.5 text-start">{labels.cashDifference}</th>
            <th scope="col" className="px-3 py-2.5 text-start">{labels.discountTotal}</th>
            <th scope="col" className="px-3 py-2.5 text-start">{labels.status}</th>
          </tr>
        </thead>
        <tbody>
          {shifts.map((shift) => {
            const isOpen = shift.status === "open";
            const name = getShiftDisplayName(shift, shiftNameFallback(shift.id));
            const durationMin = calcShiftDurationMinutes(shift.opened_at, shift.closed_at);
            const duration =
              durationMin === null
                ? "—"
                : formatDurationShort(durationMin, labels.hoursAbbr, labels.minutesAbbr);
            const expected = shift.expected_closing_cash;
            const actual = shift.actual_closing_cash;
            const diff =
              shift.cash_difference != null
                ? num(shift.cash_difference)
                : expected != null && actual != null
                  ? num(expected) - num(actual)
                  : null;
            return (
              <tr key={shift.id} className="border-t border-line-subtle" data-shift-id={shift.id}>
                <td className="px-3 py-2.5 font-bold text-content">{name}</td>
                <td className="px-3 py-2.5 tabular-nums text-content-secondary" dir="ltr">{salonTime(shift.opened_at)}</td>
                <td className="px-3 py-2.5 tabular-nums text-content-secondary" dir="ltr">
                  {shift.closed_at ? salonTime(shift.closed_at) : "—"}
                </td>
                <td className="px-3 py-2.5 tabular-nums text-content-secondary" dir="ltr">{duration}</td>
                <td className="px-3 py-2.5 font-bold tabular-nums text-success-content" dir="ltr">{formatCurrency(num(shift.total_sales))}</td>
                <td className="px-3 py-2.5 tabular-nums text-content" dir="ltr">{formatNumber(num(shift.invoice_count))}</td>
                <td className="px-3 py-2.5 tabular-nums text-content-secondary" dir="ltr">
                  {shift.opening_cash != null ? formatCurrency(num(shift.opening_cash)) : "—"}
                </td>
                <td className="px-3 py-2.5 tabular-nums text-content-secondary" dir="ltr">
                  {actual != null ? formatCurrency(num(actual)) : "—"}
                </td>
                <td className="px-3 py-2.5 tabular-nums" dir="ltr">
                  {diff == null ? (
                    <span className="text-content-tertiary">—</span>
                  ) : (
                    <span className={diff > 0.01 ? "text-success-content" : diff < -0.01 ? "text-danger-content" : "text-content-secondary"}>
                      {formatCurrency(diff)}
                    </span>
                  )}
                </td>
                <td className="px-3 py-2.5 tabular-nums text-content-secondary" dir="ltr">{formatCurrency(num(shift.discount_total))}</td>
                <td className="px-3 py-2.5">
                  <Badge variant={isOpen ? "success" : "outline"} className="rounded-pill px-2.5 py-1 text-label-sm font-bold">
                    {isOpen ? <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current motion-safe:animate-pulse" /> : <CheckCircle2 size={11} aria-hidden="true" />}
                    {isOpen ? labels.dayStateOpen : labels.dayStateClosed}
                  </Badge>
                </td>
              </tr>
            );
          })}
        </tbody>
        <tfoot className="border-t border-line bg-inset font-bold">
          <tr>
            <td className="px-3 py-2.5 text-start text-content" colSpan={4}>
              <span className="inline-flex items-center gap-1.5"><Clock size={11} aria-hidden="true" /><Timer size={11} aria-hidden="true" />{shifts.length}</span>
            </td>
            <td className="px-3 py-2.5 tabular-nums text-success-content" dir="ltr">
              {formatCurrency(shifts.reduce((a, s) => a + num(s.total_sales), 0))}
            </td>
            <td className="px-3 py-2.5 tabular-nums text-content" dir="ltr">
              {formatNumber(shifts.reduce((a, s) => a + num(s.invoice_count), 0))}
            </td>
            <td className="px-3 py-2.5" colSpan={5} />
          </tr>
        </tfoot>
      </table>
      {timezone ? (
        <p className="px-3 py-2 text-label-sm font-semibold text-content-tertiary">{labels.timezone}: {timezone}</p>
      ) : null}
    </div>
  );
}
