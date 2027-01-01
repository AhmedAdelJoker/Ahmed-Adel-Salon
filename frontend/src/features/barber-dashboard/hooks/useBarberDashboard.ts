import { useAuth } from "@/context/AuthContext";
import { useState, useEffect, useCallback, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "react-hot-toast";
import { barberService } from "@/services/barberService";
import payrollService from "@/services/payrollService";
import { adaptObject } from "@/services/apiAdapter";
import { loadErrorMessage } from "@/lib/core/asyncError";
import { dashboardQueryKeys, LIVE_STALE_MS } from "@/lib/dashboardQueryKeys";
import { statusChangeMessage } from "@/lib/barberStatus";
import { useSocket } from "@/context/SocketContext";

export interface BarberQueueRow {
  id: string | number;
  status: string;
  customer_name?: string | null;
  service_name?: string | null;
  start_time?: string | null;
  isWaiting?: boolean;
  [key: string]: unknown;
}

export interface PerformanceDatum {
  date: string;
  revenue: number;
  services: number;
  [key: string]: unknown;
}

export interface ProjectedSalary {
  net_salary?: number | string | null;
  metrics?: { attendance_percent?: number | string | null; [key: string]: unknown } | null;
  [key: string]: unknown;
}

interface BarberStatsResponse {
  earned_commission?: number;
  total_customers?: number;
  services_today?: number;
  received_advances?: number;
  /** Latest punch today: in / break / break_end / out, or null if none. */
  presence_status?: string | null;
  is_checked_in?: boolean;
  [key: string]: unknown;
}

interface EarningsSummaryResponse {
  week?: number;
  pending?: number;
  [key: string]: unknown;
}

interface BarberQueueResponse {
  waiting?: BarberQueueRow[];
  completed?: BarberQueueRow[];
  [key: string]: unknown;
}

/**
 * Flatten the two queue buckets into the rows the board renders, marking
 * which half of the day each row belongs to.
 *
 * A pure function so the dashboard and the workstation's picker derive the
 * same rows from the same payload — the picker keeps its own filtering on
 * top, but the base shape is not spelled out twice.
 */
export function deriveQueueRows(
  data: BarberQueueResponse | undefined | null,
): BarberQueueRow[] {
  const waiting = Array.isArray(data?.waiting) ? data!.waiting! : [];
  const completed = Array.isArray(data?.completed) ? data!.completed! : [];
  return [
    ...waiting.map((item) => ({ ...item, isWaiting: true })),
    ...completed.map((item) => ({ ...item, isWaiting: false })),
  ];
}

interface BarberDashboardData {
  stats: {
    todayCommission: number;
    weeklyTotal: number;
    customersCount: number;
    servicesToday: number;
    pendingCommission: number;
    receivedAdvances: number;
    presenceStatus: string | null;
    isCheckedIn: boolean;
  };
  projectedSalary: ProjectedSalary | null;
  performanceData: PerformanceDatum[];
}

const EMPTY_STATS: BarberDashboardData["stats"] = {
  todayCommission: 0,
  weeklyTotal: 0,
  customersCount: 0,
  servicesToday: 0,
  pendingCommission: 0,
  receivedAdvances: 0,
  presenceStatus: null,
  isCheckedIn: false,
};

export const useBarberDashboard = () => {
  const { user } = useAuth();
  const socketContext = useSocket();
  const socket = socketContext?.socket ?? null;
  const queryClient = useQueryClient();

  const [activeTab, setActiveTab] = useState("queue");

  /**
   * The queue, in its own query with a SHARED key (BRD-07).
   *
   * The workstation's customer picker reads the same `/barber/queue` — one
   * live endpoint, two surfaces. Under one key with a live stale window, the
   * second reader is served from cache instead of firing a second request in
   * the same navigation; a socket event or an explicit refresh invalidates
   * the shared entry and both surfaces move together.
   */
  const queueQuery = useQuery<BarberQueueResponse>({
    queryKey: dashboardQueryKeys.barberQueue,
    staleTime: LIVE_STALE_MS,
    refetchInterval: 30_000,
    queryFn: async () => {
      const res = await barberService.getQueue();
      return adaptObject<BarberQueueResponse>(res, {}) ?? {};
    },
  });

  /**
   * The rest of the dashboard, in one query as before.
   *
   * Four calls, all independent. `earnings-summary` is what makes the weekly
   * figure real; the two that are decorative (payroll projection, performance
   * history) keep their own fallbacks so a failure in one does not blank the
   * numbers. `stats` remains fatal — the page has an error state for it,
   * which React Query surfaces through `query.error` while retaining any
   * previous data on background failures.
   */
  const query = useQuery<BarberDashboardData>({
    queryKey: dashboardQueryKeys.barberDashboard,
    staleTime: LIVE_STALE_MS,
    refetchInterval: 30_000,
    queryFn: async () => {
      const [statsRes, projectedRes, performanceRes, weeklySummary] =
        await Promise.all([
          barberService.getStats(),
          payrollService.expectedNet({}).catch(() => null),
          barberService.getPerformance().catch(() => ({ data: [] })),
          barberService
            .getEarningsSummary()
            .then((res) => adaptObject<EarningsSummaryResponse>(res, {}))
            .catch(() => null),
        ]);

      const statsData = adaptObject<BarberStatsResponse>(statsRes, {}) ?? {};
      const stats: BarberDashboardData["stats"] = {
        todayCommission: statsData.earned_commission ?? 0,
        /**
         * Weekly production. This used to fall back to today's commission
         * (`earned_commission`), so the "إنتاجية الأسبوع" card displayed
         * today's figure every day. It now comes from `/earnings-summary`;
         * if that call fails the card reads 0 rather than a wrong number.
         */
        weeklyTotal: weeklySummary?.week ?? 0,
        customersCount: statsData.total_customers ?? 0,
        servicesToday: statsData.services_today ?? 0,
        pendingCommission: weeklySummary?.pending ?? 0,
        receivedAdvances: statsData.received_advances ?? 0,
        presenceStatus: statsData.presence_status ?? null,
        isCheckedIn: statsData.is_checked_in ?? false,
      };

      return {
        stats,
        projectedSalary: adaptObject<ProjectedSalary>(projectedRes, {}),
        performanceData: ((performanceRes?.data ?? []) as PerformanceDatum[]),
      };
    },
  });

  /**
   * Full refresh. Zero-argument on purpose: it is passed straight to `onRetry`
   * and `onClick` in `BarberDashboard`, and a handler that takes an options bag
   * silently receives a `MouseEvent` there instead.
   */
  const fetchDashboardData = useCallback(async () => {
    await Promise.all([
      queryClient.refetchQueries({
        queryKey: dashboardQueryKeys.barberDashboard,
        exact: true,
      }),
      // The queue lives under its own (shared) key now — refresh it too or
      // the board would keep showing the pre-refresh rows.
      queryClient.refetchQueries({
        queryKey: dashboardQueryKeys.barberQueue,
        exact: true,
      }),
    ]);
  }, [queryClient]);

  /** Background refresh: React Query keeps the current data on screen while
   *  refetching, so unlike the old manual loader this never blanks the queue. */
  const refreshSilently = useCallback(() => {
    void queryClient.invalidateQueries({
      queryKey: dashboardQueryKeys.root,
    });
  }, [queryClient]);

  // A refresh that lands mid status-change would race it: the queue could be
  // re-rendered from a snapshot taken before the write, putting the row back
  // where the barber just moved it. One in-flight flag, checked by both sides.
  const statusChangeInFlight = useRef(false);

  /**
   * The live path. `POST /barber/update-status` broadcasts
   * `appointment_status_changed` with `barber_id`, so a customer started at
   * reception, or finished at the POS, lands in the barber's queue immediately
   * instead of up to 30 seconds later (the refetchInterval is the floor).
   * Events for other barbers are filtered out by `barber_id`.
   */
  useEffect(() => {
    if (!socket) return;
    const handleMessage = (event: MessageEvent) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg?.event !== "appointment_status_changed") return;
        if (
          msg.barber_id != null &&
          Number(msg.barber_id) !== Number(user?.barber_id ?? user?.employee_id)
        ) {
          return; // somebody else's customer
        }
        if (statusChangeInFlight.current) return;
        refreshSilently();
      } catch (err) {
        console.error("WS parse error:", err);
      }
    };
    socket.addEventListener("message", handleMessage);
    return () => socket.removeEventListener("message", handleMessage);
  }, [socket, refreshSilently, user?.barber_id, user?.employee_id]);

  const handleStatusChange = async (id: string | number, newStatus: string) => {
    statusChangeInFlight.current = true;
    try {
      await barberService.updateStatus(id, newStatus);
      await fetchDashboardData();
    } catch (error) {
      console.error("Status update error:", error);
      toast.error(statusChangeMessage(error));
    } finally {
      // `finally`, not the success path: a single failed status change would
      // otherwise leave the flag set and silently stop every future refresh.
      statusChangeInFlight.current = false;
    }
  };

  const stats = query.data?.stats ?? EMPTY_STATS;
  // The queue is read from its own query so the workstation's picker shares
  // the same cache entry (BRD-07).
  const queue = deriveQueueRows(queueQuery.data);
  const projectedSalary = query.data?.projectedSalary ?? null;
  const performanceData = query.data?.performanceData ?? [];

  const queueRows = Array.isArray(queue) ? queue : [];

  const waitingCount = queueRows.filter((q) => q.isWaiting).length;

  const completedCount = queueRows.filter((q) => !q.isWaiting).length;

  const totalRevenue = performanceData.reduce(
    (s, d) => s + (d.revenue || 0),
    0,
  );
  const totalServices = performanceData.reduce(
    (s, d) => s + (d.services || 0),
    0,
  );

  return {
    user,
    queue,
    stats,
    projectedSalary,
    performanceData,
    // Both queries feed the board: the queue is the part the barber works
    // from, so its failure is the page's failure.
    loading: query.isLoading || queueQuery.isLoading,
    loadError:
      query.error || queueQuery.error
        ? loadErrorMessage(
            query.error ?? queueQuery.error,
            "بيانات اللوحة",
          )
        : null,
    activeTab,
    setActiveTab,
    fetchDashboardData,
    handleStatusChange,
    queueRows,
    waitingCount,
    completedCount,
    totalRevenue,
    totalServices,
  };
};
