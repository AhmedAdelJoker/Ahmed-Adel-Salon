/**
 * Forecast data: six monthly buckets + 30-day projection.
 *
 * Preferred path is one server computation (/financial-forecast — monthly
 * actuals on the ex-VAT basis plus a transparent projection with a band).
 * Older backends without the route fall back to six parallel summary
 * calls, kept verbatim so a rollback never loses the tab.
 */
import { useCallback, useMemo, useRef, useState } from "react";
import { toast } from "react-hot-toast";
import { useTranslation } from "react-i18next";

import api from "@/services/api";
import { adaptObject } from "@/services/apiAdapter";
import { monthLabelOf, toISODate } from "@/features/financial-reports/hooks/financialRange";
import {
  EMPTY_SUMMARY,
  safeNum,
  type SummaryPayload,
} from "@/features/financial-reports/hooks/financialSummaryMapper";
import { getIntlLocale } from "@/lib/format/locale";
import {
  lastNMonthKeys,
  type MonthlyBucket,
} from "@/lib/money/financialAnalytics";
import type { TrendPoint } from "@/types/reports";

export interface Projection30 {
  avgDailyNetRevenue: number;
  avgDailyExpenses: number;
  projNetRevenue: number;
  projExpenses: number;
  projOperatingNet: number;
  low: number;
  high: number;
  basisDays: number;
}

export interface UseFinancialForecastArgs {
  dailyTrends: TrendPoint[];
  hasData: boolean;
}

export function useFinancialForecast({ dailyTrends, hasData }: UseFinancialForecastArgs) {
  const { t, i18n } = useTranslation("owner");
  const locale = getIntlLocale(i18n.resolvedLanguage || i18n.language || "ar");

  const [monthly, setMonthly] = useState<MonthlyBucket[]>([]);
  const [monthlyLoading, setMonthlyLoading] = useState(false);
  const [monthlyLoaded, setMonthlyLoaded] = useState(false);
  const [projection30, setProjection30] = useState<Projection30 | null>(null);
  const monthlyRequestIdRef = useRef(0);

  const fetchSixMonthsLegacy = useCallback(
    async (requestId: number) => {
      try {
        const keys = lastNMonthKeys(6);
        const batches = await Promise.all(
          keys.map(async (key) => {
            const [year, month] = key.split("-").map(Number);
            const last = new Date(year, month, 0);
            try {
              const res = await api.get("/reports/financial-summary", {
                params: {
                  from_date: `${key}-01`,
                  to_date: toISODate(last),
                  compare: false,
                },
              });
              return adaptObject<SummaryPayload>(res, EMPTY_SUMMARY) || EMPTY_SUMMARY;
            } catch {
              return null;
            }
          }),
        );
        if (requestId !== monthlyRequestIdRef.current) return;
        const currentKey = toISODate(new Date()).slice(0, 7);
        const labelOf = (key: string) =>
          monthLabelOf(key, locale) + (key === currentKey ? ` (${t("finRep.forecast.partialMonth")})` : "");
        const buckets: MonthlyBucket[] = keys.map((key, index) => {
          const summary = batches[index];
          if (!summary) {
            return { key, label: labelOf(key), rev: null, exp: null, net: null };
          }
          const rev =
            summary.totals.net_revenue !== undefined
              ? safeNum(summary.totals.net_revenue)
              : safeNum(summary.totals.revenue);
          const exp = safeNum(summary.totals.expenses);
          return { key, label: labelOf(key), rev, exp, net: rev - exp };
        });
        const availableCount = batches.filter(Boolean).length;
        if (availableCount === 0) {
          setMonthly([]);
          setMonthlyLoaded(false);
          toast.error(t("finFeat.toast.monthsLoadFailed"));
          return;
        }
        setMonthly(buckets);
        setMonthlyLoaded(true);
      } catch {
        if (requestId !== monthlyRequestIdRef.current) return;
        setMonthly([]);
        setMonthlyLoaded(false);
        toast.error(t("finFeat.toast.monthsLoadFailed"));
      }
    },
    [locale, t],
  );

  const fetchSixMonths = useCallback(async () => {
    if (monthlyLoading) return;
    const requestId = ++monthlyRequestIdRef.current;
    setMonthlyLoading(true);
    try {
      const res = await api.get("/reports/financial-forecast", { params: { months: 6 } });
      if (requestId !== monthlyRequestIdRef.current) return;
      const payload = adaptObject<{
        months?: Array<{
          key: string;
          revenue?: number;
          net_revenue?: number;
          expenses?: number;
        }>;
        projection_30d?: {
          avg_daily_net_revenue?: number;
          avg_daily_expenses?: number;
          proj_net_revenue?: number;
          proj_expenses?: number;
          proj_operating_net?: number;
          low?: number;
          high?: number;
        };
        basis_days?: number;
      }>(res, {});
      const rows = payload?.months;
      if (Array.isArray(rows) && rows.length) {
        const currentKey = toISODate(new Date()).slice(0, 7);
        setMonthly(
          rows.map((row) => {
            const rev = row.net_revenue !== undefined ? safeNum(row.net_revenue) : safeNum(row.revenue);
            const exp = safeNum(row.expenses);
            const label =
              monthLabelOf(row.key, locale) +
              (row.key === currentKey ? ` (${t("finRep.forecast.partialMonth")})` : "");
            return { key: row.key, label, rev, exp, net: rev - exp };
          }),
        );
        setMonthlyLoaded(true);
        const proj = payload?.projection_30d;
        if (proj) {
          setProjection30({
            avgDailyNetRevenue: safeNum(proj.avg_daily_net_revenue),
            avgDailyExpenses: safeNum(proj.avg_daily_expenses),
            projNetRevenue: safeNum(proj.proj_net_revenue),
            projExpenses: safeNum(proj.proj_expenses),
            projOperatingNet: safeNum(proj.proj_operating_net),
            low: safeNum(proj.low),
            high: safeNum(proj.high),
            basisDays: safeNum(payload.basis_days) || 30,
          });
        }
        return;
      }
      throw new Error("empty forecast payload");
    } catch {
      if (requestId !== monthlyRequestIdRef.current) return;
      await fetchSixMonthsLegacy(requestId);
    } finally {
      if (requestId === monthlyRequestIdRef.current) setMonthlyLoading(false);
    }
  }, [monthlyLoading, locale, fetchSixMonthsLegacy]);

  /** 30-day outlook: server projection (with band) when loaded, else the
      transparent 14-day client average over the daily series. */
  const forecast = useMemo(() => {
    if (projection30 && projection30.basisDays >= 7) {
      const dailyNet = projection30.avgDailyNetRevenue - projection30.avgDailyExpenses;
      const cumulative: Array<{ name: string; net: number }> = [];
      let acc = 0;
      for (let i = 1; i <= 30; i += 1) {
        acc += dailyNet;
        if (i % 3 === 0 || i === 30) cumulative.push({ name: t("finFeat.cumulativeDay", { n: i }), net: Math.round(acc) });
      }
      return {
        avgRev: projection30.avgDailyNetRevenue,
        avgExp: projection30.avgDailyExpenses,
        projRev: projection30.projNetRevenue,
        projExp: projection30.projExpenses,
        projNet: projection30.projOperatingNet,
        basisDays: projection30.basisDays,
        cumulative,
        bandLow: projection30.low,
        bandHigh: projection30.high,
      };
    }
    const trends = dailyTrends;
    if (!hasData || !trends.length) return null;
    const window = trends.slice(-14);
    const n = window.length || 1;
    const avgRev = window.reduce((sum, point) => sum + point.rev, 0) / n;
    const avgExp = window.reduce((sum, point) => sum + point.exp, 0) / n;
    const cumulative: Array<{ name: string; net: number }> = [];
    let acc = 0;
    for (let i = 1; i <= 30; i += 1) {
      acc += avgRev - avgExp;
      if (i % 3 === 0 || i === 30) cumulative.push({ name: t("finFeat.cumulativeDay", { n: i }), net: Math.round(acc) });
    }
    return {
      avgRev,
      avgExp,
      projRev: avgRev * 30,
      projExp: avgExp * 30,
      projNet: (avgRev - avgExp) * 30,
      basisDays: n,
      cumulative,
    };
  }, [hasData, dailyTrends, t, projection30]);

  return {
    monthly,
    monthlyLoading,
    monthlyLoaded,
    projection30,
    forecast,
    fetchSixMonths,
  };
}
