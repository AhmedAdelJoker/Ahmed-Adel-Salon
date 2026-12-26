import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import cashboxService from "@/services/cashboxService";
import { adaptObject } from "@/services/apiAdapter";
import { getApiErrorMessage } from "@/lib/core/utils";
import type { CashboxSummary, CashboxTrendPoint, CashboxInsights } from "@/types/cashbox";
import { emptySummary, type ScopeRange } from "@/features/cashbox/utils/cashboxHelpers";

function normalizeSummary(raw: unknown): CashboxSummary {
  const base = adaptObject<CashboxSummary>(raw, emptySummary()) ?? emptySummary();
  const empty = emptySummary();
  const num = (value: unknown, fallback: number) => {
    const n = Number(value ?? fallback);
    return Number.isFinite(n) ? n : fallback;
  };
  return {
    total_in: num(base.total_in, 0),
    total_out: num(base.total_out, 0),
    cash_balance: num(base.cash_balance, 0),
    today_sales: num(base.today_sales, 0),
    today_expenses: num(base.today_expenses, 0),
    today_net: num(base.today_net, 0),
    cash_in: num(base.cash_in, empty.cash_in),
    cash_out: num(base.cash_out, empty.cash_out),
    cash_balance_detail: num(base.cash_balance_detail, empty.cash_balance_detail),
    non_cash_in: num(base.non_cash_in, empty.non_cash_in),
    non_cash_out: num(base.non_cash_out, empty.non_cash_out),
    non_cash_balance: num(base.non_cash_balance, empty.non_cash_balance),
    cash_today_sales: num(base.cash_today_sales, empty.cash_today_sales),
    cash_today_expenses: num(base.cash_today_expenses, empty.cash_today_expenses),
    cash_today_net: num(base.cash_today_net, empty.cash_today_net),
    non_cash_today_sales: num(base.non_cash_today_sales, empty.non_cash_today_sales),
    non_cash_today_expenses: num(base.non_cash_today_expenses, empty.non_cash_today_expenses),
    non_cash_today_net: num(base.non_cash_today_net, empty.non_cash_today_net),
    drawer_balance: num(base.drawer_balance, empty.drawer_balance),
    drawer_open_shifts: num(base.drawer_open_shifts, 0),
    by_payment_method: base.by_payment_method ?? {},
    period_label: String(base.period_label ?? empty.period_label),
    period_start: base.period_start ?? null,
    period_end: base.period_end ?? null,
    period_in: num(base.period_in, 0),
    period_out: num(base.period_out, 0),
    period_net: num(base.period_net, 0),
    period_cash_in: num(base.period_cash_in, 0),
    period_cash_out: num(base.period_cash_out, 0),
    period_cash_net: num(base.period_cash_net, 0),
    period_non_cash_in: num(base.period_non_cash_in, 0),
    period_non_cash_out: num(base.period_non_cash_out, 0),
    period_non_cash_net: num(base.period_non_cash_net, 0),
  };
}

function normalizeTrend(raw: unknown): CashboxTrendPoint[] {
  if (!Array.isArray(raw)) return [];
  return (raw as unknown[]).map((p) => {
    const obj = p as Record<string, unknown>;
    return {
      date: String(obj.date ?? obj.name ?? ""),
      label: String(obj.label ?? obj.name ?? ""),
      in: Number(obj.in ?? 0),
      out: Number(obj.out ?? 0),
      net: Number(obj.net ?? 0),
      cash_in: Number(obj.cash_in ?? 0),
      non_cash_in: Number(obj.non_cash_in ?? 0),
    };
  });
}

/**
 * Scoped overview query (extracted from useCashbox - CBX-005).
 *
 * One call carries summary + trend + drawer + insights for the resolved scope
 * range; the summary fallback only fires when the payload truly lacks it. The
 * query key is byte-identical to the original so socket invalidations on
 * ["cashbox"] and scope changes keep sharing one cache (no double-fetch).
 */
export function useCashboxOverview({ scopeRange, insightDays }: { scopeRange: ScopeRange; insightDays: number }) {
  const { t } = useTranslation("owner");

  const overviewQuery = useQuery({
    queryKey: ["cashbox", "overview", scopeRange.from ?? "", scopeRange.to ?? "", insightDays],
    queryFn: async () => {
      const pd = { from_date: scopeRange.from, to_date: scopeRange.to };
      // One overview call carries summary + stats + insights; the summary
      // fallback only fires when the payload truly lacks it.
      const overview = await cashboxService.getOverview({ ...pd, insights_days: insightDays });
      const sumRaw = overview?.summary ?? (await cashboxService.getSummary(pd));
      return { overview, sumRaw };
    },
    staleTime: 30_000,
  });

  const summary = useMemo(
    () => normalizeSummary(overviewQuery.data?.sumRaw),
    [overviewQuery.data],
  );
  const trend = useMemo(
    () => normalizeTrend(overviewQuery.data?.overview?.trend),
    [overviewQuery.data],
  );
  const insights = (overviewQuery.data?.overview?.insights as CashboxInsights | undefined) ?? null;
  const drawer = useMemo(() => {
    const d = overviewQuery.data?.overview?.drawer as Record<string, unknown> | undefined;
    if (d) {
      return {
        balance: Number(d.balance ?? 0),
        open_shifts: Number(d.open_shifts ?? 0),
        expected_cash: d.expected_cash != null ? Number(d.expected_cash) : null,
        opening_cash: d.opening_cash != null ? Number(d.opening_cash) : null,
      };
    }
    const sumRaw = overviewQuery.data?.sumRaw as Record<string, unknown> | undefined;
    return {
      balance: Number(sumRaw?.drawer_balance ?? 0),
      open_shifts: Number(sumRaw?.drawer_open_shifts ?? 0),
      expected_cash: null,
      opening_cash: null,
    };
  }, [overviewQuery.data]);

  return {
    summary,
    trend,
    insights,
    drawer,
    statsLoading: overviewQuery.isLoading,
    insightsLoading: overviewQuery.isLoading,
    error: overviewQuery.error ? getApiErrorMessage(overviewQuery.error, t("cashbox.loadError")) : null,
    lastUpdatedAt: overviewQuery.dataUpdatedAt ? new Date(overviewQuery.dataUpdatedAt).toISOString() : null,
    refetch: overviewQuery.refetch,
    isRefetching: overviewQuery.isRefetching,
  };
}