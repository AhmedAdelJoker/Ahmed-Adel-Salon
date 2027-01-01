import { useQuery } from "@tanstack/react-query";

import api from "@/services/api";
import { adaptObject } from "@/services/apiAdapter";
import { loadErrorMessage } from "@/lib/core/asyncError";
import { OWNER_STALE_MS } from "@/lib/dashboardQueryKeys";
import type {
  OwnerAlert,
  OwnerAlertsPayload,
} from "@/features/owner-alerts/types";

export interface UseNeedsAttentionReturn {
  alerts: OwnerAlert[];
  counts: { total: number; high: number; medium: number; low: number };
  loading: boolean;
  error: string | null;
  /** The caller is not allowed to read `/owner/alerts`: hide the card. */
  forbidden: boolean;
  reload: () => void;
}

/** HTTP status of an axios-shaped error, without depending on the class. */
function httpStatus(error: unknown): number | undefined {
  return (error as { response?: { status?: number } } | null)?.response?.status;
}

/**
 * "What needs you" on `/owner`.
 *
 * Reads the same `/owner/alerts` aggregate the alerts page uses, rather than a
 * second endpoint that would have to agree with it. Two sources for one
 * question is how a count on the dashboard starts disagreeing with the page you
 * click through to from it.
 *
 * `limit` is small because this is a summary. The backend counts before it
 * slices, so the totals shown here are the real totals and not "how many fit in
 * the card".
 *
 * Alerts are not period-scoped. A pending approval has no date range, and
 * filtering "what needs you" by the revenue chart's selected period would hide
 * a request that is still sitting there.
 *
 * This is a React Query read (like the rest of the cockpit) so one polling
 * mechanism -- the app-wide 60s sweep -- refreshes it; the previous version ran
 * its own `setInterval` beside the sweep and the queries' own intervals.
 */
export function useNeedsAttention(limit = 4): UseNeedsAttentionReturn {
  const query = useQuery({
    // Under the `dashboard` root so the socket layer's existing invalidation
    // (invoice/approval events) refreshes the card like the other cockpit data.
    queryKey: ["dashboard", "needs-attention", limit],
    staleTime: OWNER_STALE_MS,
    queryFn: async () => {
      const res = await api.get("/owner/alerts", { params: { limit } });
      const data = adaptObject(res.data) as OwnerAlertsPayload;
      return {
        alerts: Array.isArray(data.alerts) ? data.alerts : [],
        counts: data.counts ?? { total: 0, high: 0, medium: 0, low: 0 },
      };
    },
  });

  const forbidden = httpStatus(query.error) === 403;

  return {
    alerts: query.data?.alerts ?? [],
    counts: query.data?.counts ?? { total: 0, high: 0, medium: 0, low: 0 },
    loading: query.isLoading,
    // "The request failed" and "nothing is pending" look identical on a
    // dashboard, and only one of them is good news. Keep the distinction, but
    // only when nothing has ever loaded: a failed background refresh keeps the
    // last known list on screen. A 403 is not an error to show -- the card is
    // simply not this user's to see (the page permission was revoked).
    error:
      !query.data && query.error && !forbidden
        ? loadErrorMessage(query.error, "تعذّر تحميل ما يحتاج انتباهك")
        : null,
    forbidden,
    reload: () => {
      void query.refetch();
    },
  };
}
