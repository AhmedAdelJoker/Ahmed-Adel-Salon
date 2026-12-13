import { cn, formatCurrency } from "@/lib/core/utils";
import { useTranslation } from "react-i18next";
import type { TrendGranularity } from "@/lib/money/financialAnalytics";
import type { TrendPoint } from "@/types/reports";

export interface TooltipEntry {
  name?: string;
  value?: number | string | null;
  color?: string;
  payload?: { name?: string; fill?: string };
}

/**
 * Day/week/month segmented control for trend charts. Native buttons with
 * aria-pressed; the active bucket is accent-filled, others sunken.
 */
export function GranularitySwitch({
  value,
  onChange,
}: {
  value: TrendGranularity;
  onChange: (g: TrendGranularity) => void;
}) {
  const { t } = useTranslation("owner");
  const options: Array<{ id: TrendGranularity; labelKey: string }> = [
    { id: "day", labelKey: "finRep.trend.granDay" },
    { id: "week", labelKey: "finRep.trend.granWeek" },
    { id: "month", labelKey: "finRep.trend.granMonth" },
  ];
  return (
    <div
      role="group"
      aria-label={t("finRep.trend.granLabel")}
      className="flex shrink-0 items-center gap-1 rounded-xl border border-line bg-sunken/60 p-1"
    >
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          aria-pressed={value === option.id}
          onClick={() => onChange(option.id)}
          className={cn(
            "min-h-9 rounded-lg px-3 text-label-sm font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
            value === option.id
              ? "bg-accent text-primary-foreground shadow-sm"
              : "text-content-secondary hover:text-content",
          )}
        >
          {t(option.labelKey)}
        </button>
      ))}
    </div>
  );
}

/**
 * Text alternative for trend charts: the same points as a real table,
 * behind a native <details> toggle (keyboard- and screen-reader-friendly
 * without extra state). Charts alone fail WCAG 1.1.1 for data tables.
 */
export function TrendDataTable({ points }: { points: TrendPoint[] }) {
  const { t } = useTranslation("owner");
  if (!points.length) return null;
  return (
    <details className="mt-3 print:hidden">
      <summary className="inline-flex min-h-10 cursor-pointer list-none items-center rounded-xl border border-line bg-sunken/50 px-3 text-label-sm font-bold text-content-secondary transition-colors hover:text-content focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden">
        {t("finRep.trend.dataToggle")}
      </summary>
      <div className="mt-2 max-h-64 overflow-auto rounded-xl border border-line">
        <table className="w-full text-label-sm">
          <thead>
            <tr className="bg-sunken text-start text-content-secondary">
              <th scope="col" className="px-3 py-2 text-start font-bold">{t("finRep.print.thDate")}</th>
              <th scope="col" className="px-3 py-2 text-end font-bold">{t("finFeat.cashflow.revenue")}</th>
              <th scope="col" className="px-3 py-2 text-end font-bold">{t("finFeat.cashflow.expenses")}</th>
              <th scope="col" className="px-3 py-2 text-end font-bold">{t("finFeat.cashflow.net")}</th>
            </tr>
          </thead>
          <tbody>
            {points.map((point) => (
              <tr key={point.date + (point.rangeEnd ?? "")} className="border-t border-line/60">
                <td className="px-3 py-1.5 tabular-nums text-content-secondary" dir="ltr">{point.date}</td>
                <td className="px-3 py-1.5 text-end font-semibold tabular-nums text-content">{formatCurrency(point.rev)}</td>
                <td className="px-3 py-1.5 text-end font-semibold tabular-nums text-content">{formatCurrency(point.exp)}</td>
                <td className="px-3 py-1.5 text-end font-semibold tabular-nums text-content">{formatCurrency(point.net)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

export function FinanceTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: TooltipEntry[];
  label?: string;
}) {
  const { t } = useTranslation("owner");
  if (!active || !payload || payload.length === 0) return null;
  const title = label || payload[0]?.name || payload[0]?.payload?.name || t("finFeat.tooltip.fallbackTitle");
  const available = payload.filter((entry) => entry.value != null);
  if (available.length === 0) {
    return (
      <div className="min-w-[180px] rounded-xl border border-line bg-raised p-4 text-label-sm font-bold text-content-secondary shadow-elev2">
        <p>{title}</p>
        <p className="mt-1 text-content-tertiary">{t("finRep.forecast.monthlyUnavailable")}</p>
      </div>
    );
  }
  return (
    <div className="min-w-[180px] rounded-xl border border-line bg-raised p-4 shadow-elev2">
      <p className="mb-2 text-label-sm font-bold text-content-secondary">{title}</p>
      <div className="space-y-1.5">
        {available.map((entry, index) => (
          <div key={index} className="flex items-center justify-between gap-6">
            <div className="flex min-w-0 items-center gap-2">
              <div
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: entry.color || entry.payload?.fill || "var(--chart-2)" }}
              />
              <span className="truncate text-xs font-bold text-content-secondary">{entry.name}</span>
            </div>
            <span className="shrink-0 text-sm font-bold tabular-nums text-content">
              {formatCurrency(entry.value)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
