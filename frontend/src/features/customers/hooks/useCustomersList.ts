/**
 * Customers list state + fetching (server-side search / filter / pagination).
 *
 * The backend list endpoint supports `limit`/`offset`/`q`/`segment` and
 * reports the filtered total via the `X-Total-Count` response header, so
 * this hook scales to very large datasets: only one page of rows is ever
 * held in memory. System-wide KPIs come from `GET /customers/stats`.
 */
import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { loadErrorMessage } from "@/lib/core/asyncError";
import api from "@/services/api";
import { normalizeListResponse } from "@/services/apiAdapter";
import { exportService } from "@/services/exportService";
import { CUSTOMERS_PAGE_SIZE } from "@/features/customers/constants";
import type { Customer } from "@/features/customers/types";
import { customerId } from "@/features/customers/utils/customer";
import { useTranslation } from "react-i18next";

const SEGMENT_BY_FILTER: Record<string, string> = {
  "الكل": "all",
  VIP: "vip",
  "منتظم": "regular",
  "جديد": "new",
};

export interface CustomerStats {
  total: number;
  vip_count: number;
  regular_count: number;
  new_count: number;
  avg_spend: number;
  duplicate_group_count: number;
  duplicate_customer_count: number;
  duplicates_truncated: boolean;
}

export const EMPTY_CUSTOMER_STATS: CustomerStats = {
  total: 0,
  vip_count: 0,
  regular_count: 0,
  new_count: 0,
  avg_spend: 0,
  duplicate_group_count: 0,
  duplicate_customer_count: 0,
  duplicates_truncated: false,
};

function readTotal(res: unknown, fallback: number): number {
  const headers = (res as { headers?: Record<string, unknown> } | null)?.headers;
  const raw = headers?.["x-total-count"] ?? headers?.["X-Total-Count"];
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function readStats(res: unknown): CustomerStats {
  const data = (res as { data?: Record<string, unknown> } | null)?.data ?? {};
  const num = (v: unknown) => {
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  };
  return {
    total: num(data.total),
    vip_count: num(data.vip_count),
    regular_count: num(data.regular_count),
    new_count: num(data.new_count),
    avg_spend: num(data.avg_spend),
    duplicate_group_count: num(data.duplicate_group_count),
    duplicate_customer_count: num(data.duplicate_customer_count),
    duplicates_truncated: data.duplicates_truncated === true,
  };
}

const FILTER_BY_SEGMENT: Record<string, string> = {
  all: "الكل",
  vip: "VIP",
  regular: "منتظم",
  new: "جديد",
};

export function useCustomersList() {
  const { t } = useTranslation("customers");
  const [searchParams, setSearchParams] = useSearchParams();
  const [searchTerm, setSearchTerm] = useState(() => searchParams.get("q") ?? "");
  const [debouncedSearch, setDebouncedSearch] = useState(
    () => searchParams.get("q") ?? "",
  );
  const [activeFilter, setActiveFilterState] = useState(
    () => FILTER_BY_SEGMENT[searchParams.get("segment") ?? ""] ?? "الكل",
  );
  const [viewMode, setViewMode] = useState(() =>
    searchParams.get("view") === "table" ? "table" : "cards",
  ); // 'cards' or 'table'
  const [sortKey, setSortKey] = useState(() =>
    (searchParams.get("sort") ?? "").replace(/^-/, ""),
  );
  const [sortDir, setSortDir] = useState<"asc" | "desc">(() =>
    (searchParams.get("sort") ?? "").startsWith("-") ? "desc" : "asc",
  );

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [currentPage, setCurrentPage] = useState(() => {
    const page = Number(searchParams.get("page"));
    return Number.isInteger(page) && page > 0 ? page : 1;
  });
  /** Filtered total for the current query (drives pagination). */
  const [totalCount, setTotalCount] = useState(0);
  const [stats, setStats] = useState<CustomerStats>(EMPTY_CUSTOMER_STATS);
  const [statsError, setStatsError] = useState<string | null>(null);
  const [listError, setListError] = useState<string | null>(null);

  async function handleExport(type = "excel") {
    const filename = `customers_${new Date().toISOString().split("T")[0]}`;
    const params: Record<string, string | undefined> = {
      q: debouncedSearch.trim() || undefined,
      segment: SEGMENT_BY_FILTER[activeFilter] ?? "all",
    };
    if (type === "excel") {
      await exportService.downloadExcel("/exports/customers/excel", filename, params);
    } else {
      await exportService.downloadCsv("/exports/customers/csv", filename, params);
    }
  }

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchTerm);
      setCurrentPage(1);
    }, 450);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  // Persist search/filter/page in the URL (segment stored in its English
  // API form; the Arabic label remains an internal UI value).
  useEffect(() => {
    const next = new URLSearchParams();
    if (debouncedSearch.trim()) next.set("q", debouncedSearch.trim());
    const segment = SEGMENT_BY_FILTER[activeFilter] ?? "all";
    if (segment !== "all") next.set("segment", segment);
    if (currentPage > 1) next.set("page", String(currentPage));
    if (sortKey) {
      next.set("sort", `${sortDir === "desc" ? "-" : ""}${sortKey}`);
    }
    if (viewMode === "table") next.set("view", "table");
    if (next.toString() !== searchParams.toString()) {
      setSearchParams(next, { replace: true });
    }
  }, [
    debouncedSearch,
    activeFilter,
    currentPage,
    sortKey,
    sortDir,
    viewMode,
    searchParams,
    setSearchParams,
  ]);

  const changeFilter = useCallback((filter: string) => {
    setActiveFilterState(filter);
    setCurrentPage(1);
  }, []);

  const changeSort = useCallback(
    (key: string) => {
      if (sortKey === key) {
        setSortDir((dir) => (dir === "asc" ? "desc" : "asc"));
      } else {
        setSortKey(key);
        setSortDir("asc");
      }
      setCurrentPage(1);
    },
    [sortKey],
  );

  const removeCustomer = useCallback((id) => {
    setCustomers((prev) => prev.filter((c) => customerId(c) !== id));
  }, []);

  const fetchStats = useCallback(async () => {
    try {
      setStatsError(null);
      const res = await api.get("/customers/stats");
      setStats(readStats(res));
    } catch (error) {
      // The KPI row above the list was silently zero, which reads as "you have no
      // customers" rather than "the totals could not be loaded".
      console.error("Customers stats error:", error);
      setStatsError(loadErrorMessage(error, t("toasts.statsFailed")));
    }
  }, [t]);

  const fetchCustomers = useCallback(async () => {
    try {
      setLoading(true);
      setListError(null);
      const offset = (currentPage - 1) * CUSTOMERS_PAGE_SIZE;
      const response = await api.get("/customers", {
        params: {
          limit: CUSTOMERS_PAGE_SIZE,
          offset,
          q: debouncedSearch.trim() || undefined,
          segment: SEGMENT_BY_FILTER[activeFilter] ?? "all",
          sort: sortKey
            ? `${sortDir === "desc" ? "-" : ""}${sortKey}`
            : undefined,
        },
      });
      const { items } = normalizeListResponse(response);
      setCustomers(items);
      setTotalCount(readTotal(response, items.length));
    } catch (error) {
      console.error("Customers fetch error:", error);
      // Persistent error (mirrors statsError): swallowing the failure into
      // an empty list made a dead API look like "no customers".
      setListError(loadErrorMessage(error, t("toasts.loadFailed")));
      setCustomers([]);
    } finally {
      setLoading(false);
    }
  }, [currentPage, debouncedSearch, activeFilter, sortKey, sortDir]);

  // Global stats are query-independent: fetch once on mount, then refresh
  // explicitly after data mutations — never on pagination/drill-down.
  useEffect(() => {
    fetchStats();
  }, [fetchStats]);

  const refreshAll = useCallback(async () => {
    await Promise.all([fetchCustomers(), fetchStats()]);
  }, [fetchCustomers, fetchStats]);

  useEffect(() => {
    fetchCustomers();
  }, [fetchCustomers]);

  const totalPages = Math.max(1, Math.ceil(totalCount / CUSTOMERS_PAGE_SIZE));

  return {
    searchTerm,
    setSearchTerm,
    activeFilter,
    setActiveFilter: changeFilter,
    viewMode,
    setViewMode,
    sortKey,
    sortDir,
    changeSort,
    customers,
    loading,
    currentPage,
    setCurrentPage,
    // Filtered server total (not the global stats total): pagination must use
    // it or the footer contradicts the visible rows.
    totalCount,
    totalPages,
    stats,
    statsError,
    listError,
    fetchCustomers,
    fetchStats,
    refreshAll,
    removeCustomer,
    handleExport,
  };
}
