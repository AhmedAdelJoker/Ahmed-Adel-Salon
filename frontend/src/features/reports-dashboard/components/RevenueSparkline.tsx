import { useTranslation } from "react-i18next";
import { cn, formatCurrency } from "@/lib/core/utils";
import { getIntlLocale } from "@/lib/format/locale";

export interface RevenueSparklineProps {
  /** Oldest first. */
  data: { date: string; revenue: number; is_today: boolean }[];
  /** Mean revenue for the days before today, if the server could compute it. */
  baseline: number | null;
  unavailable?: boolean;
  className?: string;
}

const W = 100;
const H = 28;

/** "2026-12-10" -> the active locale's short day/month, without timezone shift. */
function formatSparkDate(isoDate: string | undefined, locale: string): string {
  if (!isoDate) return "";
  const [year, month, day] = isoDate.split("-").map(Number);
  if (!year || !month || !day) return isoDate;
  return new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

/**
 * Fourteen-day revenue trend as a filled area.
 *
 * Hand-built SVG rather than a charting library: it is one polyline and one
 * `rect`, and pulling recharts in for it would mean a dependency, a resize
 * observer and an accessibility tree to get the same result. The wider charts on
 * the page stay on recharts where axes and tooltips earn the cost.
 *
 * Drawn left-to-right in a fixed LTR coordinate space. The parent's `dir` does
 * not mirror SVG geometry -- `direction` has no effect on path coordinates --
 * so in the Arabic UI the time axis still runs left to right. The labels around
 * it are logical-direction aware and localized; correcting this comment is
 * deliberate, the previous one claimed a mirroring that never happened.
 */
export function RevenueSparkline({
  data,
  baseline,
  unavailable = false,
  className,
}: RevenueSparklineProps) {
  const { t, i18n } = useTranslation("owner");
  if (unavailable || data.length === 0) {
    return (
      <div
        className={cn(
          "flex h-16 items-center justify-center rounded-xl border border-dashed border-line text-xs font-black text-content-secondary",
          className,
        )}
      >
        {t("revenueSparkline.noChart")}
      </div>
    );
  }

  const values = data.map((d) => d.revenue);
  const peak = Math.max(...values, baseline ?? 0, 1);
  const step = W / Math.max(data.length - 1, 1);

  const pointAt = (index: number) => {
    const x = index * step;
    // y is inverted: SVG origin is top-left, so the highest value sits at 0.
    const y = H - (values[index] / peak) * (H - 3) - 1.5;
    return `${x.toFixed(2)},${y.toFixed(2)}`;
  };

  const line = data.map((_, i) => pointAt(i)).join(" ");
  const area = `0,${H} ${line} ${W},${H}`;
  const todayIndex = data.findIndex((d) => d.is_today);
  const hasRevenue = values.some((v) => v > 0);

  // A flat line at the bottom is the honest shape of "no revenue in this
  // window". It is deliberately not given a wave.
  return (
    <div className={cn("space-y-1.5", className)}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        className="h-20 w-full overflow-visible"
        role="img"
        aria-label={
          hasRevenue
              ? t("revenueSparkline.hasRevenue", { days: data.length, peak: formatCurrency(peak) })
              : t("revenueSparkline.noRevenue", { days: data.length })
        }
      >
        <polygon points={area} className="fill-accent/10" />

        {baseline != null && baseline > 0 && (
          <line
            x1={0}
            x2={W}
            y1={H - (baseline / peak) * (H - 3) - 1.5}
            y2={H - (baseline / peak) * (H - 3) - 1.5}
            className="stroke-muted/40"
            strokeWidth={0.4}
            strokeDasharray="2 2"
            vectorEffect="non-scaling-stroke"
          />
        )}

        <polyline
          points={line}
          className="stroke-accent"
          fill="none"
          strokeWidth={1.5}
          strokeLinejoin="round"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />

        {todayIndex >= 0 && (
          <circle
            cx={todayIndex * step}
            cy={H - (values[todayIndex] / peak) * (H - 3) - 1.5}
            r={1.6}
            className="fill-accent"
            vectorEffect="non-scaling-stroke"
          />
        )}
      </svg>

      <div className="flex items-center justify-between text-[11px] font-black text-content-secondary">
        <span>{formatSparkDate(data[0]?.date, getIntlLocale(i18n.language))}</span>
        <span>
          {baseline != null && baseline > 0
            ? t("revenueSparkline.baseline", {
                value: Math.round(baseline).toLocaleString(getIntlLocale(i18n.language)),
              })
            : t("revenueSparkline.noBaseline")}
        </span>
        <span>{formatSparkDate(data[data.length - 1]?.date, getIntlLocale(i18n.language))}</span>
      </div>
    </div>
  );
}