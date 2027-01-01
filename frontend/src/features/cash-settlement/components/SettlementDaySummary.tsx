import { BadgeCheck } from "lucide-react";
import { cn } from "@/lib/core/utils";
import { getDailySummaryLabels } from "@/features/daily-summary/labels";
import {
  countSettlementApprovals,
  countSettlementStatuses,
  settlementProgress,
  settlementStatusLabel,
  type SettlementStatusFilter,
} from "@/features/daily-summary/settlement";

export interface SettlementDaySummaryProps {
  progress: ReturnType<typeof settlementProgress>;
  counts: ReturnType<typeof countSettlementStatuses>;
  approvalCounts: ReturnType<typeof countSettlementApprovals>;
  shiftCount: number;
  status: SettlementStatusFilter;
  onStatusChange: (status: SettlementStatusFilter) => void;
  labels: ReturnType<typeof getDailySummaryLabels>;
}

/**
 * The day-view summary band: progress text, approval summary, the counted
 * progressbar and the five status filter chips. Presentational - the page
 * owns the memoized progress/counts and the status filter, passing the raw
 * setStatus setter as onStatusChange (CBS-001 split; labels-only, no literal
 * t() calls, so the i18n literal scan is unaffected).
 */
export function SettlementDaySummary({
  progress,
  counts,
  approvalCounts,
  shiftCount,
  status,
  onStatusChange,
  labels,
}: SettlementDaySummaryProps) {
  return (
    <section aria-label={labels.settlementDaySummary} className="rounded-2xl border border-line bg-raised p-4 shadow-soft print:hidden">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-widest text-content-accent">
            {labels.settlementDaySummary}
          </p>
          <p className="mt-1 font-display text-lg font-bold text-content">
            {labels.settlementProgress(progress.counted, progress.total)}
          </p>
          <p className="mt-0.5 text-xs font-bold text-content-secondary">
            {counts.unsettled > 0
              ? labels.settlementPending(counts.unsettled)
              : progress.total > 0
                ? labels.settlementRecordedHint
                : labels.settlementNoShiftsHint}
          </p>
        </div>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-6">
          <p className="flex items-center gap-1.5 text-xs font-bold text-content-accent">
            <BadgeCheck size={14} aria-hidden="true" />
            {labels.settlementApprovalSummary(approvalCounts.approved, progress.counted)}
            {approvalCounts.pending > 0 ? ` · ${labels.settlementPendingApproval}: ${approvalCounts.pending}` : ""}
          </p>
          <div className="w-full sm:w-48">
            <div className="mb-1.5 flex items-center justify-between text-[11px] font-bold">
              <span className="text-content-secondary">{labels.settlementCountedProgress}</span>
              <span className="tabular-nums text-content-accent">{progress.percent}%</span>
            </div>
            <div
              role="progressbar"
              aria-label={labels.settlementCountedProgress}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progress.percent}
              className="h-2 overflow-hidden rounded-full bg-sunken"
            >
              <div
                className="h-full rounded-full bg-accent transition-[width] duration-500"
                style={{ width: `${progress.percent}%` }}
              />
            </div>
          </div>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-4">
        {(["all", "unsettled", "shortage", "overage", "settled"] as const).map((key) => {
          const count = key === "all" ? shiftCount : counts[key];
          const text = key === "all" ? labels.settlementAllStatuses : settlementStatusLabel(key, labels);
          return (
            <button
              key={key}
              type="button"
              aria-pressed={status === key}
              onClick={() => onStatusChange(key)}
              className={cn(
                "inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                status === key
                  ? "border-accent/30 bg-accent/15 text-content-accent"
                  : "border-line bg-raised text-content-secondary hover:border-line-strong hover:text-content",
              )}
            >
              {text}
              <span className="rounded-md bg-sunken px-1.5 py-0.5 tabular-nums">{count}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

export default SettlementDaySummary;