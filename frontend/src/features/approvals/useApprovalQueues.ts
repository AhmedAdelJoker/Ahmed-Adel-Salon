import { useCallback, useRef, useState } from "react";
import type { TFunction } from "i18next";
import { toast } from "react-hot-toast";

import api from "@/services/api";

import type {
  AdjustmentRow,
  ApprovalRow,
  DiscountRow,
  ExpenseEditRow,
  ExpenseRow,
  PayrollRow,
  QueueId,
  TabState,
  TabStates,
} from "./types";

export const SIZE = 20;

export type QueueSort = "oldest" | "newest" | "amount";

export interface QueueQuery {
  q?: string;
  sort?: QueueSort;
  overdue?: boolean;
}

export const QUEUE_IDS: QueueId[] = [
  "adjustments",
  "expenses",
  "payroll",
  "expenseEdits",
  "discounts",
];

const emptyTab = <Row extends { id: number }>(): TabState<Row> => ({
  items: [],
  total: 0,
  resultTotal: 0,
  overdue: 0,
  oldestAt: null,
  page: 1,
  loaded: false,
  loading: false,
  error: false,
});

/**
 * Owns the five approval queues: per-queue paging state, one-row count
 * probes for the tab badges, and the last successful refresh time.
 * Requests are abortable per queue, so switching tabs quickly can never
 * paint an older response over a newer one; the summary probe is
 * sequenced the same way.
 */
export function useApprovalQueues(t: TFunction) {
  const [tabs, setTabs] = useState<TabStates>({
    adjustments: emptyTab<AdjustmentRow>(),
    expenses: emptyTab<ExpenseRow>(),
    payroll: emptyTab<PayrollRow>(),
    expenseEdits: emptyTab<ExpenseEditRow>(),
    discounts: emptyTab<DiscountRow>(),
  });
  const [lastUpdatedAt, setLastUpdatedAt] = useState<number | null>(null);
  const inflight = useRef<Partial<Record<QueueId, AbortController>>>({});
  const summaryInflight = useRef<AbortController | null>(null);
  // A queue that has answered at least once keeps its snapshot on screen;
  // a later network failure shows the error banner instead of wiping rows
  // and re-toasting on every poll (APPR-13).
  const settledOnce = useRef<Partial<Record<QueueId, boolean>>>({});

  const patchTab = useCallback((tab: QueueId, patch: Partial<TabState>) => {
    setTabs((prev) => ({ ...prev, [tab]: { ...prev[tab], ...patch } }) as TabStates);
  }, []);

  const fetchTab = useCallback(
    async (tab: QueueId, page: number, filters: QueueQuery = {}) => {
      inflight.current[tab]?.abort();
      const controller = new AbortController();
      inflight.current[tab] = controller;

      patchTab(tab, { loading: true, error: false });
      try {
        // One contract for all five queues; the backend owns each domain's
        // pending filter and payload shape.
        const res = await api.get("/approvals", {
          params: {
            kind: tab,
            page,
            size: SIZE,
            ...(filters.q?.trim() ? { q: filters.q.trim() } : {}),
            ...(filters.sort ? { sort: filters.sort } : {}),
            ...(filters.overdue ? { overdue: true } : {}),
          },
          signal: controller.signal,
        });
        const body = (res?.data ?? {}) as {
          items?: Array<{ payload?: ApprovalRow }>;
          total?: number;
        };
        const data = (body.items ?? [])
          .map((item) => item.payload)
          .filter((payload): payload is ApprovalRow => Boolean(payload)) as ApprovalRowList;
        const total = Number(body.total);

        if (controller.signal.aborted) return;
        patchTab(tab, {
          items: data,
          // `total` is the queue's unfiltered count (summary owns it); the
          // list's own filtered total drives pagination.
          resultTotal: Number.isFinite(total) ? total : data.length,
          page,
          loaded: true,
          loading: false,
        });
        settledOnce.current[tab] = true;
        setLastUpdatedAt(Date.now());
      } catch {
        if (controller.signal.aborted) return;
        // Keep the last good page and badge on screen: an empty table said
        // "nothing pending" while the queue was merely unreachable.
        patchTab(tab, { loaded: true, loading: false, error: true });
        if (!settledOnce.current[tab]) toast.error(t("approvals.loadFailed"));
      } finally {
        if (inflight.current[tab] === controller) delete inflight.current[tab];
      }
    },
    [patchTab, t],
  );

  /**
   * Badge counts come from one aggregation endpoint instead of one throwaway
   * request per queue (each previously downloaded a row just to read
   * X-Total-Count). "Pending" is defined once, server-side.
   */
  const probeCounts = useCallback(async () => {
    // Latest summary wins: overlapping probes (mount, poll, refresh) used to
    // land in any order and could paint an older count over a newer one.
    summaryInflight.current?.abort();
    const controller = new AbortController();
    summaryInflight.current = controller;
    try {
      const res = await api.get("/approvals/summary", { signal: controller.signal });
      if (controller.signal.aborted) return;
      const counts = (res?.data ?? {}) as Record<string, unknown>;
      const overdue = (counts.overdue ?? {}) as Record<string, unknown>;
      const oldest = (counts.oldest ?? {}) as Record<string, unknown>;
      for (const queue of QUEUE_IDS) {
        const value = Number(counts[queue]);
        const late = Number(overdue[queue]);
        patchTab(queue, {
          total: Number.isFinite(value) ? value : 0,
          overdue: Number.isFinite(late) ? late : 0,
          oldestAt: typeof oldest[queue] === "string" ? (oldest[queue] as string) : null,
        });
      }
      // Only a successful probe is a refresh; a failed one must not make the
      // "last updated" label lie.
      setLastUpdatedAt(Date.now());
    } catch {
      // A failed summary leaves the last known counts; each queue reports
      // its own error when opened.
    } finally {
      if (summaryInflight.current === controller) summaryInflight.current = null;
    }
  }, [patchTab]);

  return { tabs, fetchTab, probeCounts, patchTab, lastUpdatedAt };
}

type ApprovalRowList =
  | AdjustmentRow[]
  | ExpenseRow[]
  | PayrollRow[]
  | ExpenseEditRow[]
  | DiscountRow[];
