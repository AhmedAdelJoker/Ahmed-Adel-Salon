/**
 * Customers list state + fetching (server-side search / filter / pagination).
 *
 * The backend list endpoint supports `limit`/`offset`/`q`/`segment` and
 * reports the filtered total via the `X-Total-Count` response header, so
 * this hook scales to very large datasets: only one page of rows is ever
 * held in memory. System-wide KPIs come from `GET /customers/stats`.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { loadErrorMessage } from "@/lib/core/asyncError";
import api from "@/services/api";
import { normalizeListResponse } from "@/services/apiAdapter";
import { exportService } from "@/services/exportService";
import {
  CUSTOMERS_PAGE_SIZE,
  normalizeCustomerSegment,
  type CustomerSegment,
} from "@/features/customers/constants";
import type { Customer } from "@/features/customers/types";
import { customerId } from "@/features/customers/utils/customer";
import { useTranslation } from "react-i18next";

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

export function useCustomersList() {
  const { t } = useTranslation("customers");
  const [searchParams, setSearchParams] = useSearchParams();
  const [searchTerm, setSearchTerm] = useState(() => searchParams.get("q") ?? "");
  const [debouncedSearch, setDebouncedSearch] = useState(
    () => searchParams.get("q") ?? "",
  );
  // The filter is the stable enum (all|vip|regular|new), never a translated
  // label: the same value drives the API, the URL and saved views.
  const [activeFilter, setActiveFilterState] = useState<CustomerSegment>(
    () => normalizeCustomerSegment(searchParams.get("segment")),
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
  // Every list request gets a sequence number and an AbortController: a slow
  // response for an old query must never overwrite the rows of a newer one
  // (CUST-09), and the in-flight request is cancelled on the next fetch or
  // on unmount.
  const listRequestSeq = useRef(0);
  const listAbortRef = useRef<AbortController | null>(null);
  // Last URL this hook itself wrote. The URL is also the source of truth for
  // back/forward and deep links, so a URL change that did not come from us is
  // applied to state instead of being overwritten on the next render (CUST-08).
  const lastWrittenUrl = useRef<string | null>(null);

  async function handleExport(type = "excel") {
    const filename = `customers_${new Date().toISOString().split("T")[0]}`;
    const params: Record<string, string | undefined> = {
      q: debouncedSearch.trim() || undefined,
      segment: activeFilter,
    };
    if (type === "excel") {
      await exportService.downloadExcel("/exports/customers/excel", filename, params);
    } else {
      await exportService.downloadCsv("/exports/customers/csv", filename, params);
    }
  }

  useEffect(() => {
    // State already matches the URL (deep link applied, or back/forward just
    // synced it): no timer, so a restored ?page=3 is not reset to 1.
    if (searchTerm === debouncedSearch) return;
    const timer = setTimeout(() => {
      setDebouncedSearch(searchTerm);
      setCurrentPage(1);
    }, 450);
    return () => clearTimeout(timer);
  }, [searchTerm, debouncedSearch]);

  // The URL is the source of truth in both directions (CUST-08):
  // - a URL change this hook did not write (back/forward, pasted deep link,
  //   saved view through history) is applied to state, never overwritten;
  // - a state change is serialized into the URL, preserving keys this hook
  //   does not own.
  // One effect, not two: two effects in the same commit would see the old
  // state in the write pass and bounce the URL back.
  useEffect(() => {
    const currentUrl = searchParams.toString();
    if (currentUrl !== lastWrittenUrl.current) {
      const q = searchParams.get("q") ?? "";
      const page = Number(searchParams.get("page"));
      const sort = searchParams.get("sort") ?? "";
      setSearchTerm(q);
      setDebouncedSearch(q);
      setActiveFilterState(normalizeCustomerSegment(searchParams.get("segment")));
      setCurrentPage(Number.isInteger(page) && page > 0 ? page : 1);
      setSortKey(sort.replace(/^-/, ""));
      setSortDir(sort.startsWith("-") ? "desc" : "asc");
      setViewMode(searchParams.get("view") === "table" ? "table" : "cards");
      lastWrittenUrl.current = currentUrl;
      return;
    }

    const next = new URLSearchParams(searchParams);
    const setOrDelete = (key: string, value: string | null) => {
      if (value) next.set(key, value);
      else next.delete(key);
    };
    setOrDelete("q", debouncedSearch.trim() || null);
    setOrDelete("segment", activeFilter !== "all" ? activeFilter : null);
    setOrDelete("page", currentPage > 1 ? String(currentPage) : null);
    setOrDelete(
      "sort",
      sortKey ? `${sortDir === "desc" ? "-" : ""}${sortKey}` : null,
    );
    setOrDelete("view", viewMode === "table" ? "table" : null);
    const nextUrl = next.toString();
    lastWrittenUrl.current = nextUrl;
    if (nextUrl !== currentUrl) {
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

  const changeFilter = useCallback((filter: CustomerSegment) => {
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
    const seq = ++listRequestSeq.current;
    listAbortRef.current?.abort();
    const controller = new AbortController();
    listAbortRef.current = controller;
    try {
      setLoading(true);
      setListError(null);
      const offset = (currentPage - 1) * CUSTOMERS_PAGE_SIZE;
      const response = await api.get("/customers", {
        params: {
          limit: CUSTOMERS_PAGE_SIZE,
          offset,
          q: debouncedSearch.trim() || undefined,
          segment: activeFilter,
          sort: sortKey
            ? `${sortDir === "desc" ? "-" : ""}${sortKey}`
            : undefined,
        },
        signal: controller.signal,
      });
      if (seq !== listRequestSeq.current) return;
      const { items } = normalizeListResponse(response);
      setCustomers(items);
      setTotalCount(readTotal(response, items.length));
    } catch (error) {
      // Superseded or cancelled request: its outcome is irrelevant.
      if (controller.signal.aborted || seq !== listRequestSeq.current) return;
      console.error("Customers fetch error:", error);
      // Persistent error (mirrors statsError): swallowing the failure into
      // an empty list made a dead API look like "no customers".
      setListError(loadErrorMessage(error, t("toasts.loadFailed")));
      setCustomers([]);
    } finally {
      if (seq === listRequestSeq.current && !controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, [currentPage, debouncedSearch, activeFilter, sortKey, sortDir, t]);

  // Cancel any in-flight list request when the hook unmounts.
  useEffect(() => () => listAbortRef.current?.abort(), []);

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
