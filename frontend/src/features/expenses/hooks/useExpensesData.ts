import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { toast } from "react-hot-toast";
import api from "@/services/api";
import type {
  ExpenseRecord,
  ExpenseSavedViewPayload,
} from "@/types/expenses";
import {
  categoryColor,
  categoryLabel,
  paymentMethodLabel,
} from "@/features/expenses";
import { useExpenseAnalytics } from "./useExpenseAnalytics";
import { useExpenseApprovals } from "./useExpenseApprovals";
import { useExpenseBulkActions } from "./useExpenseBulkActions";
import { useExpenseExport } from "./useExpenseExport";
import { useExpenseFilters } from "./useExpenseFilters";
import { useExpenseForm } from "./useExpenseForm";
import { useExpenseLedgerData } from "./useExpenseLedgerData";

export type { ExpenseEditRequest, LockedExpenseMonth } from "@/types/expenses";

export function useExpensesData(isOwner: boolean) {
  const { t } = useTranslation("owner");
  const [searchParams, setSearchParams] = useSearchParams();
  // The analytics hook is called after the filters hook (it needs
  // reportingParams); this ref lets applySavedView set the analytics month
  // without a circular hook dependency (EXP-005 Stage C).
  const setAnalyticsMonthRef = useRef<(month: string) => void>(() => {});
  const [viewItem, setViewItem] = useState<ExpenseRecord | null>(null);
  const [isViewOpen, setIsViewOpen] = useState(false);
  // Bulk review selects pending rows from the current page only. A refetch
  // (filter, page, or a completed decision) clears it so stale ids from a
  // different filtered set can never be decided by accident.
  const [selectedExpenseIds, setSelectedExpenseIds] = useState<string[]>([]);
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

  // The bulk-review slice (selection actions + the bulk decision) lives in its
  // own hook; the parent keeps `selectedExpenseIds` (the ledger refetch clears
  // stale selections) and passes the setter + fetchData in, so there is no
  // circular hook dependency (EXP-005 Stage A).
  const { bulkBusy, toggleExpenseSelection, clearExpenseSelection, bulkDecideExpenses } =
    useExpenseBulkActions({ setSelectedExpenseIds, fetchData });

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
    formData, setFormData, formErrors, invoiceInputRef, fetchData, handleSubmit, handleEdit, handleView, handleApprove, handleReject, handleInvoiceUpload, resetForm, exportToCSV, printStatement, printing,
    exportColumns, exportColumnsStatus, fetchExportColumns,
    editReason, setEditReason,
    editRequests, lockedMonths, reviewBusy,
    editRequestsError, lockedMonthsError,
    fetchEditRequests, fetchLockedMonths, decideEditRequest, approveMonth, reopenMonth,
  };
}
