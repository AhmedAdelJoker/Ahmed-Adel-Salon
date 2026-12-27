import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { toast } from "react-hot-toast";
import api from "@/services/api";
import type {
  ExpenseBulkDecisionResult,
  ExpenseCreatorOption,
  ExpenseRecord,
  ExpenseSavedViewPayload,
  ExpenseSummary,
} from "@/types/expenses";
import {
  categoryColor,
  categoryLabel,
  paymentMethodLabel,
  type ExpenseQuickRange,
  type ExpenseSort,
} from "@/features/expenses";
import { useExpenseAnalytics } from "./useExpenseAnalytics";
import { useExpenseApprovals } from "./useExpenseApprovals";
import { useExpenseExport } from "./useExpenseExport";
import { useExpenseForm } from "./useExpenseForm";
import { getApiErrorMessage } from "@/lib/core/utils";
import {
  parseDayKey,
  salonDayKey,
  shiftDayKey,
  toDayKey,
} from "@/lib/format/salonTime";

const PAGE_SIZE = 20;

export type { ExpenseEditRequest, LockedExpenseMonth } from "@/types/expenses";

/** The salon calendar day the browser is looking at (Africa/Cairo). */
function salonToday(): string {
  return salonDayKey(new Date());
}

/** The first day of the salon month the given day belongs to. */
function monthStartOf(dayKey: string): string {
  return `${dayKey.slice(0, 7)}-01`;
}

export function useExpensesData(isOwner: boolean) {
  const { t } = useTranslation("owner");
  const [searchParams, setSearchParams] = useSearchParams();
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
  const fetchRequestIdRef = useRef(0);
  // Distinguishes the first load (skeleton) from background refreshes.
  const hasLoadedOnceRef = useRef(false);
  const [expenses, setExpenses] = useState<ExpenseRecord[]>([]);
  const [summary, setSummary] = useState<ExpenseSummary | null>(null);
  const [creators, setCreators] = useState<ExpenseCreatorOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [currentPage, setCurrentPage] = useState(Number.isInteger(initialPage) && initialPage > 0 ? initialPage : 1);
  const [totalCount, setTotalCount] = useState(0);
  // The page size the API actually served (X-Page-Size) — the pager follows it.
  const [pageSize, setPageSize] = useState(PAGE_SIZE);
  const [loadError, setLoadError] = useState(false);
  const [viewItem, setViewItem] = useState<ExpenseRecord | null>(null);
  const [isViewOpen, setIsViewOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState(initialParams.current.get("q") || "");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState(initialParams.current.get("category") || "all");
  // Every category the database holds, learned from the summary slices.
  // The summary is filtered, so it only reports the categories of the rows it
  // matched — the catalog accumulates them across requests instead of
  // collapsing to the one category that is currently selected.
  const [categoryCatalog, setCategoryCatalog] = useState<Record<string, string>>({});
  // The page opens on the CURRENT SALON MONTH — everything older lives in
  // /expenses/archive (the ledger tab stays focused on the live month).
  const [dateFrom, setDateFrom] = useState(initialDateFrom);
  const [dateTo, setDateTo] = useState(initialDateTo);
  const [paymentFilter, setPaymentFilter] = useState(initialParams.current.get("payment_method") || "all");
  const [statusFilter, setStatusFilter] = useState(initialParams.current.get("status") || "all");
  const [createdByFilter, setCreatedByFilter] = useState(Number.isInteger(initialCreator) && initialCreator > 0 ? String(initialCreator) : "all");
  const [sort, setSort] = useState<ExpenseSort>(["-expense_date", "-amount", "title"].includes(initialSort || "") ? initialSort as ExpenseSort : "-expense_date");
  const [quickRange, setQuickRange] = useState<ExpenseQuickRange>(initialQuickRange);
  // Bulk review selects pending rows from the current page only. A refetch
  // (filter, page, or a completed decision) clears it so stale ids from a
  // different filtered set can never be decided by accident.
  const [selectedExpenseIds, setSelectedExpenseIds] = useState<string[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);

  useEffect(() => {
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

  // The analytics slice (period chart data + inspected month) lives in its
  // own hook; it shares the filter vocabulary above but nothing else.
  const { periodAnalytics, analyticsLoading, analyticsMonth, setAnalyticsMonth } =
    useExpenseAnalytics(initialParams.current.get("analytics_month"), reportingParams);

  useEffect(() => {
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous);
      const values: Record<string, string> = {
        q: debouncedSearch,
        category: categoryFilter,
        payment_method: paymentFilter,
        status: statusFilter,
        created_by: createdByFilter,
        date_from: dateFrom,
        date_to: dateTo,
        range: quickRange,
        sort,
        analytics_month: analyticsMonth,
        page: String(currentPage),
      };
      Object.entries(values).forEach(([key, value]) => {
        if (value && value !== "all") next.set(key, value);
        else next.delete(key);
      });
      return next;
    }, { replace: true });
  }, [debouncedSearch, categoryFilter, paymentFilter, statusFilter, createdByFilter, dateFrom, dateTo, quickRange, sort, analyticsMonth, currentPage, setSearchParams]);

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

  // The export/print slice (file downloads, column builder, A4 statement)
  // lives in its own hook; it reuses the same filter vocabulary so the file
  // and the page can never disagree.
  const { exportToCSV, printStatement, printing, exportColumns, exportColumnsStatus, fetchExportColumns } =
    useExpenseExport({
      buildFilterParams,
      dateFrom,
      dateTo,
      categoryFilter,
      paymentFilter,
      statusFilter,
      createdByFilter,
      debouncedSearch,
    });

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
    setSelectedExpenseIds([]);
    setDateFrom(monthStartOf(salonToday()));
    setDateTo(salonToday());
    setQuickRange("thisMonth");
    setCurrentPage(1);
  }, []);

  const applySavedView = useCallback((payload: ExpenseSavedViewPayload) => {
    const query = payload.q || "";
    setSearchTerm(query);
    setDebouncedSearch(query);
    setCategoryFilter(payload.category || "all");
    setPaymentFilter(payload.payment_method || "all");
    setStatusFilter(payload.status || "all");
    setCreatedByFilter(payload.created_by || "all");
    if (payload.analytics_month) setAnalyticsMonth(payload.analytics_month);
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
    setSelectedExpenseIds([]);
    setCurrentPage(1);
  }, [onQuickRange, setAnalyticsMonth]);

  /** Learns the categories the API knows about (raw value -> canonical label). */
  const mergeCategories = useCallback((slices: unknown) => {
    if (!Array.isArray(slices) || !slices.length) return;
    setCategoryCatalog((prev) => {
      const next = { ...prev };
      let changed = false;
      for (const slice of slices as Array<{ name?: string; label_ar?: string | null }>) {
        const name = String(slice?.name ?? "").trim();
        if (!name) continue;
        const labelAr = String(slice?.label_ar ?? "").trim();
        if (next[name] !== labelAr) { next[name] = labelAr; changed = true; }
      }
      return changed ? next : prev;
    });
  }, []);

  // One unfiltered read so the category filter can offer every category the
  // database actually holds — the filtered summary only reports the
  // categories of the rows it matched.
  useEffect(() => {
    let cancelled = false;
    Promise.all([
      api.get("/expenses/summary"),
      api.get("/expenses/creators"),
    ])
      .then(([summaryRes, creatorsRes]) => {
        if (cancelled) return;
        mergeCategories(summaryRes.data?.categories);
        setCreators(Array.isArray(creatorsRes.data) ? creatorsRes.data : []);
      })
      .catch(() => { /* filters still offer built-in categories */ });
    // The category catalog (codes -> Arabic labels) seeds the filter/form
    // options even before a summary has described any rows. Independent
    // chain: its failure must not blank the creators/summary merge above.
    api
      .get("/expenses/categories")
      .then((res) => {
        if (cancelled || !Array.isArray(res.data)) return;
        mergeCategories(
          res.data.map((row: { code?: string; label_ar?: string | null }) => ({
            name: row?.code,
            label_ar: row?.label_ar,
          })),
        );
      })
      .catch(() => { /* built-in category codes remain the fallback */ });
    return () => { cancelled = true; };
  }, [mergeCategories]);

  const fetchData = useCallback(async () => {
    const requestId = ++fetchRequestIdRef.current;
    if (dateRangeInvalid) {
      // A reversed range is a validation state, not a failed request: the
      // toolbar already explains it inline, so `loadError` must stay false
      // (it used to render the generic "load failed + refresh" dead end).
      setLoading(false);
      setLoadError(false);
      setExpenses([]);
      setSelectedExpenseIds([]);
      setSummary(null);
      setTotalCount(0);
      return;
    }
    try {
      // Only the very first load shows the ledger skeleton: a background
      // refresh (after approving one row, a filter change, a page turn) keeps
      // the previous rows and summary on screen until the new ones land.
      setLoading(!hasLoadedOnceRef.current);
      setLoadError(false);
      if (!hasLoadedOnceRef.current) setSummary(null);
      // The skip follows the page size the API actually served (X-Page-Size),
      // not the client constant - otherwise page 2 could skip rows the user
      // never saw.
      const skip = (currentPage - 1) * pageSize;
      const params = buildFilterParams({ limit: PAGE_SIZE, skip });
      // Charts must aggregate the same rows the table shows, not the current
      // page — otherwise every page flip redraws them differently. The summary
      // endpoint takes the same vocabulary as the list endpoint (q, category,
      // payment_method, status) plus its own window bounds (from_date /
      // to_date), so the KPI cards can never contradict the ledger beside
      // them.
      const summaryParams: Record<string, unknown> = {};
      if (dateFrom) summaryParams.from_date = dateFrom;
      if (dateTo) summaryParams.to_date = dateTo;
      if (categoryFilter !== "all") summaryParams.category = categoryFilter;
      if (paymentFilter !== "all") summaryParams.payment_method = paymentFilter;
      if (statusFilter !== "all") summaryParams.status = statusFilter;
      if (createdByFilter !== "all") summaryParams.created_by = Number(createdByFilter);
      if (debouncedSearch) summaryParams.q = debouncedSearch;
      const [listRes, summaryRes] = await Promise.all([
        api.get("/expenses", { params }),
        api.get("/expenses/summary", { params: summaryParams }),
      ]);
      if (requestId !== fetchRequestIdRef.current) return;
      const data = listRes.data;
      const items: ExpenseRecord[] = Array.isArray(data) ? data : data.items || data.data || [];
      setExpenses(items);
      setSelectedExpenseIds([]);

      // Phase 2: prefer X-Total-Count header (set by /expenses endpoint)
      const headers = (listRes as { headers?: Record<string, unknown> }).headers ?? {};
      const headerTotal = headers["x-total-count"] ?? headers["X-Total-Count"];
      const headerNum = Number(headerTotal);
      if (Number.isFinite(headerNum) && headerNum >= 0) {
        setTotalCount(headerNum);
      } else {
        // Fallback for old responses: best-effort estimate
        setTotalCount(Array.isArray(data)
          ? (items.length < PAGE_SIZE && currentPage === 1 ? items.length : items.length + (currentPage - 1) * PAGE_SIZE)
          : (data as { total?: number })?.total ?? items.length);
      }
      // X-Page-Size is the page size the API really served. The client asks for
      // PAGE_SIZE, but if the server ever answers with a different one, the
      // page count has to follow the server or the pager disagrees with the
      // rows on screen.
      const headerPageSize = Number(headers["x-page-size"] ?? headers["X-Page-Size"]);
      if (Number.isFinite(headerPageSize) && headerPageSize > 0) {
        setPageSize(headerPageSize);
      }
      setSummary(summaryRes.data || null);
      mergeCategories(summaryRes.data?.categories);
      // Only a SUCCESSFUL load ends the skeleton phase: a retry after a
      // failed first load must show the skeleton again, not flash the
      // empty state while the request is in flight.
      hasLoadedOnceRef.current = true;
    } catch (_err) {
      if (requestId !== fetchRequestIdRef.current) return;
      setExpenses([]);
      setSelectedExpenseIds([]);
      setTotalCount(0);
      setSummary(null);
      toast.error(t("expenses.loadFailed"));
      setLoadError(true);
    } finally {
      if (requestId === fetchRequestIdRef.current) {
        setLoading(false);
      }
    }
  }, [currentPage, pageSize, buildFilterParams, dateFrom, dateTo, dateRangeInvalid, categoryFilter, paymentFilter, statusFilter, createdByFilter, debouncedSearch, mergeCategories, t]);

  useEffect(() => { fetchData(); }, [fetchData]);

  // The approvals slice (edit requests, locked months, review actions)
  // lives in its own hook; decisions refresh the ledger through fetchData.
  const {
    editRequests, lockedMonths, reviewBusy,
    editRequestsError, lockedMonthsError,
    fetchEditRequests, fetchLockedMonths,
    decideEditRequest, approveMonth, reopenMonth,
  } = useExpenseApprovals({ fetchData });

  // The create/edit form slice (modal, payload, inline errors, upload,
  // submit) lives in its own hook; it refreshes the ledger and the open
  // edit requests through the callbacks above after every save.
  const {
    isModalOpen, setIsModalOpen, isEditing, isSubmitting, uploading,
    formData, setFormData, formErrors, invoiceInputRef,
    handleSubmit, handleEdit, handleInvoiceUpload, resetForm,
    editReason, setEditReason,
  } = useExpenseForm({ isOwner, fetchData, fetchEditRequests, setViewItem });

  const handleView = useCallback((exp: ExpenseRecord) => { setViewItem(exp); setIsViewOpen(true); }, []);

  const handleApprove = useCallback(async (id: number | string) => {
    try { await api.post(`/expenses/${id}/approve`); toast.success(t("expenses.approveSuccess")); fetchData(); }
    catch (_err) { toast.error(t("expenses.approveFailed")); }
  }, [fetchData, t]);

  const handleReject = useCallback(async (id: number | string) => {
    try { await api.post(`/expenses/${id}/reject`); toast.success(t("expenses.rejectSuccess")); fetchData(); }
    catch (_err) {
      const apiErr = _err as { response?: { data?: { detail?: unknown } } };
      const msg = apiErr?.response?.data?.detail;
      toast.error(typeof msg === "string" ? msg : t("expenses.rejectFailed"));
    }
  }, [fetchData, t]);

  const toggleExpenseSelection = useCallback((id: number | string, checked: boolean) => {
    const key = String(id);
    setSelectedExpenseIds((previous) => {
      if (checked) return previous.includes(key) ? previous : [...previous, key];
      return previous.filter((item) => item !== key);
    });
  }, []);

  const clearExpenseSelection = useCallback(() => setSelectedExpenseIds([]), []);

  const bulkDecideExpenses = useCallback(async (
    action: "approve" | "reject",
    ids: Array<number | string>,
  ): Promise<ExpenseBulkDecisionResult | null> => {
    const numericIds = Array.from(
      new Set(ids.map((id) => Number(id)).filter((id) => Number.isFinite(id))),
    );
    if (numericIds.length === 0) return null;
    setBulkBusy(true);
    try {
      const res = await api.post("/expenses/bulk-decision", { action, ids: numericIds });
      const result = (res.data || null) as ExpenseBulkDecisionResult | null;
      const decided = Number(result?.decided_count ?? result?.decided_ids?.length ?? 0);
      const skipped = Number(result?.skipped?.length ?? 0);
      if (skipped === 0) {
        toast.success(
          t(action === "approve" ? "expenses.bulkApproveSuccess" : "expenses.bulkRejectSuccess", {
            count: decided,
          }),
        );
      } else {
        toast(t("expenses.bulkPartial", { decided, skipped }), { icon: "⚠️" });
      }
      await fetchData();
      return result;
    } catch (err) {
      toast.error(
        getApiErrorMessage(
          err,
          t(action === "approve" ? "expenses.bulkApproveFailed" : "expenses.bulkRejectFailed"),
        ),
      );
      return null;
    } finally {
      setBulkBusy(false);
    }
  }, [fetchData, t]);

  const totalPages = Math.ceil(totalCount / pageSize);
  const expenseRows = Array.isArray(expenses) ? expenses : [];
  const categoryData = useMemo(() => {
    // Server-side aggregation for the active filter set — the page-derived
    // version changed on every page flip.
    if (!summary?.categories?.length) return [];
    return summary.categories.map((c) => ({
      name: categoryLabel(t, c.name, c.label_ar),
      value: Number(c.value || 0),
      color: categoryColor(c.name, c.label_ar),
    }));
  }, [summary, t]);
  const paymentData = useMemo(() => {
    if (!summary?.payment_breakdown?.length) return [];
    return summary.payment_breakdown.map((p) => ({
      name: paymentMethodLabel(t, p.method),
      value: Number(p.amount || 0),
      // Phase 0: the summary always sent `count`; dropping it here made
      // the chart tooltip permanently claim "0 records".
      count: Number(p.count || 0),
    }));
  }, [summary, t]);
  // Settled and awaiting-review money only; rejected rows never reach the cashbox.
  const pageTotal = expenseRows.reduce(
    (sum, expense) => ["approved", "pending_audit"].includes(expense.status ?? "") ? sum + Number(expense.amount || 0) : sum,
    0,
  );
  /** The total of the whole filtered set, as the summary endpoint reports it. */
  const filteredTotal = Number(summary?.total_amount ?? 0);
  const pendingTotal = Number(summary?.pending_total ?? 0);
  const pendingCount = Number(summary?.pending_count ?? 0);
  // Default view = current salon month; treat exactly the default window as
  // "no filters set", everything else as an active filter.
  const todayKey = salonToday();
  const datesAreDefault = dateFrom === monthStartOf(todayKey) && dateTo === todayKey;
  const hasActiveFilters = categoryFilter !== "all" || paymentFilter !== "all" || statusFilter !== "all" || createdByFilter !== "all" || !!debouncedSearch || !datesAreDefault;
  const savedViewPayload: ExpenseSavedViewPayload = {
    q: searchTerm,
    category: categoryFilter,
    payment_method: paymentFilter,
    status: statusFilter,
    created_by: createdByFilter,
    date_from: dateFrom,
    date_to: dateTo,
    range: quickRange,
    sort,
    analytics_month: analyticsMonth,
  };

  return {
    expenses, summary, loading, loadError, currentPage, setCurrentPage, totalCount, totalPages, pageSize, expenseRows, categoryData, paymentData, pageTotal, filteredTotal, pendingTotal, pendingCount, hasActiveFilters,
    categoryCatalog, creators, createdByFilter, setCreatedByFilter, dateRangeInvalid,
    periodAnalytics, analyticsLoading, analyticsMonth, setAnalyticsMonth,
    isModalOpen, setIsModalOpen, isEditing, isSubmitting, uploading, viewItem, isViewOpen, setIsViewOpen,
    searchTerm, setSearchTerm, categoryFilter, setCategoryFilter, dateFrom, setDateFrom, dateTo, setDateTo, paymentFilter, setPaymentFilter, statusFilter, setStatusFilter, sort, setSort, quickRange, onQuickRange, clearAllFilters, applySavedView, savedViewPayload,
    selectedExpenseIds, setSelectedExpenseIds, toggleExpenseSelection, clearExpenseSelection, bulkBusy, bulkDecideExpenses,
    formData, setFormData, formErrors, invoiceInputRef, fetchData, handleSubmit, handleEdit, handleView, handleApprove, handleReject, handleInvoiceUpload, resetForm, exportToCSV, printStatement, printing,
    exportColumns, exportColumnsStatus, fetchExportColumns,
    editReason, setEditReason,
    editRequests, lockedMonths, reviewBusy,
    editRequestsError, lockedMonthsError,
    fetchEditRequests, fetchLockedMonths, decideEditRequest, approveMonth, reopenMonth,
  };
}
