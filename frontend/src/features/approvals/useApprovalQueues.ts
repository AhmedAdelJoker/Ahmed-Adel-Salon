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
  page: 1,
  loaded: false,
  loading: false,
  error: false,
});

/**
 * Owns the four approval queues: per-queue paging state, one-row count
 * probes for the tab badges, and the last successful refresh time.
 * Requests are abortable per queue, so switching tabs quickly can never
 * paint an older response over a newer one.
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
          total: Number.isFinite(total) ? total : data.length,
          page,
          loaded: true,
          loading: false,
        });
        setLastUpdatedAt(Date.now());
      } catch {
        if (controller.signal.aborted) return;
        patchTab(tab, { items: [], total: 0, loaded: true, loading: false, error: true });
        toast.error(t("approvals.loadFailed"));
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
    try {
      const res = await api.get("/approvals/summary");
      const counts = (res?.data ?? {}) as Record<string, unknown>;
      for (const queue of QUEUE_IDS) {
        const value = Number(counts[queue]);
        patchTab(queue, { total: Number.isFinite(value) ? value : 0 });
      }
    } catch {
      // A failed summary leaves the last known counts; each queue reports
      // its own error when opened.
    }
    setLastUpdatedAt(Date.now());
  }, [patchTab]);

  return { tabs, fetchTab, probeCounts, patchTab, lastUpdatedAt };
}

type ApprovalRowList =
  | AdjustmentRow[]
  | ExpenseRow[]
  | PayrollRow[]
  | ExpenseEditRow[]
  | DiscountRow[];
