import { useMemo } from "react";
import { ChevronRight, Inbox } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { formatCurrency, formatNumber } from "@/lib/core/utils";
import { longDayLabel } from "@/lib/format/salonTime";
import { useDailySummaryArchive } from "@/hooks/useApi";
import { ShiftDetailTable } from "./ShiftDetailTable";
import { todayKey } from "./utils";
import type { DailySummaryData, DailySummaryTotals } from "./types";
import type { DailySummaryLabels } from "./labels";

export interface ArchiveViewProps {
  labels: DailySummaryLabels;
  shiftNameFallback: (id: number) => string;
  /** Number of days to load. Default 30. */
  days?: number;
}

function pad(x: number) {
  return String(x).padStart(2, "0");
}

function addDays(ymd: string, n: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + n);
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
}

function dayStateLabel(s: DailySummaryTotals["day_state"], labels: DailySummaryLabels): string {
  if (s === "open") return labels.dayStateOpen;
  if (s === "future") return labels.dayStateFuture;
  return labels.dayStateClosed;
}

/**
 * Multi-day archive.
 *
 * A list of days (newest first), each day a collapsible entry showing the
 * day's verdict summary + a detailed table of all its shifts. Same
 * `DailySummaryResponse` shape as the single-day view; nothing re-fetched or
 * re-derived client-side. RTL-safe, accessible `<details>`.
 */
export function ArchiveView({ labels, shiftNameFallback, days = 30 }: ArchiveViewProps) {
  const endDate = todayKey();
  const startDate = useMemo(() => addDays(endDate, -(days - 1)), [endDate, days]);

  const { data, isLoading, isError, isFetching, refetch } = useDailySummaryArchive(
    startDate,
    endDate,
    days,
  );

  const rows: DailySummaryData[] = Array.isArray(data) ? data : [];

  return (
    <section
      aria-label={labels.archiveTitle}
      className="rounded-3xl border border-line bg-raised shadow-soft print:break-inside-avoid"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line-subtle p-5 sm:p-6">
        <div className="min-w-0">
          <h2 className="font-display text-xl font-bold tracking-tight text-content">
            {labels.archiveTitle}
          </h2>
          <p className="mt-1 text-[11px] font-semibold text-content-tertiary">
            {labels.archiveRange}
          </p>
        </div>
        <Badge
          variant="outline"
          className="rounded-pill border-line bg-inset text-label-sm font-bold text-content-secondary"
        >
          {rows.length}
        </Badge>
      </div>

      <div aria-busy={isFetching} className="divide-y divide-line-subtle">
        {isLoading ? (
          <p className="p-6 text-sm font-semibold text-content-tertiary" role="status">
            {labels.archiveLoading}
          </p>
        ) : isError ? (
          <div className="flex flex-col items-center gap-3 p-6 text-center" role="alert">
            <p className="text-sm font-semibold text-danger-content">{labels.archiveError}</p>
            <button
              type="button"
              onClick={() => refetch()}
              className="h-10 rounded-xl border border-line bg-raised px-4 text-xs font-black hover:border-accent/40"
            >
              {labels.retry}
            </button>
          </div>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center gap-3 p-6 text-center">
            <Inbox size={28} className="text-content-tertiary" aria-hidden="true" />
            <p className="text-sm font-semibold text-content-tertiary">{labels.archiveEmpty}</p>
          </div>
        ) : (
          rows.map((day) => {
            const s = day.summary;
            const dateStr = day.date;
            const shiftCount = day.shifts?.length ?? 0;
            return (
              <details key={dateStr} className="group print:break-inside-avoid">
                <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-3 p-5 hover:bg-inset focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden">
                  <span className="flex min-w-0 items-center gap-3">
                    <ChevronRight
                      size={16}
                      className="shrink-0 text-content-tertiary transition-transform group-open:rotate-90 rtl:-scale-x-100"
                      aria-hidden="true"
                    />
                    <span className="min-w-0">
                      <span className="block font-display text-sm font-bold text-content">
                        {longDayLabel(dateStr)}
                      </span>
                      <span className="block text-label-sm font-semibold tabular-nums text-content-tertiary" dir="ltr">
                        {dateStr}
                      </span>
                    </span>
                  </span>
                  <span className="flex flex-wrap items-center gap-3 text-sm">
                    <span className="font-display font-bold tabular-nums text-success-content" dir="ltr">
                      {formatCurrency(Number(s?.total_sales || 0))}
                    </span>
                    <span className="text-label-sm font-semibold tabular-nums text-content-secondary">
                      {formatNumber(s?.invoice_count || 0)} {labels.invoices}
                    </span>
                    <Badge
                      variant={s?.day_state === "open" ? "success" : "outline"}
                      className="rounded-pill px-2.5 py-1 text-label-sm font-bold"
                    >
                      {dayStateLabel(s?.day_state, labels)}
                    </Badge>
                    <span className="text-label-sm font-semibold tabular-nums text-content-tertiary">
                      {formatNumber(shiftCount)}
                    </span>
                  </span>
                </summary>

                <div className="space-y-4 border-t border-line-subtle bg-sunken/40 p-5">
                  {/* Day verdict summary */}
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <MiniStat label={labels.unattributedSales} value={formatCurrency(Number(s?.unattributed_sales || 0))} />
                    <MiniStat label={labels.cashVsNonCash} value={`${formatCurrency(Number(s?.cash_expenses || 0))} / ${formatCurrency(Number(s?.non_cash_expenses || 0))}`} />
                    <MiniStat label={labels.discountTotal} value={formatCurrency(Number(s?.discount_total || 0))} />
                    <MiniStat label={labels.openShifts} value={formatNumber(s?.open_shift_count || 0)} />
                  </div>

                  {shiftCount === 0 ? (
                    <p className="text-sm font-semibold text-content-tertiary">{labels.noShiftsRecorded}</p>
                  ) : (
                    <ShiftDetailTable
                      shifts={day.shifts}
                      labels={labels}
                      shiftNameFallback={shiftNameFallback}
                      timezone={s?.timezone}
                    />
                  )}
                </div>
              </details>
            );
          })
        )}
      </div>
    </section>
  );
}

function MiniStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-xl border border-line bg-raised p-3">
      <p className="text-label-sm font-bold uppercase tracking-widest text-content-tertiary">{label}</p>
      <p className="mt-1 min-w-0 break-words font-display text-sm font-bold tabular-nums text-content" dir="ltr">
        {value}
      </p>
    </div>
  );
}
