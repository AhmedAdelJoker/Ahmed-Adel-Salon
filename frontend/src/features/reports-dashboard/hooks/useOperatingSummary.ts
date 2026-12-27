import { useCallback, useMemo } from "react";
import { useQuery, useQueryClient, keepPreviousData } from "@tanstack/react-query";

import api from "@/services/api";
import { adaptObject } from "@/services/apiAdapter";
import { loadErrorMessage } from "@/lib/core/asyncError";
import { dashboardQueryKeys, OWNER_STALE_MS } from "@/lib/dashboardQueryKeys";

export interface DailyPoint {
  date: string;
  revenue: number;
  appointments: number;
  is_today: boolean;
}

export interface RankedBarber {
  id?: number;
  name: string;
  invoices: number;
  revenue: number;
}

export interface RankedService {
  name: string;
  count: number;
  revenue: number;
}

export interface DayStatus {
  now: string;
  is_open: boolean;
  open_shift: {
    id: number;
    user_id: number;
    opening_cash: number;
    opened_at: string | null;
    hours_open: number | null;
    overdue: boolean;
  } | null;
  last_closed_at: string | null;
  last_closing_cash: number | null;
}

export interface CancellationStats {
  count: number;
  total: number;
  /** null when there are no appointments in the window. */
  rate: number | null;
}

export interface OperatingSummary {
  /** null when the server could not build the series. Not an empty array. */
  daily: DailyPoint[] | null;
  previous_window_average: number | null;
  top_barbers: RankedBarber[] | null;
  top_services: RankedService[] | null;
  day_status: DayStatus | null;
  cancellations: CancellationStats | null;
  generated_at: string;
}

export interface UseOperatingSummaryReturn {
  summary: OperatingSummary | null;
  loading: boolean;
  /** Section-level availability, so one failed panel cannot blank the cockpit. */
  failures: {
    daily: boolean;
    barbers: boolean;
    services: boolean;
    status: boolean;
  };
  error: string | null;
  reload: () => void;
}

const NOTHING: OperatingSummary = {
  daily: null,
  previous_window_average: null,
  top_barbers: null,
  top_services: null,
  day_status: null,
  cancellations: null,
  generated_at: "",
};

/**
 * Feeds the redesigned cockpit: daily sparkline, staff and service rankings, and
 * the state of the trading day.
 *
 * Deliberately separate from `useReportsDashboard`, which owns the period-scoped
 * KPIs and the demo-mode logic. Mixing them would mean one hook deciding whether
 * a figure is real, and the "did this section load" answer here would have to be
 * reconciled against that decision. Keeping them apart means the period selector
 * cannot change what "the salon is open right now" means.
 */
export function useOperatingSummary(days = 14): UseOperatingSummaryReturn {
  const queryClient = useQueryClient();
  const queryKey = useMemo(() => dashboardQueryKeys.operatingSummary(days), [days]);

  const query = useQuery<OperatingSummary>({
    queryKey,
    placeholderData: keepPreviousData,
    staleTime: OWNER_STALE_MS,
    queryFn: async () => {
      const res = await api.get("/owner/operating-summary", {
        params: { days },
      });
      const data = adaptObject(res.data) as OperatingSummary;
      return { ...NOTHING, ...data };
    },
  });

  const reload = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey });
  }, [queryClient, queryKey]);

  // A failed request means every section is unavailable. Each panel says so
  // individually rather than the cockpit showing one global banner and empty
  // boxes that look like zeroes. On a background-refetch failure React Query
  // keeps the previous data, so `summary` stays populated and only `error`
  // reports the stale state.
  //
  // While the FIRST load is in flight, nothing has failed yet: marking the
  // sections unavailable there made every panel render "unavailable" during
  // the normal load instead of its loading state.
  const summary = query.data ?? null;

  const failures = useMemo(() => {
    const unavailable = !summary && !query.isLoading;
    return {
      daily: unavailable || (summary !== null && summary.daily === null),
      barbers: unavailable || (summary !== null && summary.top_barbers === null),
      services: unavailable || (summary !== null && summary.top_services === null),
      status: unavailable || (summary !== null && summary.day_status === null),
    };
  }, [summary, query.isLoading]);

  return {
    summary,
    loading: query.isLoading,
    failures,
    error: query.error
      ? loadErrorMessage(query.error, "تعذّر تحميل ملخّص التشغيل")
      : null,
    reload,
  };
}
