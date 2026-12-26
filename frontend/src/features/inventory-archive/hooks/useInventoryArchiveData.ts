import { useCallback, useEffect, useState } from "react";
import { toast } from "react-hot-toast";
import i18n from "@/i18n";
import api from "@/services/api";
import type { InventoryLog } from "@/features/inventory-archive/types";
import type { ActivitySeriesRow } from "@/features/inventory-archive/components/ActivityChart";

export interface ArchiveLogSummary {
  total: number;
  adds: number;
  removes: number;
  adjusts: number;
  net: number;
}

export interface InventoryActivity {
  days: number;
  totals: {
    adds: number;
    removes: number;
    adjusts: number;
    movements: number;
    net: number;
  };
  series: ActivitySeriesRow[];
}

export const EMPTY_SUMMARY: ArchiveLogSummary = {
  total: 0,
  adds: 0,
  removes: 0,
  adjusts: 0,
  net: 0,
};

const PAGE_SIZE = 25;

export function useInventoryArchiveData({
  searchTerm,
  filterType,
  fromDate,
  toDate,
  page,
}: {
  searchTerm: string;
  filterType: string;
  fromDate: string;
  toDate: string;
  page: number;
}) {
  const [logs, setLogs] = useState<InventoryLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [summary, setSummary] = useState<ArchiveLogSummary>(EMPTY_SUMMARY);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [activity, setActivity] = useState<InventoryActivity | null>(null);
  const [activityLoading, setActivityLoading] = useState(true);

  const fetchLogs = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get("/products/logs/all", {
        params: {
          page,
          page_size: PAGE_SIZE,
          type: filterType !== "all" ? filterType : undefined,
          q: searchTerm || undefined,
          from_date: fromDate || undefined,
          to_date: toDate || undefined,
        },
      });
      const data = res.data || {};
      const items = Array.isArray(data.items) ? data.items : [];
      const count =
        Number(data.total ?? res.headers?.["x-total-count"] ?? items.length) || items.length;
      setLogs(items);
      setError(false);
      setSummary({
        total: Number(data.summary?.total ?? 0),
        adds: Number(data.summary?.adds ?? 0),
        removes: Number(data.summary?.removes ?? 0),
        // Explicit from the server; the derived fallback only guards older
        // backends during a rolling deploy.
        adjusts: Number(
          data.summary?.adjusts ??
            Math.max(
              0,
              Number(data.summary?.total ?? 0) -
                Number(data.summary?.adds ?? 0) -
                Number(data.summary?.removes ?? 0),
            ),
        ),
        net: Number(data.summary?.net ?? 0),
      });
      setTotal(count);
      setTotalPages(Math.max(1, Math.ceil(count / PAGE_SIZE)));
    } catch (err) {
      const status = (err as { response?: { status?: number } })?.response?.status;
      toast.error(
        i18n.t(
          status === 403
            ? "owner:inventoryArchive.noAccessMessage"
            : "owner:inventoryArchive.loadError",
          { defaultValue: "تعذر تحميل سجل الحركات" },
        ),
      );
      setError(true);
      setLogs([]);
      setSummary(EMPTY_SUMMARY);
      setTotal(0);
      setTotalPages(1);
    } finally {
      setLoading(false);
    }
  }, [page, filterType, searchTerm, fromDate, toDate]);

  /**
   * Every log the current filters match — fetched on demand for Print, so
   * the paper document covers the same set the CSV export sends instead of
   * only the visible page.
   */
  const fetchAllLogs = useCallback(async (): Promise<InventoryLog[]> => {
    const params = {
      type: filterType !== "all" ? filterType : undefined,
      q: searchTerm || undefined,
      from_date: fromDate || undefined,
      to_date: toDate || undefined,
    };
    const collected: InventoryLog[] = [];
    let nextPage = 1;
    for (;;) {
      const res = await api.get("/products/logs/all", {
        params: { ...params, page: nextPage, page_size: 200 },
      });
      const data = res.data || {};
      const items = Array.isArray(data.items) ? data.items : [];
      if (!items.length) break;
      collected.push(...items);
      const serverTotal =
        Number(data.total ?? res.headers?.["x-total-count"] ?? items.length) || items.length;
      // Aligned with the server export guard; callers compare against the
      // server total and warn explicitly when this safety stop truncates.
      if (collected.length >= serverTotal || collected.length >= 50000) break;
      nextPage += 1;
    }
    return collected;
  }, [filterType, searchTerm, fromDate, toDate]);

  const fetchActivity = useCallback(async () => {
    try {
      setActivityLoading(true);
      // The chart follows the page's date filters instead of always
      // describing the last 30 days next to a filtered table.
      const params =
        fromDate && toDate ? { from_date: fromDate, to_date: toDate } : { days: 30 };
      const res = await api.get("/products/logs/activity", { params });
      setActivity(res.data as InventoryActivity);
    } catch {
      setActivity(null);
    } finally {
      setActivityLoading(false);
    }
  }, [fromDate, toDate]);

  useEffect(() => {
    void fetchLogs();
  }, [fetchLogs]);

  useEffect(() => {
    void fetchActivity();
  }, [fetchActivity]);

  const refresh = useCallback(async () => {
    await Promise.all([fetchLogs(), fetchActivity()]);
  }, [fetchLogs, fetchActivity]);

  return {
    logs,
    summary,
    total,
    totalPages,
    pageSize: PAGE_SIZE,
    loading,
    error,
    activity,
    activityLoading,
    refresh,
    fetchAllLogs,
  };
}

export default useInventoryArchiveData;
