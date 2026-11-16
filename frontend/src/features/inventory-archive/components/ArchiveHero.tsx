import type { ReactNode } from "react";
import { History, Plus, Minus, Settings, TrendingUp, TrendingDown } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn, formatNumber } from "@/lib/core/utils";
import { ActivityChart, type ActivitySeriesRow } from "@/features/inventory-archive/components/ActivityChart";

export interface ArchiveHeroSummary {
  total: number;
  adds: number;
  removes: number;
  net: number;
}

interface ArchiveHeroProps {
  /** Filtered summary from /products/logs/all. */
  summary: ArchiveHeroSummary;
  activity: { series: ActivitySeriesRow[] } | null;
  activityLoading?: boolean;
  /** Human-readable range, e.g. "14 Nov → 14 Nov" or "كل الوقت". */
  rangeLabel: string;
  loading: boolean;
}

/**
 * The audit hero. Stocked shelves tell stories in movements, and this band is
 * the cover of the book: how much moved, which way, and whether the last 30
 * days look like a rhythm or a leak.
 *
 * The headline is the *filtered* summary -- the same numbers the next section
 * of the page dissects row by row, so the number that catches the eye and the
 * rows that confirm it always agree.
 */
export function ArchiveHero({
  summary,
  activity,
  activityLoading = false,
  rangeLabel,
  loading,
}: ArchiveHeroProps) {
  const { t } = useTranslation("owner");
  const adjusts = Math.max(0, summary.total - summary.adds - summary.removes);
  const netPositive = summary.net >= 0;

  const stat = (
    icon: ReactNode,
    label: string,
    value: string,
    tone: "success" | "danger" | "info" | "primary",
  ) => {
    const tones = {
      success: "text-emerald-300",
      danger: "text-rose-300",
      info: "text-sky-300",
      primary: "text-white",
    } as const;
    return (
      <div className="flex flex-1 items-center gap-3 rounded-2xl border border-white/15 bg-white/10 p-3.5 backdrop-blur-sm">
        <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/15", tones[tone])}>
          {icon}
        </span>
        <span className="min-w-0 flex-1">
          <span dir="ltr" className="block text-2xl font-black leading-none tabular-nums">{value}</span>
          <span className="mt-1 block text-[9px] font-black uppercase tracking-[0.16em] text-white/60">
            {label}
          </span>
        </span>
      </div>
    );
  };

  return (
    <section
      aria-label={t("inventoryArchive.heroTitle")}
      className="relative overflow-hidden rounded-3xl border border-primary/25 bg-gradient-to-l from-primary-strong via-primary to-primary-strong text-white shadow-premium"
    >
      <div
        aria-hidden
        className="pointer-events-none absolute -end-24 -top-28 h-80 w-80 rounded-full bg-white/10 blur-3xl"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -start-20 bottom-[-4rem] h-64 w-64 rounded-full bg-black/20 blur-3xl"
      />
      <History
        aria-hidden
        size={210}
        strokeWidth={1}
        className="pointer-events-none absolute -bottom-8 -end-8 rotate-12 text-white/10"
      />

      <div className="relative grid gap-6 p-5 sm:p-6 lg:grid-cols-12 lg:gap-8 lg:p-7">
        {/* Left: the headline, tied to the filter */}
        <div className="flex flex-col justify-between gap-6 lg:col-span-5">
          <div>
            <div className="flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.22em] text-white/70">
              <History size={13} strokeWidth={2.5} />
              {t("inventoryArchive.heroTitle")}
            </div>
            {loading ? (
              <div aria-hidden className="mt-3 h-14 w-48 animate-pulse rounded-2xl bg-white/15" />
            ) : (
              <p className="mt-3 text-4xl font-black leading-none tracking-tight tabular-nums sm:text-5xl">
                {formatNumber(summary.total)}
                <span className="ms-2 align-baseline text-base font-black text-white/60">
                  {t("inventoryArchive.heroMovements")}
                </span>
              </p>
            )}
            {loading ? (
              <div aria-hidden className="mt-3 h-4 w-64 animate-pulse rounded-lg bg-white/10" />
            ) : (
              <p className="mt-2.5 text-xs font-bold text-white/75 sm:text-sm">
                {t("inventoryArchive.heroMovementsSub", {
                  adds: formatNumber(summary.adds),
                  removes: formatNumber(summary.removes),
                  adjusts: formatNumber(adjusts),
                })}
              </p>
            )}
            <p className="mt-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-white/50">
              {rangeLabel}
            </p>
          </div>

          <div>
            <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.18em] text-white/60">
              {t("inventoryArchive.statNet")}
            </p>
            <div className="inline-flex items-center gap-3 rounded-2xl border border-white/20 bg-white/10 px-4 py-2.5 backdrop-blur-sm">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/15">
                {netPositive ? (
                  <TrendingUp size={16} strokeWidth={2.2} aria-hidden />
                ) : (
                  <TrendingDown size={16} strokeWidth={2.2} aria-hidden />
                )}
              </span>
              <span dir="ltr" className="text-xl font-black tabular-nums sm:text-2xl">
                {summary.net >= 0 ? "+" : ""}
                {formatNumber(summary.net)}
              </span>
            </div>
          </div>
        </div>

        {/* Right: the 30-day shape of the ledger */}
        <div className="flex flex-col justify-center lg:col-span-7">
          {activityLoading || !activity ? (
            <div aria-hidden className="h-40 animate-pulse rounded-2xl bg-white/10" />
          ) : (
            <ActivityChart series={activity.series} />
          )}
        </div>
      </div>

      {/* Bottom strip: the filter in numbers */}
      <div className="relative grid grid-cols-2 gap-2 border-t border-white/10 p-3 sm:grid-cols-4 sm:gap-3 sm:p-4">
        {stat(
          <Plus size={16} strokeWidth={2.4} />,
          t("inventoryArchive.statAdds"),
          formatNumber(summary.adds),
          "success",
        )}
        {stat(
          <Minus size={16} strokeWidth={2.4} />,
          t("inventoryArchive.statRemoves"),
          formatNumber(summary.removes),
          "danger",
        )}
        {stat(
          <Settings size={16} strokeWidth={2.4} />,
          t("inventoryArchive.statAdjusts"),
          formatNumber(adjusts),
          "info",
        )}
        {stat(
          netPositive ? (
            <TrendingUp size={16} strokeWidth={2.4} />
          ) : (
            <TrendingDown size={16} strokeWidth={2.4} />
          ),
          t("inventoryArchive.statNet"),
          `${summary.net >= 0 ? "+" : ""}${formatNumber(summary.net)}`,
          netPositive ? "success" : "danger",
        )}
      </div>
    </section>
  );
}

export default ArchiveHero;
