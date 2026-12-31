import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { toast } from "react-hot-toast";
import api from "@/services/api";
import exportService from "@/services/exportService";
import type {
<<<<<<< Updated upstream
  ExpenseBulkDecisionResult,
  ExpenseCreatorOption,
  ExpenseEditRequest,
  ExpenseExportColumn,
  ExpenseFormData,
  LockedExpenseMonth,
  ExpensePeriodAnalytics,
=======
>>>>>>> Stashed changes
  ExpenseRecord,
  ExpenseSavedViewPayload,
} from "@/types/expenses";
import {
  categoryColor,
  categoryLabel,
  paymentMethodLabel,
<<<<<<< Updated upstream
  printExpenseStatement,
  type ExpenseQuickRange,
  type ExpenseSort,
} from "@/features/expenses";
import { getApiErrorMessage } from "@/lib/core/utils";
import { getIntlLocale, isRTL } from "@/lib/format/locale";
import {
  parseDayKey,
  salonDayKey,
  shiftDayKey,
  toDayKey,
} from "@/lib/format/salonTime";

const PAGE_SIZE = 20;
const EXPORT_PAGE_SIZE = 200;
const EXPORT_MAX_ROWS = 5000;

export type { ExpenseEditRequest, LockedExpenseMonth } from "@/types/expenses";

/** The salon calendar day the browser is looking at (Africa/Cairo). */
function salonToday(): string {
  return salonDayKey(new Date());
}

/** The first day of the salon month the given day belongs to. */
function monthStartOf(dayKey: string): string {
  return `${dayKey.slice(0, 7)}-01`;
}

function normalizeAnalyticsMonth(value: string | null): string {
  const currentMonth = salonToday().slice(0, 7);
  return value && /^\d{4}-(0[1-9]|1[0-2])$/.test(value) && value <= currentMonth
    ? value
    : currentMonth;
}

=======
} from "@/features/expenses";
import { useExpenseAnalytics } from "./useExpenseAnalytics";
import { useExpenseApprovals } from "./useExpenseApprovals";
import { useExpenseBulkActions } from "./useExpenseBulkActions";
import { useExpenseExport } from "./useExpenseExport";
import { useExpenseFilters } from "./useExpenseFilters";
import { useExpenseForm } from "./useExpenseForm";
import { useExpenseLedgerData } from "./useExpenseLedgerData";

export type { ExpenseEditRequest, LockedExpenseMonth } from "@/types/expenses";

>>>>>>> Stashed changes
export function useExpensesData(isOwner: boolean) {
  const { t, i18n } = useTranslation("owner");
  const [searchParams, setSearchParams] = useSearchParams();
<<<<<<< Updated upstream
  const initialParams = useRef(searchParams);
  // Phase 0 idempotency: one key per create intent. resetForm (runs on
  // open-for-create and after a successful save) rotates it; a failed
  // submit keeps it, so a retry replays the same intent server-side.
  const expenseCreateKeyRef = useRef<string>("");
  const rotateExpenseCreateKey = useCallback(() => {
    expenseCreateKeyRef.current =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `exp-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }, []);
  const initialDateFrom = initialParams.current.get("date_from") || monthStartOf(salonToday());
  const initialDateTo = initialParams.current.get("date_to") || salonToday();
  const initialRange = initialParams.current.get("range");
  const initialQuickRange: ExpenseQuickRange = ["all", "thisMonth", "lastMonth", "thisYear", "custom"].includes(initialRange || "")
    ? initialRange as ExpenseQuickRange
    : initialParams.current.has("date_from") || initialParams.current.has("date_to") ? "custom" : "thisMonth";
  const initialSort = initialParams.current.get("sort");
  const initialPage = Number(initialParams.current.get("page"));
  const initialCreator = Number(initialParams.current.get("created_by"));
  // The base language tag — the app ships "ar" and "en", but the detector may
  // hand over a regional tag ("ar-EG"), which the locale table does not know.
  const docLang = (i18n.resolvedLanguage || i18n.language || "ar").split("-")[0].toLowerCase();
  const locale = getIntlLocale(docLang);
  const docDir = isRTL(docLang) ? "rtl" : "ltr";
  const invoiceInputRef = useRef<HTMLInputElement | null>(null);
  const fetchRequestIdRef = useRef(0);
  const [expenses, setExpenses] = useState<ExpenseRecord[]>([]);
  const [summary, setSummary] = useState<ExpenseSummary | null>(null);
  const [periodAnalytics, setPeriodAnalytics] = useState<ExpensePeriodAnalytics | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [exportColumns, setExportColumns] = useState<ExpenseExportColumn[]>([]);
  const [analyticsMonth, setAnalyticsMonthState] = useState(() => normalizeAnalyticsMonth(initialParams.current.get("analytics_month")));
  const setAnalyticsMonth = useCallback((month: string) => {
    setAnalyticsMonthState(normalizeAnalyticsMonth(month));
  }, []);
  const [creators, setCreators] = useState<ExpenseCreatorOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [currentPage, setCurrentPage] = useState(Number.isInteger(initialPage) && initialPage > 0 ? initialPage : 1);
  const [totalCount, setTotalCount] = useState(0);
  // The page size the API actually served (X-Page-Size) — the pager follows it.
  const [pageSize, setPageSize] = useState(PAGE_SIZE);
  const [loadError, setLoadError] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [currentId, setCurrentId] = useState<number | string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [uploading, setUploading] = useState(false);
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
  const [formData, setFormDataInternal] = useState<ExpenseFormData>({
    title: "", description: "", amount: "", category: "other",
    payment_method: "cash", expense_date: salonToday(),
    status: "recorded", invoice_image_url: "",
    recipient_name: "", reference_type: "", reference_id: "", internal_notes: "",
  });
  // Phase 2 inline field errors (were toast-only): set on a failed
  // submit, cleared as soon as the user edits the form again.
  const [formErrors, setFormErrors] = useState<Partial<Record<"title" | "amount" | "category" | "recipient_name" | "editReason", string>>>({});
  const setFormData = useCallback<typeof setFormDataInternal>((value) => {
    setFormDataInternal(value);
    setFormErrors({});
  }, []);
  // Reason recorded on an edit request — mandatory before an edit is submitted.
  const [editReason, setEditReason] = useState("");
  const setEditReasonWithClear = useCallback((value: string) => {
    setEditReason(value);
    setFormErrors((previous) => (previous.editReason ? { ...previous, editReason: undefined } : previous));
  }, []);
  // Approval-gated edit requests + months whose expenses are immutable.
  const [editRequests, setEditRequests] = useState<ExpenseEditRequest[]>([]);
  const [lockedMonths, setLockedMonths] = useState<LockedExpenseMonth[]>([]);
  const [reviewBusy, setReviewBusy] = useState<number | string | null>(null);
=======
  // The analytics hook is called after the filters hook (it needs
  // reportingParams); this ref lets applySavedView set the analytics month
  // without a circular hook dependency (EXP-005 Stage C).
  const setAnalyticsMonthRef = useRef<(month: string) => void>(() => {});
  const [viewItem, setViewItem] = useState<ExpenseRecord | null>(null);
  const [isViewOpen, setIsViewOpen] = useState(false);
>>>>>>> Stashed changes
  // Bulk review selects pending rows from the current page only. A refetch
  // (filter, page, or a completed decision) clears it so stale ids from a
  // different filtered set can never be decided by accident.
  const [selectedExpenseIds, setSelectedExpenseIds] = useState<string[]>([]);
<<<<<<< Updated upstream
  const [bulkBusy, setBulkBusy] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => { setDebouncedSearch(searchTerm); setCurrentPage(1); }, 400);
    return () => clearTimeout(timer);
  }, [searchTerm]);
=======
  // The filter/pagination slice (first-render URL reads, 400 ms debounce,
  // request-parameter builders, quick ranges, saved-view apply, clear-all and
  // active-filter flag) lives in its own hook (EXP-005 Stage C). The URL-sync
  // effect below stays here alongside setSearchParams, which it owns.
  const {
    currentPage, setCurrentPage,
    searchTerm, setSearchTerm, debouncedSearch,
    categoryFilter, setCategoryFilter,
    dateFrom, setDateFrom, dateTo, setDateTo,
    paymentFilter, setPaymentFilter, statusFilter, setStatusFilter,
    createdByFilter, setCreatedByFilter, sort, setSort, quickRange,
    reportingParams, buildFilterParams, dateRangeInvalid,
    onQuickRange, clearAllFilters, applySavedView, hasActiveFilters,
  } = useExpenseFilters({
    searchParams,
    clearSelection: setSelectedExpenseIds,
    setAnalyticsMonthRef,
  });

  // The analytics slice (period chart data + inspected month) lives in its
  // own hook; it shares the filter vocabulary above but nothing else.
  const { periodAnalytics, analyticsLoading, analyticsMonth, setAnalyticsMonth } =
    useExpenseAnalytics(searchParams.get("analytics_month"), reportingParams);
  setAnalyticsMonthRef.current = setAnalyticsMonth;
>>>>>>> Stashed changes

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

<<<<<<< Updated upstream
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

  const reportingParams = useCallback(() => {
    const params: Record<string, unknown> = {};
    if (categoryFilter !== "all") params.category = categoryFilter;
    if (paymentFilter !== "all") params.payment_method = paymentFilter;
    if (createdByFilter !== "all") params.created_by = Number(createdByFilter);
    if (debouncedSearch) params.q = debouncedSearch;
    return params;
  }, [categoryFilter, paymentFilter, createdByFilter, debouncedSearch]);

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
      setLoading(false);
      setLoadError(true);
      setExpenses([]);
      setSelectedExpenseIds([]);
      setSummary(null);
      setTotalCount(0);
      return;
    }
    try {
      setLoading(true);
      setLoadError(false);
      setSummary(null);
      const skip = (currentPage - 1) * PAGE_SIZE;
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
    } catch (_err) {
      if (requestId !== fetchRequestIdRef.current) return;
      setExpenses([]);
      setSelectedExpenseIds([]);
      setTotalCount(0);
      setSummary(null);
      toast.error(t("expenses.loadFailed"));
      setLoadError(true);
    } finally {
      if (requestId === fetchRequestIdRef.current) setLoading(false);
    }
  }, [currentPage, buildFilterParams, dateFrom, dateTo, dateRangeInvalid, categoryFilter, paymentFilter, statusFilter, createdByFilter, debouncedSearch, mergeCategories, t]);

  useEffect(() => { fetchData(); }, [fetchData]);
=======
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

  // The ledger-data slice (list + summary fetch, race/skeleton guards,
  // header-derived pagination and the accumulating category catalogue) lives
  // in its own hook as one indivisible unit; the filter values above are passed
  // in and the unchanged 89-key contract is assembled here (EXP-005 Stage B).
  const {
    expenses, summary, loading, loadError, totalCount, pageSize, categoryCatalog, creators, fetchData,
  } = useExpenseLedgerData({
    buildFilterParams,
    currentPage,
    dateFrom,
    dateTo,
    dateRangeInvalid,
    categoryFilter,
    paymentFilter,
    statusFilter,
    createdByFilter,
    debouncedSearch,
    setSelectedExpenseIds,
  });
>>>>>>> Stashed changes

  useEffect(() => {
    let cancelled = false;
    setAnalyticsLoading(true);
    api.get("/expenses/analytics/period", { params: { ...reportingParams(), month: analyticsMonth } })
      .then((response) => {
        if (!cancelled) setPeriodAnalytics(response.data || null);
      })
      .catch(() => {
        if (!cancelled) setPeriodAnalytics(null);
      })
      .finally(() => {
        if (!cancelled) setAnalyticsLoading(false);
      });
    return () => { cancelled = true; };
  }, [reportingParams, analyticsMonth]);

  const resetForm = useCallback(() => {
    rotateExpenseCreateKey();
    setFormData({ title: "", description: "", amount: "", category: "أخرى", payment_method: "cash", expense_date: salonToday(), status: "recorded", invoice_image_url: "", recipient_name: "", reference_type: "", reference_id: "", internal_notes: "" });
    setIsEditing(false);
    setCurrentId(null);
    setEditReason("");
  }, [rotateExpenseCreateKey]);

  const fetchEditRequests = useCallback(async () => {
    try {
      const res = await api.get("/expense-edit-requests", { params: { status: "open", limit: 100 } });
      setEditRequests(Array.isArray(res.data) ? res.data : []);
    } catch { setEditRequests([]); }
  }, []);

  const fetchLockedMonths = useCallback(async () => {
    try {
      const res = await api.get("/expenses/months/locked");
      setLockedMonths(Array.isArray(res.data) ? res.data : []);
    } catch { setLockedMonths([]); }
  }, []);

  const decideEditRequest = useCallback(async (id: number | string, approve: boolean, note?: string) => {
    setReviewBusy(id);
    try {
      await api.post(`/expense-edit-requests/${id}/${approve ? "approve" : "reject"}`, { manager_note: note || null });
      toast.success(approve ? t("expenses.editApproved") : t("expenses.editRejected"));
      await Promise.all([fetchEditRequests(), fetchData()]);
    } catch (err) {
      toast.error(getApiErrorMessage(err, t("expenses.reviewFailed")));
    } finally { setReviewBusy(null); }
  }, [fetchEditRequests, fetchData, t]);

  const approveMonth = useCallback(async (year: number, month: number) => {
    setReviewBusy(`${year}-${month}`);
    try {
      await api.post(`/expenses/months/${year}/${month}/approve`);
      toast.success(t("expenses.monthApproved"));
      await Promise.all([fetchLockedMonths(), fetchData()]);
    } catch (_err) {
      const apiErr = _err as { response?: { data?: { detail?: unknown } } };
      const msg = apiErr?.response?.data?.detail;
      toast.error(typeof msg === "string" ? msg : t("expenses.monthApproveFailed"));
    } finally { setReviewBusy(null); }
  }, [fetchLockedMonths, fetchData, t]);

  const reopenMonth = useCallback(async (year: number, month: number, reason: string) => {
    if (reason.trim().length < 3) {
      toast.error(t("expenses.reopenReasonRequired"));
      return false;
    }
    setReviewBusy(`${year}-${month}`);
    try {
      await api.request({ method: "DELETE", url: `/expenses/months/${year}/${month}`, data: { reason: reason.trim() } });
      toast.success(t("expenses.monthReopened"));
      await Promise.all([fetchLockedMonths(), fetchData()]);
      return true;
    } catch (err) {
      toast.error(getApiErrorMessage(err, t("expenses.monthReopenFailed")));
      return false;
    }
    finally { setReviewBusy(null); }
  }, [fetchLockedMonths, fetchData, t]);

  useEffect(() => { void fetchEditRequests(); void fetchLockedMonths(); }, [fetchEditRequests, fetchLockedMonths]);

  const handleSubmit = useCallback(async () => {
    // Phase 2 inline field errors: collect all field problems at once
    // and render them under their fields (focus stays usable) instead
    // of one toast per rule. Server errors still toast below.
    const errors: typeof formErrors = {};
    if (!formData.title?.trim()) errors.title = t("expenses.titleRequired");
    const parsedAmount = Number(formData.amount);
    if (!formData.amount || !Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      errors.amount = t("expenses.invalidAmount");
    }
    if (["rent", "purchases", "إيجار", "مشتريات"].includes(formData.category) && !formData.recipient_name?.trim()) {
      errors.recipient_name = t("expenses.recipientRequired");
    }
    if (isEditing && editReason.trim().length < 3) {
      errors.editReason = t("expenses.editReasonRequired");
    }
    if (Object.keys(errors).length > 0) {
      setFormErrors(errors);
      return;
    }
    try {
      setIsSubmitting(true);
      const payload: Record<string, unknown> = {
        ...formData,
        amount: Number(formData.amount),
        // A naive UTC stamp of the chosen salon day — the same shape the
        // server stores, so a save never moves the record to another day.
        expense_date: `${formData.expense_date || salonToday()}T00:00:00`,
        recipient_name: formData.recipient_name?.trim() || null,
        reference_type: formData.reference_type || null,
        reference_id: formData.reference_id ? Number(formData.reference_id) : null,
        internal_notes: formData.internal_notes?.trim() || null,
      };
      if (!isOwner) delete payload.internal_notes;
      if (isEditing) {
        if (isOwner) {
          if (currentId == null) throw new Error("Missing expense id");
          delete payload.status;
          await api.put(`/expenses/${currentId}`, { ...payload, reason: editReason.trim() });
          toast.success(t("expenses.ownerEditSaved"));
        } else {
          const requested_values = { ...payload };
          delete requested_values.status;
          delete requested_values.reference_type;
          delete requested_values.reference_id;
          delete requested_values.internal_notes;
          await api.post(`/expenses/${currentId}/edit-requests`, {
            reason: editReason.trim(),
            requested_values,
          });
          toast.success(t("expenses.editRequestSent"));
        }
      } else {
        if (!expenseCreateKeyRef.current) rotateExpenseCreateKey();
        await api.post("/expenses", { ...payload, idempotency_key: expenseCreateKeyRef.current });
        toast.success(t("expenses.createSuccess"));
      }
      setIsModalOpen(false); resetForm(); fetchData(); fetchEditRequests();
    } catch (_err) {
      const apiErr = _err as { response?: { data?: { detail?: unknown } } };
      const msg = apiErr?.response?.data?.detail;
      toast.error(typeof msg === "string" ? msg : t("expenses.saveFailed"));
    } finally { setIsSubmitting(false); }
  }, [formData, editReason, currentId, isEditing, isOwner, fetchData, fetchEditRequests, resetForm, rotateExpenseCreateKey, t]);

  const handleEdit = useCallback((exp: ExpenseRecord) => {
    setViewItem(null);
    setFormData({
      title: exp.title || "",
      description: exp.description || "",
      amount: exp.amount?.toString() || "",
      category: exp.category || "أخرى",
      payment_method: exp.payment_method || "cash",
      // The server stores naive UTC stamps — `salonDayKey` reads the salon
      // calendar day out of them instead of letting the browser's own offset
      // slide the record one day back.
      expense_date: exp.expense_date ? salonDayKey(exp.expense_date) : "",
      status: exp.status || "recorded",
      invoice_image_url: (exp.invoice_image_url as string) || "",
      recipient_name: (exp.recipient_name as string) || "",
      reference_type: (exp.reference_type as string) || "",
      reference_id: exp.reference_id != null ? String(exp.reference_id) : "",
      internal_notes: (exp.internal_notes as string) || "",
    });
    setCurrentId(exp.id != null ? exp.id : null);
    setEditReason("");
    setIsEditing(true); setIsModalOpen(true);
  }, []);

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

  // The bulk-review slice (selection actions + the bulk decision) lives in its
  // own hook; the parent keeps `selectedExpenseIds` (the ledger refetch clears
  // stale selections) and passes the setter + fetchData in, so there is no
  // circular hook dependency (EXP-005 Stage A).
  const { bulkBusy, toggleExpenseSelection, clearExpenseSelection, bulkDecideExpenses } =
    useExpenseBulkActions({ setSelectedExpenseIds, fetchData });

  const handleInvoiceUpload = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; if (!file) return;
    try {
      setUploading(true);
      const fd = new FormData(); fd.append("file", file);
      const res = await api.post("/expenses/upload-invoice", fd, { headers: { "Content-Type": "multipart/form-data" } });
      setFormData((p) => ({ ...p, invoice_image_url: res.data?.url || "" })); toast.success(t("expenses.uploadSuccess"));
    } catch (err) { toast.error(t("expenses.uploadFailed")); }
    finally { setUploading(false); if (invoiceInputRef.current) invoiceInputRef.current.value = ""; }
  }, [t]);

  // Shared full-fetch for exports — the CSV button and the print statement
  // both walk every filtered row, not just the current page. The total the
  // API reports for the same filters comes back with it, so a capped export
  // can say how many rows it left out instead of pretending it was complete.
  const collectAllFiltered = useCallback(async () => {
    const collected: ExpenseRecord[] = [];
    let total = 0;
    for (let skip = 0; skip < EXPORT_MAX_ROWS; skip += EXPORT_PAGE_SIZE) {
      const res = await api.get("/expenses", {
        params: buildFilterParams({ limit: EXPORT_PAGE_SIZE, skip }),
      });
      const headers = (res as { headers?: Record<string, unknown> }).headers ?? {};
      const headerTotal = Number(headers["x-total-count"] ?? headers["X-Total-Count"]);
      if (Number.isFinite(headerTotal) && headerTotal >= 0) total = headerTotal;
      const data = res.data;
      const items: ExpenseRecord[] = Array.isArray(data) ? data : data.items || data.data || [];
      collected.push(...items);
      if (items.length < EXPORT_PAGE_SIZE) break;
    }
    return { rows: collected, total };
  }, [buildFilterParams]);

  const fetchExportColumns = useCallback(async () => {
    if (exportColumns.length > 0) return;
    try {
      const res = await api.get("/exports/expenses/columns");
      setExportColumns(Array.isArray(res.data) ? res.data : []);
    } catch {
      setExportColumns([]);
    }
  }, [exportColumns.length]);

  const exportToCSV = useCallback(async (
    format: "csv" | "excel" | "pdf" = "csv",
    options: { columns?: string[] } = {},
  ) => {
    const params: Record<string, unknown> = {};
    if (dateFrom) params.start_date = dateFrom;
    if (dateTo) params.end_date = dateTo;
    if (categoryFilter !== "all") params.category = categoryFilter;
    if (paymentFilter !== "all") params.payment_method = paymentFilter;
    if (statusFilter !== "all") params.status = statusFilter;
    if (createdByFilter !== "all") params.created_by = Number(createdByFilter);
    if (debouncedSearch) params.search = debouncedSearch;
    if (options.columns?.length) params.columns = options.columns.join(",");
    const filename = `expenses-${dateFrom || "all"}-${dateTo || salonToday()}`;
    if (format === "excel") return exportService.downloadExcel("/exports/expenses/excel", filename, params);
    if (format === "pdf") return exportService.downloadPdf("/exports/expenses/pdf", filename, params);
    return exportService.downloadCsv("/exports/expenses/csv", filename, params);
  }, [dateFrom, dateTo, categoryFilter, paymentFilter, statusFilter, createdByFilter, debouncedSearch]);

  // Print the filtered statement as an A4 document — an internal review copy.
  // The document itself lives in ./print: the hook only carries the data.
  const printStatement = useCallback(async () => {
    const { rows, total } = await collectAllFiltered();
    if (!rows.length) return toast.error(t("expenses.noDataExport"));
    const rangeLine = [dateFrom ? `${t("expenses.from")} ${dateFrom}` : null, dateTo ? `${t("expenses.to")} ${dateTo}` : null].filter(Boolean).join(" · ") || t("expenses.chipAllTime");
    const truncated = total > rows.length ? { exported: rows.length, total } : undefined;
    if (truncated) {
      toast(t("expenses.exportPartial", { count: rows.length, missing: total - rows.length }), { id: "export-csv", icon: "⚠️" });
    }
    try {
      printExpenseStatement(t, { rows, rangeLine, locale: docLang, direction: docDir, dateLocale: locale, truncated });
    } catch {
      toast.error(t("expenses.printFailed"));
    }
  }, [collectAllFiltered, dateFrom, dateTo, locale, docLang, docDir, t]);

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
    formData, setFormData, formErrors, invoiceInputRef, fetchData, handleSubmit, handleEdit, handleView, handleApprove, handleReject, handleInvoiceUpload, resetForm, exportToCSV, printStatement,
    exportColumns, fetchExportColumns,
    editReason, setEditReason: setEditReasonWithClear,
    editRequests, lockedMonths, reviewBusy,
    fetchEditRequests, fetchLockedMonths, decideEditRequest, approveMonth, reopenMonth,
  };
}
