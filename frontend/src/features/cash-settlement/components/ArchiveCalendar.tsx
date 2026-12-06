import { useMemo } from "react";
import {
  Archive,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";




import { getDailySummaryLabels } from "@/features/daily-summary/labels";
import {
  formatSettlementVariance,
} from "@/features/daily-summary/settlement";
import type {
  CashSettlementArchiveStatus,
} from "@/features/daily-summary/types";


import { useCashSettlementArchive } from "@/hooks/useApi";
import { formatCurrency } from "@/lib/core/utils";


const SETTLEMENT_DENOMINATIONS = [200, 100, 50, 20, 10, 5, 1, 0.5, 0.25];

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function monthBounds(monthKey: string): { start: string; end: string } {
  const [year, month] = monthKey.split("-").map(Number);
  const lastDay = new Date(year, month, 0).getDate();
  return { start: `${monthKey}-01`, end: `${monthKey}-${pad2(lastDay)}` };
}

function shiftMonthKey(monthKey: string, delta: number): string {
  const [year, month] = monthKey.split("-").map(Number);
  const next = new Date(year, month - 1 + delta, 1);
  return `${next.getFullYear()}-${pad2(next.getMonth() + 1)}`;
}

function archiveStatusLabel(
  status: CashSettlementArchiveStatus,
  labels: ReturnType<typeof getDailySummaryLabels>,
): string {
  if (status === "approved") return labels.settlementApproved;
  if (status === "pending_approval") return labels.settlementArchivePendingApproval;
  if (status === "shortage") return labels.settlementShortage;
  if (status === "overage") return labels.settlementOverage;
  if (status === "partial") return labels.settlementArchivePartial;
  if (status === "unsettled") return labels.settlementArchiveUnsettled;
  return labels.settlementArchiveNoShifts;
}

function ArchiveStatusBadge({
  status,
  labels,
}: {
  status: CashSettlementArchiveStatus;
  labels: ReturnType<typeof getDailySummaryLabels>;
}) {
  const variant =
    status === "approved"
      ? "success"
      : status === "shortage"
        ? "danger"
        : status === "overage" || status === "pending_approval"
          ? "warning"
          : status === "partial"
            ? "info"
            : "outline";
  return (
    <Badge variant={variant} className="rounded-full px-2 py-0.5 text-[9px] font-black">
      {archiveStatusLabel(status, labels)}
    </Badge>
  );
}

export function DayArchive({
  month,
  onMonthChange,
  onOpenDay,
  labels,
  locale,
  today,
}: {
  month: string;
  onMonthChange: (month: string) => void;
  onOpenDay: (date: string) => void;
  labels: ReturnType<typeof getDailySummaryLabels>;
  locale: string;
  today: string;
}) {
  const range = useMemo(() => monthBounds(month), [month]);
  const { data, isLoading, isError, isFetching, refetch } = useCashSettlementArchive(
    range.start,
    range.end,
  );
  const days = useMemo(() => [...(data?.days ?? [])].reverse(), [data]);
  const activeDays = days.filter((day) => day.shift_count > 0);
  const totals = activeDays.reduce(
    (acc, day) => ({
      expected: acc.expected + Number(day.expected_total || 0),
      actual: acc.actual + Number(day.actual_total || 0),
      variance: acc.variance + Number(day.variance_total || 0),
    }),
    { expected: 0, actual: 0, variance: 0 },
  );
  const [year, monthNumber] = month.split("-").map(Number);
  const monthLabel = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" }).format(
    new Date(year, monthNumber - 1, 1),
  );
  const weekStart = isRtlChevron(locale) ? 6 : 0;
  const leadingBlanks = (new Date(year, monthNumber - 1, 1).getDay() - weekStart + 7) % 7;
  const weekdayLabels = useMemo(
    () =>
      Array.from({ length: 7 }, (_, index) =>
        new Intl.DateTimeFormat(locale, { weekday: "short" }).format(
          new Date(2024, 0, 7 + ((weekStart + index) % 7)),
        ),
      ),
    [locale, weekStart],
  );
  const OlderIcon = isRtlChevron(locale) ? ChevronRight : ChevronLeft;
  const NewerIcon = isRtlChevron(locale) ? ChevronLeft : ChevronRight;

  return (
    <section aria-label={labels.settlementArchiveView} className="space-y-4">
      <div className="rounded-2xl border border-line bg-raised p-4 shadow-soft">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.16em] text-content-accent">
              <Archive size={13} aria-hidden />
              {labels.settlementArchiveView}
            </p>
            <h2 className="mt-1 font-display text-xl font-black text-content">{monthLabel}</h2>
            <p className="mt-1 text-[11px] font-bold text-content-secondary">
              {labels.settlementArchiveRange(range.start, range.end)} · {labels.settlementArchiveHint}
            </p>
          </div>
          <div className="flex items-center gap-1 rounded-xl border border-line bg-sunken/40 p-1">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-9 w-9 rounded-lg"
              onClick={() => onMonthChange(shiftMonthKey(month, -1))}
              aria-label={labels.prevDay}
            >
              <OlderIcon size={16} aria-hidden />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-9 rounded-lg px-2 text-[11px] font-black"
              onClick={() => onMonthChange(today.slice(0, 7))}
            >
              {labels.today}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-9 w-9 rounded-lg"
              onClick={() => onMonthChange(shiftMonthKey(month, 1))}
              aria-label={labels.nextDay}
            >
              <NewerIcon size={16} aria-hidden />
            </Button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <ArchiveMini
            label={labels.settlementArchiveDays(activeDays.length)}
            value={labels.settlementArchiveShifts(activeDays.reduce((sum, day) => sum + day.shift_count, 0))}
          />
          <ArchiveMini label={labels.settlementExpected} value={formatCurrency(totals.expected)} />
          <ArchiveMini label={labels.settlementActual} value={formatCurrency(totals.actual)} />
          <ArchiveMini
            label={labels.settlementVariance}
            value={formatSettlementVariance(totals.variance)}
            tone={totals.variance > 0.01 ? "danger" : totals.variance < -0.01 ? "warning" : "success"}
          />
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-line bg-raised shadow-soft">
        {isLoading ? (
          <div className="grid grid-cols-7 gap-1 p-4" role="status" aria-busy="true">
            {Array.from({ length: 35 }, (_, index) => (
              <div key={index} className="h-20 animate-pulse rounded-lg bg-sunken" />
            ))}
          </div>
        ) : isError ? (
          <div className="flex flex-col items-center gap-3 p-6 text-center" role="alert">
            <p className="text-sm font-bold text-danger-content">{labels.settlementArchiveLoadError}</p>
            <Button variant="outline" size="sm" onClick={() => void refetch()}>
              <RefreshCw size={14} aria-hidden />
              {labels.retry}
            </Button>
          </div>
        ) : (
          <div className="p-3 sm:p-4" aria-busy={isFetching || undefined}>
            <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-black text-content-tertiary">
              {weekdayLabels.map((label) => <span key={label} className="py-1">{label}</span>)}
            </div>
            <div className="mt-1 grid grid-cols-7 gap-1">
              {Array.from({ length: leadingBlanks }, (_, index) => (
                <span key={`blank-${index}`} aria-hidden />
              ))}
              {days.map((day) => {
                const dayNumber = Number(day.date.slice(-2));
                const future = day.date > today;
                const disabled = day.shift_count === 0 || future;
                return (
                  <button
                    key={day.date}
                    type="button"
                    disabled={disabled}
                    onClick={() => onOpenDay(day.date)}
                    aria-label={`${day.date} · ${archiveStatusLabel(day.status, labels)}`}
                    className={[
                      "group flex min-h-24 flex-col items-start gap-1 rounded-xl border p-2 text-start transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                      disabled
                        ? "cursor-default border-line/60 bg-sunken/10 text-content-disabled"
                        : "border-line bg-raised text-content hover:border-accent/40 hover:bg-accent/5",
                    ].join(" ")}
                  >
                    <span className="flex w-full items-center justify-between gap-1">
                      <span className="font-display text-sm font-black tabular-nums">{dayNumber}</span>
                      {day.shift_count > 0 ? (
                        <span
                          aria-hidden
                          className={[
                            "h-2 w-2 rounded-full",
                            day.status === "approved"
                              ? "bg-success"
                              : day.status === "shortage"
                                ? "bg-danger"
                                : day.status === "overage" || day.status === "pending_approval"
                                  ? "bg-warning"
                                  : "bg-content-tertiary",
                          ].join(" ")}
                        />
                      ) : null}
                    </span>
                    {day.shift_count > 0 ? (
                      <>
                        <span className="text-[9px] font-bold leading-tight text-content-secondary">
                          {labels.settlementArchiveShifts(day.shift_count)}
                        </span>
                        <span className="text-[9px] font-bold leading-tight text-content-tertiary">
                          {labels.settlementArchiveCounted(day.counted_count)}
                        </span>
                        <ArchiveStatusBadge status={day.status} labels={labels} />
                      </>
                    ) : (
                      <span className="mt-auto text-[9px] font-bold text-content-tertiary">
                        {labels.settlementArchiveNoShifts}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            {activeDays.length === 0 ? (
              <p className="py-6 text-center text-sm font-bold text-content-secondary">
                {labels.settlementArchiveEmpty}
              </p>
            ) : null}
          </div>
        )}
      </div>
    </section>
  );
}

function isRtlChevron(locale: string): boolean {
  return locale.toLowerCase().startsWith("ar");
}

export function ArchiveMini({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "success" | "danger" | "warning";
}) {
  return (
    <div className="min-w-0 rounded-xl border border-line bg-sunken/40 p-2.5">
      <p className="truncate text-[9px] font-black uppercase tracking-[0.1em] text-content-tertiary">{label}</p>
      <p
        className={[
          "mt-1 min-w-0 break-words font-mono text-sm font-black tabular-nums",
          tone === "danger" ? "text-danger-content" : tone === "warning" ? "text-warning-content" : tone === "success" ? "text-success-content" : "text-content",
        ].join(" ")}
        dir="ltr"
      >
        {value}
      </p>
    </div>
  );
}

