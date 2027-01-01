import { useState, useEffect, useRef, useCallback } from "react";
import type { ExpenseSavedViewPayload } from "@/types/expenses";
import { type ExpenseQuickRange, type ExpenseSort } from "@/features/expenses";
import {
  parseDayKey,
  salonDayKey,
  shiftDayKey,
  toDayKey,
} from "@/lib/format/salonTime";

/** The salon calendar day the browser is looking at (Africa/Cairo). */
function salonToday(): string {
  return salonDayKey(new Date());
}

/** The first day of the salon month the given day belongs to. */
function monthStartOf(dayKey: string): string {
  return `${dayKey.slice(0, 7)}-01`;
}

/**
 * The filter/pagination slice of the expenses ledger: first-render URL reads,
 * the 400 ms search debounce, the two request-parameter builders, the quick
 * range presets, saved-view apply, clear-all and the active-filter flag.
 *
 * Extracted from useExpensesData so the parent hook keeps one responsibility
 * less (EXP-005 Stage C). `debouncedSearch` seeds from `?q=` and the mount
 * debounce pass is skipped so a deep-linked `?page=N` survives (Payroll
 * precedent, tests g2/g3). `setAnalyticsMonthRef` breaks the reportingParams
 * <-> analyticsMonth hook cycle: the analytics hook is called after this one
 * and populates the ref.
 */
export function useExpenseFilters({
  searchParams,
  clearSelection,
  setAnalyticsMonthRef,
}: {
  searchParams: URLSearchParams;
  clearSelection: React.Dispatch<React.SetStateAction<string[]>>;
  setAnalyticsMonthRef: { current: (month: string) => void };
}) {
  const initialParams = useRef(searchParams);
  const initialDateFrom = initialParams.current.get("date_from") || monthStartOf(salonToday());
  const initialDateTo = initialParams.current.get("date_to") || salonToday();
  const initialRange = initialParams.current.get("range");
  const initialQuickRange: ExpenseQuickRange = ["all", "thisMonth", "lastMonth", "thisYear", "custom"].includes(initialRange || "")
    ? initialRange as ExpenseQuickRange
    : initialParams.current.has("date_from") || initialParams.current.has("date_to") ? "custom" : "thisMonth";
  const initialSort = initialParams.current.get("sort");
  const initialPage = Number(initialParams.current.get("page"));
  const initialCreator = Number(initialParams.current.get("created_by"));
  const initialQuery = initialParams.current.get("q") || "";
  const [currentPage, setCurrentPage] = useState(Number.isInteger(initialPage) && initialPage > 0 ? initialPage : 1);
  const [searchTerm, setSearchTerm] = useState(initialQuery);
  // Seed the effective search from the URL so a deep-linked ?q= is applied on
  // the very first fetch (Payroll precedent) with no transient unfiltered read.
  const [debouncedSearch, setDebouncedSearch] = useState(initialQuery);
  const [categoryFilter, setCategoryFilter] = useState(initialParams.current.get("category") || "all");
  // The page opens on the CURRENT SALON MONTH — everything older lives in
  // /expenses/archive (the ledger tab stays focused on the live month).
  const [dateFrom, setDateFrom] = useState(initialDateFrom);
  const [dateTo, setDateTo] = useState(initialDateTo);
  const [paymentFilter, setPaymentFilter] = useState(initialParams.current.get("payment_method") || "all");
  const [statusFilter, setStatusFilter] = useState(initialParams.current.get("status") || "all");
  const [createdByFilter, setCreatedByFilter] = useState(Number.isInteger(initialCreator) && initialCreator > 0 ? String(initialCreator) : "all");
  const [sort, setSort] = useState<ExpenseSort>(["-expense_date", "-amount", "title"].includes(initialSort || "") ? initialSort as ExpenseSort : "-expense_date");
  const [quickRange, setQuickRange] = useState<ExpenseQuickRange>(initialQuickRange);

  // Skip the mount pass: `debouncedSearch` already carries the deep-linked ?q=
  // and the timer would otherwise reset a deep-linked ?page=N to page 1 after
  // 400 ms. The one-shot arming ref (rather than comparing to initialQuery)
  // keeps debouncing even when the user later returns to the initial query,
  // and is inert across StrictMode's double mount effect.
  const initialSearchTermRef = useRef(searchTerm);
  const debounceArmedRef = useRef(false);
  useEffect(() => {
    if (!debounceArmedRef.current && searchTerm === initialSearchTermRef.current) return;
    debounceArmedRef.current = true;
    const timer = setTimeout(() => { setDebouncedSearch(searchTerm); setCurrentPage(1); }, 400);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  const reportingParams = useCallback(() => {
    const params: Record<string, unknown> = {};
    if (categoryFilter !== "all") params.category = categoryFilter;
    if (paymentFilter !== "all") params.payment_method = paymentFilter;
    if (createdByFilter !== "all") params.created_by = Number(createdByFilter);
    if (debouncedSearch) params.q = debouncedSearch;
    return params;
  }, [categoryFilter, paymentFilter, createdByFilter, debouncedSearch]);

  const buildFilterParams = useCallback((base: Record<string, unknown> = {}) => {
    const params: Record<string, unknown> = { ...base };
    if (categoryFilter !== "all") params.category = categoryFilter;
    if (paymentFilter !== "all") params.payment_method = paymentFilter;
    if (statusFilter !== "all") params.status = statusFilter;
    if (createdByFilter !== "all") params.created_by = Number(createdByFilter);
    if (dateFrom) params.date_from = dateFrom;
    if (dateTo) params.date_to = dateTo;
    if (debouncedSearch) params.q = debouncedSearch;
    if (sort) params.sort = sort;
    return params;
  }, [categoryFilter, paymentFilter, statusFilter, createdByFilter, dateFrom, dateTo, debouncedSearch, sort]);

  const dateRangeInvalid = !!dateFrom && !!dateTo && dateFrom > dateTo;

  const onQuickRange = useCallback((range: ExpenseQuickRange) => {
    setQuickRange(range);
    setCurrentPage(1);
    // "custom" is the state a hand-typed range puts the chips in: the dates
    // stay exactly as typed, no chip stays lit.
    if (range === "custom") return;
    const today = salonToday();
    if (range === "all") { setDateFrom(""); setDateTo(""); return; }
    const thisMonthStart = monthStartOf(today);
    if (range === "thisMonth") { setDateFrom(thisMonthStart); setDateTo(today); return; }
    if (range === "lastMonth") {
      const previous = parseDayKey(thisMonthStart);
      previous.setMonth(previous.getMonth() - 1);
      setDateFrom(toDayKey(previous));
      setDateTo(shiftDayKey(thisMonthStart, -1));
      return;
    }
    // thisYear
    setDateFrom(`${today.slice(0, 4)}-01-01`);
    setDateTo(today);
  }, []);

  const clearAllFilters = useCallback(() => {
    setCategoryFilter("all");
    setPaymentFilter("all");
    setStatusFilter("all");
    setCreatedByFilter("all");
    setSearchTerm("");
    setDebouncedSearch("");
    clearSelection([]);
    setDateFrom(monthStartOf(salonToday()));
    setDateTo(salonToday());
    setQuickRange("thisMonth");
    setCurrentPage(1);
  }, [clearSelection]);

  const applySavedView = useCallback((payload: ExpenseSavedViewPayload) => {
    const query = payload.q || "";
    setSearchTerm(query);
    setDebouncedSearch(query);
    setCategoryFilter(payload.category || "all");
    setPaymentFilter(payload.payment_method || "all");
    setStatusFilter(payload.status || "all");
    setCreatedByFilter(payload.created_by || "all");
    if (payload.analytics_month) setAnalyticsMonthRef.current(payload.analytics_month);
    setSort(
      ["-expense_date", "-amount", "title"].includes(payload.sort || "")
        ? (payload.sort as ExpenseSort)
        : "-expense_date",
    );
    const range = ["all", "thisMonth", "lastMonth", "thisYear", "custom"].includes(payload.range || "")
      ? (payload.range as ExpenseQuickRange)
      : "custom";
    if (range !== "custom") {
      // Presets are relative to today at apply time, never frozen dates.
      onQuickRange(range);
    } else {
      setDateFrom(payload.date_from || "");
      setDateTo(payload.date_to || "");
      setQuickRange("custom");
    }
    clearSelection([]);
    setCurrentPage(1);
  }, [onQuickRange, clearSelection, setAnalyticsMonthRef]);

  // Default view = current salon month; treat exactly the default window as
  // "no filters set", everything else as an active filter.
  const todayKey = salonToday();
  const datesAreDefault = dateFrom === monthStartOf(todayKey) && dateTo === todayKey;
  const hasActiveFilters = categoryFilter !== "all" || paymentFilter !== "all" || statusFilter !== "all" || createdByFilter !== "all" || !!debouncedSearch || !datesAreDefault;

  return {
    currentPage, setCurrentPage,
    searchTerm, setSearchTerm, debouncedSearch,
    categoryFilter, setCategoryFilter,
    dateFrom, setDateFrom, dateTo, setDateTo,
    paymentFilter, setPaymentFilter, statusFilter, setStatusFilter,
    createdByFilter, setCreatedByFilter, sort, setSort, quickRange,
    reportingParams, buildFilterParams, dateRangeInvalid,
    onQuickRange, clearAllFilters, applySavedView, hasActiveFilters,
  };
}