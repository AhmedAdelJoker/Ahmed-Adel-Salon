import { AlertTriangle, Calendar } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ContentPanel } from "@/components/shared/PremiumUI";
import { cn, formatCurrency } from "@/lib/core/utils";
import type { TrendPoint } from "@/types/reports";

export interface TopDaysPanelProps {
  topDays: TrendPoint[];
  hasData: boolean;
  maxDayNet: number;
  anomalyDates: Set<string>;
  onSelectDay: (day: TrendPoint) => void;
}

/**
 * The overview tab's "top days" grid: the highest-net days, each a button that
 * opens the drill-down for that day. Presentational - the page owns the
 * selection state and passes a single onSelectDay that clears the other
 * selections and sets the day (CBX-wave financial-reports split).
 */
export function TopDaysPanel({ topDays, hasData, maxDayNet, anomalyDates, onSelectDay }: TopDaysPanelProps) {
  const { t } = useTranslation("owner");
  return (
    <ContentPanel
      title={
        <span className="flex items-center gap-2"><Calendar size={16} className="text-accent" /> {t("finRep.topDaysTitle")}</span>
      }
      subtitle={t("finRep.topDaysSubtitle")}
    >
      {!topDays.length || !hasData ? (
        <div className="flex flex-col items-center gap-2 py-10 text-center">
          <Calendar size={26} className="text-content-secondary" />
          <p className="text-sm font-semibold text-content">{t("finRep.topDaysEmptyTitle")}</p>
          <p className="text-xs font-medium text-content-secondary">{t("finRep.topDaysEmptyHint")}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {topDays.map((d, i) => (
            <button
              key={d.isBucket && d.rangeEnd ? `${d.date}_${d.rangeEnd}` : d.date}
              type="button"
              onClick={() => onSelectDay(d)}
              className="focus-ring flex w-full items-center gap-3 rounded-2xl border border-line bg-sunken/50 p-3 text-start transition-colors duration-base hover:border-line-strong hover:bg-sunken"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-raised text-sm font-semibold text-content shadow-soft tabular-nums" aria-hidden>{i + 1}</span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-semibold tabular-nums text-content">
                    {t("finRep.rangeBucket", { from: d.date, to: d.rangeEnd })}
                    {anomalyDates.has(d.date) && (
                      <span title={t("finRep.anomalyDayTitle")}><AlertTriangle size={12} className="text-warning" /></span>
                    )}
                  </span>
                  <span className={cn("shrink-0 text-xs font-semibold tabular-nums", d.net >= 0 ? "text-success" : "text-danger")}>{formatCurrency(d.net)}</span>
                </span>
                <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-line">
                  <span
                    className={cn("block h-full rounded-full", d.net >= 0 ? "bg-success" : "bg-danger")}
                    style={{ width: `${Math.max(4, (Math.abs(d.net) / Math.abs(maxDayNet)) * 100)}%` }}
                  />
                </span>
                <span className="mt-1 block truncate text-label-sm font-medium tabular-nums text-content-secondary">{t("finRep.dayLine", { rev: formatCurrency(d.rev), exp: formatCurrency(d.exp) })}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </ContentPanel>
  );
}

export default TopDaysPanel;