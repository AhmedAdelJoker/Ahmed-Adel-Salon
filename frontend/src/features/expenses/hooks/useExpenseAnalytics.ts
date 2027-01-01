import { useCallback, useEffect, useState } from "react";
import api from "@/services/api";
import type { ExpensePeriodAnalytics } from "@/types/expenses";
import { salonDayKey } from "@/lib/format/salonTime";

/** The salon calendar day the browser is looking at (Africa/Cairo). */
function salonToday(): string {
  return salonDayKey(new Date());
}

function normalizeAnalyticsMonth(value: string | null): string {
  const currentMonth = salonToday().slice(0, 7);
  return value && /^\d{4}-(0[1-9]|1[0-2])$/.test(value) && value <= currentMonth
    ? value
    : currentMonth;
}

/**
 * The analytics slice of the expenses page: the monthly period-analytics
 * fetch plus the month the owner is inspecting.
 *
 * Extracted verbatim from useExpensesData (same dependencies, same
 * behaviour) so the slice can be tested on its own and the parent hook keeps
 * one responsibility less. `reportingParams` returns the shared filter
 * vocabulary (category / payment / creator / search) the analytics endpoint
 * accepts alongside its own month window.
 */
export function useExpenseAnalytics(
  initialMonth: string | null,
  reportingParams: () => Record<string, unknown>,
) {
  const [periodAnalytics, setPeriodAnalytics] =
    useState<ExpensePeriodAnalytics | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [analyticsMonth, setAnalyticsMonthState] = useState(() =>
    normalizeAnalyticsMonth(initialMonth),
  );
  const setAnalyticsMonth = useCallback((month: string) => {
    setAnalyticsMonthState(normalizeAnalyticsMonth(month));
  }, []);

  useEffect(() => {
    let cancelled = false;
    setAnalyticsLoading(true);
    api
      .get("/expenses/analytics/period", {
        params: { ...reportingParams(), month: analyticsMonth },
      })
      .then((response) => {
        if (!cancelled) setPeriodAnalytics(response.data || null);
      })
      .catch(() => {
        if (!cancelled) setPeriodAnalytics(null);
      })
      .finally(() => {
        if (!cancelled) setAnalyticsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [reportingParams, analyticsMonth]);

  return { periodAnalytics, analyticsLoading, analyticsMonth, setAnalyticsMonth };
}
