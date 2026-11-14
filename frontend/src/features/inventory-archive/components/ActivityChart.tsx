import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { cn, formatNumber } from "@/lib/core/utils";

export interface ActivitySeriesRow {
  day: string;
  adds: number;
  removes: number;
  adjusts: number;
  net: number;
}

/**
 * Thirty-day movement cadence as a diverging bar strip.
 *
 * Stock-ins rise above the baseline, stock-outs fall below it -- the shape
 * alone tells an auditor whether the shelf is starved (long negative tails)
 * or just quiet. Every bar carries a `title` tooltip with the exact day, so
 * the chart is usable without a mouse, and the pattern is pure CSS rather
 * than SVG so it stays readable in both directions.
 */
export function ActivityChart({
  series,
  className,
}: {
  series: ActivitySeriesRow[];
  className?: string;
}) {
  const { t } = useTranslation("owner");
  const max = useMemo(
    () => Math.max(1, ...series.map((row) => Math.max(row.adds, row.removes))),
    [series],
  );
  const hasAny = series.some((row) => row.adds > 0 || row.removes > 0 || row.adjusts > 0);

  return (
    <div
      className={cn("flex flex-col gap-2", className)}
      role="img"
      aria-label={
        hasAny
          ? t("inventoryArchive.activityTitle")
          : t("inventoryArchive.activityNoActivity")
      }
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-[10px] font-black uppercase tracking-[0.18em] text-white/70">
          {t("inventoryArchive.activityTitle")}
        </p>
        <div className="flex items-center gap-3 text-[9px] font-black uppercase tracking-wide text-white/70">
          <span className="flex items-center gap-1.5">
            <span aria-hidden className="h-2 w-2 rounded-sm bg-emerald-400/90" />
            {t("inventoryArchive.legendAdds")}
          </span>
          <span className="flex items-center gap-1.5">
            <span aria-hidden className="h-2 w-2 rounded-sm bg-rose-400/90" />
            {t("inventoryArchive.legendRemoves")}
          </span>
        </div>
      </div>

      <div className="relative h-32">
        <div aria-hidden className="absolute inset-x-0 top-1/2 h-px bg-white/25" />
        {hasAny ? (
          <div className="relative flex h-full items-stretch gap-[3px]">
            {series.map((row) => {
              const addHeight = (row.adds / max) * 100;
              const removeHeight = (row.removes / max) * 100;
              return (
                <div
                  key={row.day}
                  className="group flex h-full min-w-0 flex-1 flex-col items-center justify-center"
                >
                  <div className="flex h-1/2 w-full items-end justify-center">
                    <div
                      className="w-full max-w-[10px] rounded-t-[3px] bg-emerald-400/90 transition-colors group-hover:bg-emerald-300"
                      style={{ height: `${addHeight}%` }}
                      title={`${row.day}: +${formatNumber(row.adds)}`}
                    />
                  </div>
                  <div className="flex h-1/2 w-full items-start justify-center">
                    <div
                      className="w-full max-w-[10px] rounded-b-[3px] bg-rose-400/90 transition-colors group-hover:bg-rose-300"
                      style={{ height: `${removeHeight}%` }}
                      title={`${row.day}: -${formatNumber(row.removes)}`}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="flex h-full items-center justify-center text-[11px] font-bold text-white/60">
            {t("inventoryArchive.activityNoActivity")}
          </div>
        )}
      </div>

      <div aria-hidden className="flex gap-[3px] text-center text-[8px] font-bold tabular-nums text-white/50">
        {series.map((row) => {
          const day = new Date(`${row.day}T00:00:00`).getDate();
          return (
            <span key={row.day} className="flex-1">
              {day % 5 === 1 ? day : ""}
            </span>
          );
        })}
      </div>
    </div>
  );
}

export default ActivityChart;
