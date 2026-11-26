import { useTranslation } from "react-i18next";
import {
  Clock,
  Inbox,
  TrendingDown,
  TrendingUp,
  type LucideIcon,
} from "lucide-react";
import { cn, formatCurrency, formatNumber } from "@/lib/core/utils";
import {
  calcAverageTicket,
  calcDaySales,
  calcExpenseRatio,
  calcNetProfit,
  countOpenShifts,
} from "./utils";
import type { DailySummaryData } from "./types";
import type { DailySummaryLabels } from "./labels";

interface VerdictConfig {
  headline: string;
  icon: LucideIcon;
  chipTint: string;
}

const POSITIVE_CHIP =
  "border-success-line bg-success-bg text-success-content";
const WARNING_CHIP =
  "border-warning-line bg-warning-bg text-warning-content";
const DANGER_CHIP = "border-danger-line bg-danger-bg text-danger-content";
const NEUTRAL_CHIP = "border-line bg-inset text-content-secondary";

export interface VerdictBandProps {
  report: DailySummaryData;
  labels: DailySummaryLabels;
}

/**
 * Day-at-a-glance verdict strip. Every figure is derived from the payload the
 * page already loaded — no extra requests, nothing invented.
 */
export function VerdictBand({ report, labels }: VerdictBandProps) {
  const { t } = useTranslation("owner");
  const summary = report.summary;
  // The same figure the share-of-day bars divide by — see `calcDaySales`.
  const sales = calcDaySales(report);
  const expenses = Number(summary?.total_expenses || 0);
  const invoices = Number(summary?.invoice_count || 0);
  const shiftCount = Number(summary?.shift_count || 0);
  const net = calcNetProfit(report);
  const shifts = report.shifts || [];
  const openCount = countOpenShifts(shifts);
  const closedCount = shifts.length - openCount;
  const ratio = calcExpenseRatio(sales, expenses);
  const avgTicket = calcAverageTicket(sales, invoices);

  const hasActivity =
    shifts.length > 0 || expenses > 0 || invoices > 0 || sales > 0;

  const config: VerdictConfig = !hasActivity
    ? { headline: labels.verdictNoActivity, icon: Inbox, chipTint: NEUTRAL_CHIP }
    : openCount > 0
      ? {
          headline: labels.verdictInProgress,
          icon: Clock,
          chipTint: WARNING_CHIP,
        }
      : net >= 0
        ? {
            headline: labels.verdictProfit,
            icon: TrendingUp,
            chipTint: POSITIVE_CHIP,
          }
        : {
            headline: labels.verdictLoss,
            icon: TrendingDown,
            chipTint: DANGER_CHIP,
          };

  const Icon = config.icon;
  const ratioPct = ratio === null ? null : Math.round(ratio);
  const meterWidth = ratio === null ? 0 : Math.min(100, ratio);
  const meterColor =
    ratio === null
      ? "bg-success"
      : ratio >= 60
        ? "bg-danger"
        : ratio >= 30
          ? "bg-warning"
          : "bg-success";

  const shiftChip =
    shifts.length === 0
      ? { text: labels.noShiftsRecorded, tint: NEUTRAL_CHIP }
      : openCount > 0
        ? { text: labels.shiftStillOpen, tint: WARNING_CHIP }
        : { text: labels.allShiftsClosed, tint: POSITIVE_CHIP };

  return (
    <section
      aria-label={labels.dayVerdict}
      className="relative overflow-hidden rounded-3xl border border-line bg-raised shadow-soft print:break-inside-avoid"
    >
      {/* Accent hairline — decorative */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-line-accent to-transparent"
      />
      <div className="grid lg:grid-cols-3">
        {/* ——— Verdict ——— */}
        <div className="p-5 sm:p-6">
          <div className="flex min-w-0 items-center gap-3">
            <span
              aria-hidden="true"
              className={cn(
                "flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border",
                config.chipTint,
              )}
            >
              <Icon
                size={22}
                strokeWidth={2}
                className={cn(
                  openCount > 0 && "motion-safe:animate-pulse",
                )}
              />
            </span>
            <h2 className="min-w-0 font-display text-xl font-bold leading-tight tracking-tight text-content sm:text-2xl">
              {config.headline}
            </h2>
          </div>
          <p className="mt-3 text-[11px] font-semibold tabular-nums text-content-tertiary">
            {labels.daySubline(invoices, shiftCount)}
          </p>
          <span
            className={cn(
              "mt-2.5 inline-flex items-center gap-1.5 rounded-pill border px-2.5 py-1 text-[10px] font-black",
              shiftChip.tint,
            )}
          >
            <span
              aria-hidden="true"
              className={cn(
                "h-1.5 w-1.5 rounded-full bg-current",
                openCount > 0 && "motion-safe:animate-pulse",
              )}
            />
            {shiftChip.text}
          </span>
        </div>

        {/* ——— Collected ——— */}
        <div className="border-t border-line-subtle p-5 sm:border-s sm:p-6 lg:border-t-0">
          <p className="text-[10px] font-black uppercase tracking-widest text-content-tertiary">
            {t("daily.statRevenue")}
          </p>
          <p
            className="mt-2 min-w-0 break-words font-display text-2xl font-bold leading-none tracking-tight text-content tabular-nums sm:text-3xl"
            title={formatCurrency(sales)}
          >
            <span dir="ltr">{formatCurrency(sales)}</span>
          </p>
          <p className="mt-2.5 text-[11px] font-semibold tabular-nums text-content-tertiary">
            <span className="text-content-secondary">
              {formatNumber(invoices)}
            </span>{" "}
            {t("daily.invoices")}
            <span aria-hidden="true"> • </span>
            {labels.avgTicket}:{" "}
            <span className="text-content-secondary" dir="ltr">
              {formatCurrency(avgTicket)}
            </span>
          </p>
        </div>

        {/* ——— Net after expenses + ratio meter ——— */}
        <div className="border-t border-line-subtle p-5 sm:p-6 lg:border-t-0 lg:border-s">
          <p className="text-[10px] font-black uppercase tracking-widest text-content-tertiary">
            {t("daily.statNetProfit")}
          </p>
          <p
            className={cn(
              "mt-2 min-w-0 break-words font-display text-2xl font-bold leading-none tracking-tight tabular-nums sm:text-3xl",
              net >= 0 ? "text-success-content" : "text-danger-content",
            )}
            title={formatCurrency(net)}
          >
            <span dir="ltr">{formatCurrency(net)}</span>
          </p>
          <div className="mt-3">
            <div className="flex items-center justify-between gap-2 text-[9px] font-bold uppercase tracking-widest text-content-tertiary">
              <span>{labels.expenseRatio}</span>
              <span className="tabular-nums" dir="ltr">
                {ratioPct === null ? "—" : `${ratioPct}%`}
              </span>
            </div>
            <div
              role="presentation"
              className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-inset"
            >
              <div
                className={cn(
                  "h-full rounded-full transition-all duration-slow",
                  meterColor,
                )}
                style={{ width: `${meterWidth}%` }}
              />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

export default VerdictBand;
