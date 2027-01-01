import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ChevronRight, Inbox } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { formatCurrency, formatNumber } from "@/lib/core/utils";
import { longDayLabel } from "@/lib/format/salonTime";
import api from "@/services/api";
import { useDailySummaryArchive } from "@/hooks/useApi";
import { ShiftDetailTable } from "./ShiftDetailTable";
import { calcDaySales, calcNetProfit, todayKey } from "./utils";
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
  const { t } = useTranslation("owner");
  const endDate = todayKey();
  const startDate = useMemo(() => addDays(endDate, -(days - 1)), [endDate, days]);

  const { data, isLoading, isError, isFetching, refetch } = useDailySummaryArchive(
    startDate,
    endDate,
    days,
  );

  // Range totals from the stored daily rollups (the archive rows above are
  // the detailed per-day view; the rollup is the cheap, always-consistent
  // aggregate for the whole window).
  const { data: rollupTotals } = useQuery({
    queryKey: ["daily-rollup-totals", startDate, endDate],
    queryFn: async () => {
      const res = await api.get("/reports/daily-rollup", {
        params: { from_date: startDate, to_date: endDate },
      });
      const daysRows: Array<{
        total_sales: number;
        expenses_total: number;
        invoice_count: number;
      }> = res.data?.days ?? [];
      return {
        sales: daysRows.reduce((sum, d) => sum + Number(d.total_sales || 0), 0),
        expenses: daysRows.reduce((sum, d) => sum + Number(d.expenses_total || 0), 0),
        invoices: daysRows.reduce((sum, d) => sum + Number(d.invoice_count || 0), 0),
      };
    },
    enabled: Array.isArray(data) && data.length > 0,
    staleTime: 60_000,
  });

  const rows: DailySummaryData[] = Array.isArray(data) ? data : [];

  const chartData = useMemo(
    () =>
      [...rows]
        .reverse()
        .map((day) => ({
          label: day.date.slice(5),
          sales: calcDaySales(day),
          profit: calcNetProfit(day),
        })),
    [rows],
  );

  return (
    <section
      aria-label={labels.archiveTitle}
      className="rounded-3xl border border-line bg-raised shadow-soft print:break-inside-avoid"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line p-5 sm:p-6">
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

      {rollupTotals && (
        <div className="grid grid-cols-1 gap-3 border-b border-line px-5 py-4 sm:grid-cols-3 sm:px-6">
          <MiniStat label={t("daily.statRevenue")} value={formatCurrency(rollupTotals.sales)} />
          <MiniStat label={t("daily.statExpenses")} value={formatCurrency(rollupTotals.expenses)} />
          <MiniStat label={t("daily.statInvoices")} value={formatNumber(rollupTotals.invoices)} />
        </div>
      )}

      {chartData.length > 1 && (
        <div className="border-b border-line px-5 py-4 sm:px-6">
          <h3 className="text-[11px] font-black uppercase tracking-[0.14em] text-content-tertiary">
            {labels.archiveChartTitle}
          </h3>
          <div dir="ltr" className="mt-2 h-52 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--line-subtle)" />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 10, fill: "var(--content-tertiary)" }}
                  axisLine={{ stroke: "var(--line-default)" }}
                  tickLine={false}
                />
                <YAxis
                  width={44}
                  tick={{ fontSize: 10, fill: "var(--content-tertiary)" }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(value: number) =>
                    value >= 1000 ? `${Math.round(value / 1000)}k` : String(Math.round(value))
                  }
                />
                <Tooltip
                  formatter={(value: number, name: string) => [formatCurrency(Number(value ?? 0)), name]}
                  cursor={{ fill: "var(--surface-sunken)", opacity: 0.5 }}
                />
                <Bar dataKey="sales" name={labels.archiveChartSales} fill="var(--chart-3)" radius={[4, 4, 0, 0]} />
                <Bar dataKey="profit" name={labels.archiveChartNetProfit} fill="var(--chart-7)" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <table className="sr-only">
            <caption>{labels.archiveChartTitle}</caption>
            <thead>
              <tr>
                <th scope="col">{labels.archiveTitle}</th>
                <th scope="col">{labels.archiveChartSales}</th>
                <th scope="col">{labels.archiveChartNetProfit}</th>
              </tr>
            </thead>
            <tbody>
              {chartData.map((day) => (
                <tr key={day.label}>
                  <th scope="row">{day.label}</th>
                  <td>{formatCurrency(day.sales)}</td>
                  <td>{formatCurrency(day.profit)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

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

                <div className="space-y-4 border-t border-line bg-sunken/40 p-5">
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
      <p className="text-label-sm font-bold text-content-tertiary">{label}</p>
      <p className="mt-1 min-w-0 break-words font-display text-sm font-bold tabular-nums text-content" dir="ltr">
        {value}
      </p>
    </div>
  );
}
