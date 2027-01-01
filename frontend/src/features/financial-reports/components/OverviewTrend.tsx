import { useMemo, useState } from "react";
import { Activity, History } from "lucide-react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip as ReTooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useTranslation } from "react-i18next";

import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { ChartCard } from "@/components/shared/DisplayComponents";
import { FinanceTooltip, GranularitySwitch, TrendDataTable, compactTick } from "@/features/financial-reports";
import { useTrendGranularity } from "@/features/financial-reports/hooks/useTrendGranularity";
import type { TrendPoint } from "@/types/reports";

/**
 * The revenue and cost curve for the selected window, with the window before
 * it drawn behind.
 *
 * The overview tab used to have no chart at all — only totals, a target
 * widget and a list of the best days. A reader who opens "نظرة عامة" to find
 * out *how* the money moved had to switch tabs and rebuild the story. The
 * comparison is on by default here, because one curve says where the money
 * went and two say whether that was better or worse than the period before.
 */
export interface OverviewTrendProps {
  trends: TrendPoint[];
  previousTrends: TrendPoint[];
}

export function OverviewTrend({ trends, previousTrends }: OverviewTrendProps) {
  const { t } = useTranslation("owner");
  const [showPrev, setShowPrev] = useState(true);
  const { granularity, setGranularity, bucketed, bucketedPrevious } = useTrendGranularity(trends, previousTrends);

  const chartData = useMemo(
    () => bucketed.map((point, index) => ({
      ...point,
      previousRevenue: bucketedPrevious[index]?.rev,
      previousExpenses: bucketedPrevious[index]?.exp,
    })),
    [bucketed, bucketedPrevious],
  );
  const hasData = bucketed.some((point) => point.rev > 0 || point.exp > 0);
  const hasPrevious = bucketedPrevious.length === bucketed.length && bucketed.length > 0;

  return (
    <ChartCard
      title={
        <span className="flex items-center gap-2">
          <Activity size={16} className="text-accent" /> {t("finRep.trend.title")}
        </span>
      }
      subtitle={t("finRep.trend.subtitle")}
      data={chartData}
      height={320}
      emptyTitle={t("finRep.trend.emptyTitle")}
      emptyHint={t("finRep.trend.emptyHint")}
      className="overflow-hidden"
      badge={
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="outline" className="gap-1.5">
            <span className="h-2 w-2 rounded-full bg-chart-3" /> {t("finFeat.cashflow.revenue")}
          </Badge>
          <Badge variant="outline" className="gap-1.5">
            <span className="h-2 w-2 rounded-full bg-chart-7" /> {t("finFeat.cashflow.expenses")}
          </Badge>
          {showPrev && hasPrevious ? (
            <>
              <Badge variant="outline" className="gap-1.5">
                <span className="h-2 w-2 rounded-full bg-chart-3 opacity-50" /> {t("finFeat.cashflow.prevRevenue")}
              </Badge>
              <Badge variant="outline" className="gap-1.5">
                <span className="h-2 w-2 rounded-full bg-chart-7 opacity-50" /> {t("finFeat.cashflow.prevExpenses")}
              </Badge>
            </>
          ) : null}
        </div>
      }
      actions={
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <GranularitySwitch value={granularity} onChange={setGranularity} />
          {hasPrevious ? (
            <label className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border border-line bg-sunken/60 px-2.5 py-1.5 text-label-sm font-bold text-content-secondary">
              <History size={12} aria-hidden="true" />
              <Switch
                checked={showPrev}
                onCheckedChange={setShowPrev}
                aria-label={t("finRep.trend.prevToggle")}
              />
              {t("finRep.trend.prevToggle")}
            </label>
          ) : null}
        </div>
      }
    >
      {!hasData ? null : (
        <div className="h-[300px] w-full sm:h-[320px]" dir="ltr">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={chartData} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
              <defs>
                <linearGradient id="ovRev" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="var(--chart-3)" stopOpacity={0.28} />
                  <stop offset="95%" stopColor="var(--chart-3)" stopOpacity={0} />
                </linearGradient>
                <linearGradient id="ovExp" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="var(--chart-7)" stopOpacity={0.24} />
                  <stop offset="95%" stopColor="var(--chart-7)" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="8 8" vertical={false} stroke="var(--line-subtle)" opacity={0.5} />
              <XAxis
                dataKey="label"
                axisLine={false}
                tickLine={false}
                minTickGap={24}
                tick={{ fontSize: 10, fontWeight: 800, fill: "var(--color-content-secondary)" }}
                dy={8}
              />
              <YAxis
                axisLine={false}
                tickLine={false}
                width={56}
                tickFormatter={compactTick}
                tick={{ fontSize: 10, fontWeight: 800, fill: "var(--color-content-secondary)" }}
              />
              <ReTooltip content={<FinanceTooltip />} cursor={{ stroke: "var(--line-subtle)" }} />

              {showPrev && hasPrevious && (
                <>
                  <Line
                    type="monotone"
                    dataKey="previousRevenue"
                    name={t("finFeat.cashflow.prevRevenue")}
                    stroke="var(--chart-3)"
                    strokeOpacity={0.45}
                    strokeWidth={1.5}
                    strokeDasharray="6 4"
                    dot={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="previousExpenses"
                    name={t("finFeat.cashflow.prevExpenses")}
                    stroke="var(--chart-7)"
                    strokeOpacity={0.45}
                    strokeWidth={1.5}
                    strokeDasharray="6 4"
                    dot={false}
                  />
                </>
              )}

              <Area
                type="monotone"
                dataKey="rev"
                name={t("finFeat.cashflow.revenue")}
                stroke="var(--chart-3)"
                strokeWidth={2.5}
                fill="url(#ovRev)"
                dot={false}
                activeDot={{ r: 5, strokeWidth: 2, stroke: "var(--chart-3)", fill: "var(--color-raised)" }}
              />
              <Area
                type="monotone"
                dataKey="exp"
                name={t("finFeat.cashflow.expenses")}
                stroke="var(--chart-7)"
                strokeWidth={2.5}
                fill="url(#ovExp)"
                dot={false}
                activeDot={{ r: 5, strokeWidth: 2, stroke: "var(--chart-7)", fill: "var(--color-raised)" }}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}
      {hasData && <TrendDataTable points={bucketed} />}
    </ChartCard>
  );
}

export default OverviewTrend;
