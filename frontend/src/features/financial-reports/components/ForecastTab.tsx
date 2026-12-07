import { BarChart3, BellRing, CalendarRange, Zap } from "lucide-react";

import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip as ReTooltip,
  XAxis,
  YAxis,
} from "recharts";

import { Card, CardContent } from "@/components/ui/card";

import { Button } from "@/components/ui/button";

import { Badge } from "@/components/ui/badge";

import { cn, formatCurrency } from "@/lib/core/utils";

import { useTranslation } from "react-i18next";

import { ChartCard } from "@/components/shared/DisplayComponents";

import { PremiumCard } from "@/components/shared/PremiumUI";

import { FinanceTooltip } from "@/features/financial-reports";

import { compactTick } from "@/features/financial-reports/utils";

import AIInsights from "@/components/AIInsights";

import type { MonthlyBucket } from "@/lib/money/financialAnalytics";

export interface ForecastTabProps {
  monthly: MonthlyBucket[];

  monthlyLoading: boolean;

  monthlyLoaded: boolean;

  forecast: {
    avgRev: number;

    avgExp: number;

    projRev: number;

    projExp: number;

    projNet: number;

    basisDays: number;

    cumulative: Array<{ name: string; net: number }>;
  } | null;

  aiInsights: Parameters<typeof AIInsights>[0]["data"];

  fetchSixMonths: () => void;
}

export function ForecastTab({
  monthly,

  monthlyLoading,

  monthlyLoaded,

  forecast,

  aiInsights,

  fetchSixMonths,
}: ForecastTabProps) {
  const { t } = useTranslation("owner");
  const monthlyHasGaps = monthly.some((bucket) => bucket.rev === null || bucket.exp === null);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {!monthlyLoaded ? (
          <Card className="overflow-hidden rounded-2xl border-line/70 shadow-soft">
            <CardContent className="flex flex-col items-center gap-2 py-10 text-center">
              <CalendarRange size={26} className="text-content-secondary" />

              <p className="text-sm font-bold text-content">
                {t("finRep.forecast.monthlyIdleTitle")}
              </p>

              <p className="text-xs font-bold text-content-secondary">
                {t("finRep.forecast.monthlyIdleHint")}
              </p>

              <Button
                onClick={fetchSixMonths}
                loading={monthlyLoading}
                variant="outline"
                size="sm"
                className="mt-2 min-h-11 shrink-0 gap-2 text-label-sm font-bold"
              >
                <BarChart3 size={14} /> {t("finRep.forecast.loadMonthly")}
              </Button>
            </CardContent>
          </Card>
        ) : (
          <ChartCard
            title={
              <span className="flex items-center gap-2">
                <CalendarRange size={16} className="text-accent" />{" "}
                {t("finRep.forecast.monthlyTitle")}
              </span>
            }
            subtitle={monthlyHasGaps ? t("finRep.forecast.monthlyPartial") : t("finRep.forecast.monthlySubtitle")}
            actions={monthlyHasGaps ? (
              <Button onClick={fetchSixMonths} loading={monthlyLoading} variant="outline" size="sm" className="min-h-11 shrink-0 text-label-sm font-bold">
                {t("finRep.forecast.retryMonthly")}
              </Button>
            ) : undefined}
            data={monthly}
            height={260}
            className="overflow-hidden rounded-2xl border-line/70 shadow-soft"
          >
            <div className="h-[260px] w-full" dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={monthly}
                  margin={{ top: 8, right: 8, left: 8, bottom: 0 }}
                >
                  <CartesianGrid
                    strokeDasharray="8 8"
                    vertical={false}
                    stroke="var(--line-subtle)"
                    opacity={0.5}
                  />

                  <XAxis
                    dataKey="label"
                    axisLine={false}
                    tickLine={false}
                    tick={{
                      fontSize: 10,
                      fontWeight: 800,
                      fill: "var(--color-content-secondary)",
                    }}
                    dy={8}
                  />

                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    width={56}
                    tickFormatter={compactTick}
                    tick={{
                      fontSize: 10,
                      fontWeight: 800,
                      fill: "var(--color-content-secondary)",
                    }}
                  />

                  <ReTooltip
                    content={<FinanceTooltip />}
                    cursor={{ stroke: "var(--line-subtle)" }}
                  />

                  <Legend wrapperStyle={{ fontSize: 11, fontWeight: 800 }} />

                  <Bar
                    dataKey="rev"
                    name={t("finFeat.cashflow.revenue")}
                    fill="var(--chart-3)"
                    radius={[6, 6, 0, 0]}
                    maxBarSize={28}
                  />

                  <Bar
                    dataKey="exp"
                    name={t("finFeat.cashflow.expenses")}
                    fill="var(--chart-7)"
                    radius={[6, 6, 0, 0]}
                    maxBarSize={28}
                  />

                  <Line
                    type="monotone"
                    dataKey="net"
                    name={t("finFeat.cashflow.net")}
                    stroke="var(--chart-2)"
                    strokeWidth={2.5}
                    dot={{ r: 3, fill: "var(--chart-2)" }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </ChartCard>
        )}

        {!forecast ? (
          <Card className="overflow-hidden rounded-2xl border-line/70 shadow-soft">
            <CardContent className="flex flex-col items-center gap-2 py-10 text-center">
              <Zap size={26} className="text-content-secondary" />

              <p className="text-sm font-bold text-content">
                {t("finRep.forecast.noProjectionTitle")}
              </p>

              <p className="text-xs font-bold text-content-secondary">
                {t("finRep.forecast.noProjectionHint")}
              </p>
            </CardContent>
          </Card>
        ) : (
          <ChartCard
            title={
              <span className="flex items-center gap-2">
                <Zap size={16} className="text-accent" />{" "}
                {t("finRep.forecast.cashflowTitle")}
              </span>
            }
            subtitle={t("finRep.forecast.cashflowSubtitle", {
              days: forecast.basisDays,
            })}
            data={forecast.cumulative}
            height={260}
            className="overflow-hidden rounded-2xl border-line/70 shadow-soft"
          >
            <div className="grid grid-cols-3 gap-3 text-center">
              <div className="rounded-2xl border border-success-line bg-success-bg p-3">
                <p className="text-label-sm font-bold text-success-content">
                  {t("finRep.forecast.projRevenue")}
                </p>

                <p className="mt-1 text-sm font-bold tabular-nums text-success-content">
                  {formatCurrency(forecast.projRev)}
                </p>
              </div>

              <div className="rounded-2xl border border-danger-line bg-danger-bg p-3">
                <p className="text-label-sm font-bold text-danger-content">
                  {t("finRep.forecast.projExpenses")}
                </p>

                <p className="mt-1 text-sm font-bold tabular-nums text-danger-content">
                  {formatCurrency(forecast.projExp)}
                </p>
              </div>

              <div
                className={cn(
                  "rounded-2xl border p-3",

                  forecast.projNet >= 0
                    ? "border-success-line bg-success-bg"
                    : "border-danger-line bg-danger-bg",
                )}
              >
                <p className="text-label-sm font-bold text-content-secondary">
                  {t("finRep.forecast.projNet")}
                </p>

                <p
                  className={cn(
                    "mt-1 text-sm font-bold tabular-nums",

                    forecast.projNet >= 0 ? "text-success-content" : "text-danger-content",
                  )}
                >
                  {formatCurrency(forecast.projNet)}
                </p>
              </div>
            </div>

            <div className="mt-4 h-[150px] w-full" dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={forecast.cumulative}
                  margin={{ top: 8, right: 8, left: 8, bottom: 0 }}
                >
                  <defs>
                    <linearGradient
                      id="finForecast"
                      x1="0"
                      y1="0"
                      x2="0"
                      y2="1"
                    >
                      <stop
                        offset="5%"
                        stopColor="var(--chart-5)"
                        stopOpacity={0.28}
                      />

                      <stop
                        offset="95%"
                        stopColor="var(--chart-5)"
                        stopOpacity={0}
                      />
                    </linearGradient>
                  </defs>

                  <CartesianGrid
                    strokeDasharray="8 8"
                    vertical={false}
                    stroke="var(--line-subtle)"
                    opacity={0.5}
                  />

                  <XAxis
                    dataKey="name"
                    axisLine={false}
                    tickLine={false}
                    tick={{
                      fontSize: 10,
                      fontWeight: 800,
                      fill: "var(--color-content-secondary)",
                    }}
                    dy={8}
                  />

                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    width={56}
                    tickFormatter={compactTick}
                    tick={{
                      fontSize: 10,
                      fontWeight: 800,
                      fill: "var(--color-content-secondary)",
                    }}
                  />

                  <ReTooltip
                    content={<FinanceTooltip />}
                    cursor={{ stroke: "var(--line-subtle)" }}
                  />

                  <Area
                    type="monotone"
                    dataKey="net"
                    name={t("finRep.forecast.cumulativeLine")}
                    stroke="var(--chart-5)"
                    strokeWidth={2.5}
                    strokeDasharray="6 4"
                    fill="url(#finForecast)"
                    dot={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>

            <p className="mt-3 text-label-sm font-bold text-content-secondary">
              {t("finRep.forecast.avgLine", {
                rev: formatCurrency(forecast.avgRev),
                exp: formatCurrency(forecast.avgExp),
              })}
            </p>
          </ChartCard>
        )}
      </div>

      <PremiumCard hoverable={false} className="border-accent/20 bg-accent/5">
        <div className="space-y-5">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-4">
              <div className="rounded-2xl border border-accent/20 bg-accent/10 p-3 text-accent">
                <BellRing size={24} />
              </div>

              <div>
                <h3 className="text-xl font-bold tracking-tight text-content sm:text-2xl">
                  {t("finRep.forecast.advisorTitle")}
                </h3>

                <p className="mt-1 text-label-sm font-bold text-content-secondary">
                  {t("finRep.forecast.advisorSubtitle")}
                </p>
              </div>
            </div>

            <Badge variant="outline" className="w-fit text-label-sm font-bold">
              {t("finRep.forecast.analysisBadge")}
            </Badge>
          </div>

          <AIInsights data={aiInsights} isSidebar />
        </div>
      </PremiumCard>
    </div>
  );
}
