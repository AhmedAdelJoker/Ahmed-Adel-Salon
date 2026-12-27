import { useCallback, useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient, keepPreviousData } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import api from "@/services/api";
import { adaptObject } from "@/services/apiAdapter";
import { useAuth } from "@/context/AuthContext";
import { loadErrorMessage } from "@/lib/core/asyncError";
import { dashboardQueryKeys, OWNER_STALE_MS } from "@/lib/dashboardQueryKeys";
import { DEFAULT_STATS, PERIODS } from "@/features/reports-dashboard/constants";
import type {
  DashboardStats,
  ServiceSlice,
  WeeklyRow,
} from "@/features/reports-dashboard/constants";

interface DashboardApiPayload {
  stats?: Record<string, number> & {
    occupancy?: number;
    service_breakdown?: ServiceSlice[];
  };
  weekly_data?: WeeklyRow[];
  service_distribution?: ServiceSlice[];
}

interface ReportsDashboardData {
  stats: DashboardStats;
  weeklyData: WeeklyRow[];
  serviceDistribution: ServiceSlice[];
}

export function useReportsDashboard() {
  const { t } = useTranslation("owner");
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const reportScope = searchParams.get("scope");
  const employeeId = searchParams.get("employeeId");
  const employeeName = searchParams.get("employeeName");

  // The period lives in the URL (`?period=month`) like scope/employeeId
  // already did, so a dashboard view can be bookmarked, shared, and --
  // crucially -- landed on correctly by the ranking-table drill-down,
  // which navigates here with a period in the query string. It previously
  // initialized local state once and silently ignored that parameter.
  const urlPeriod = searchParams.get("period");
  const isKnownPeriod = (value: string | null): value is string =>
    value != null && PERIODS.some((p) => p.value === value);

  const [period, setPeriodState] = useState<string>(() =>
    isKnownPeriod(urlPeriod) ? urlPeriod : "week",
  );
  const [chartType, setChartType] = useState("area");

  useEffect(() => {
    if (
      urlPeriod != null &&
      PERIODS.some((p) => p.value === urlPeriod) &&
      urlPeriod !== period
    ) {
      setPeriodState(urlPeriod);
    }
  }, [urlPeriod, period]);

  const setPeriod = useCallback(
    (next: string) => {
      setPeriodState(next);
      setSearchParams(
        (prev) => {
          const params = new URLSearchParams(prev);
          params.set("period", next);
          return params;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const queryKey = useMemo(
    () => dashboardQueryKeys.ownerStats(period, reportScope, employeeId),
    [period, reportScope, employeeId],
  );

  const query = useQuery<ReportsDashboardData>({
    queryKey,
    placeholderData: keepPreviousData,
    staleTime: OWNER_STALE_MS,
    queryFn: async () => {
      const res = await api.get("/owner/dashboard-stats", {
        // No `scope` param: on this endpoint `scope` is a legacy alias of the
        // period, so sending the URL's employee-scope ("employee") was read as
        // an invalid period and answered 422. The employee filter travels in
        // `employee_id`; the period travels in `period`.
        params: { employee_id: employeeId, period },
      });
      const data = adaptObject(res.data) as DashboardApiPayload;

      const hasRealWeekly =
        Array.isArray(data.weekly_data) &&
        data.weekly_data.some((d) => Number(d.revenue) > 0);

      // A missing field is zero, not an invented figure. `null` occupancy,
      // `null` monthGoal, `null` trends and a `null` new-customers count are
      // preserved: "the server could not compute it" / "no target
      // configured" / "no measurable previous window" must survive to the
      // screen as "—"/"no comparison", not become the 0 ("flat") in
      // DEFAULT_STATS.
      const TREND_KEYS = [
        "todayRevenueTrend",
        "todayExpensesTrend",
        "netProfitTrend",
        "todayAppointmentsTrend",
        "avgInvoiceTrend",
        "occupancyTrend",
      ];
      const rawOccupancy = data.stats?.occupancy;
      const mergedStats = {
        ...DEFAULT_STATS,
        ...Object.fromEntries(
          Object.entries(data.stats || {}).filter(([key, v]) => {
            if (key === "occupancy" || key === "monthGoal") return false;
            if (v == null) {
              // `collectionEfficiency` is null when the period had no revenue
              // to collect against -- unknown, not 0%. Keep it null so the
              // panel prints "—" instead of claiming nothing was collected.
              return (
                TREND_KEYS.includes(key) ||
                key === "newCustomersThisWeek" ||
                key === "collectionEfficiency"
              );
            }
            return (
              typeof v !== "object" &&
              String(v) !== "" &&
              !Number.isNaN(Number(v as any))
            );
          }),
        ),
        occupancy: rawOccupancy ?? null,
        monthGoal: data.stats?.monthGoal ?? null,
      } as DashboardStats;

      const weeklyData =
        hasRealWeekly && Array.isArray(data.weekly_data) ? data.weekly_data : [];

      let serviceDistribution: ServiceSlice[] = [];
      if (data.service_distribution?.length) {
        serviceDistribution = data.service_distribution;
      } else if (data.stats?.service_breakdown?.length) {
        serviceDistribution = data.stats.service_breakdown;
      }

      return { stats: mergedStats, weeklyData, serviceDistribution };
    },
  });

  const loadData = useCallback(async () => {
    await queryClient.refetchQueries({ queryKey, exact: true });
  }, [queryClient, queryKey]);

  const handlePeriodChange = setPeriod;

  const stats = query.data?.stats ?? DEFAULT_STATS;
  const weeklyData = query.data?.weeklyData ?? [];
  const serviceDistribution = query.data?.serviceDistribution ?? [];
  const chartRows = useMemo(
    () => (Array.isArray(weeklyData) ? weeklyData : []),
    [weeklyData],
  );
  const displayName = user?.full_name || t("reports.welcomeFallback", { defaultValue: "Manager" });
  const scopeLabel = employeeId
    ? t("reports.customScope", { name: employeeName || t("reports.employeeLabel", { id: employeeId }) })
    : t("reports.fullScope");

  return {
    stats,
    weeklyData,
    serviceDistribution,
    loading: query.isLoading,
    // `keepPreviousData` keeps the old period on screen while the new one
    // loads. That is good for layout stability and bad for meaning: the
    // header already names the NEW period. Callers use this to mark the
    // figures as not-yet-current (and to refuse exporting them).
    isStale: query.isPlaceholderData,
    // A same-period refetch (manual refresh or the 60s poll) also means the
    // figures on screen are in flight -- an export taken now can race the
    // response. `isPlaceholderData` alone does not cover it.
    refreshing: query.isFetching,
    period,
    chartType,
    // The request failed, so keep the numbers off the screen and say so.
    loadError: query.error
      ? loadErrorMessage(query.error, "بيانات لوحة التقارير")
      : null,
    reportScope,
    employeeId,
    employeeName,
    displayName,
    scopeLabel,
    chartRows,
    loadData,
    handlePeriodChange,
    setPeriod,
    setChartType,
  };
}

export type UseReportsDashboardReturn = ReturnType<typeof useReportsDashboard>;
