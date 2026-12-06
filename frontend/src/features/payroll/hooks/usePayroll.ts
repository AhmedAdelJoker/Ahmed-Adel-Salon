import { useCallback, useEffect, useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";

import { deriveYearOptions } from "./payrollMath";
import { usePayrollPeriod } from "./usePayrollPeriod";
import { usePayrollFilters } from "./usePayrollFilters";
import { usePayrollData } from "./usePayrollData";
import { usePayrollSelection } from "./usePayrollSelection";
import { usePayrollAdvances } from "./usePayrollAdvances";
import { usePayrollMutations } from "./usePayrollMutations";
import { usePayrollPrint } from "./usePayrollPrint";
import { usePayrollSystemLinks } from "./usePayrollSystemLinks";

export { PAGE_SIZES, PRINT_PAGE_SIZE, toNumber, formatSignedPct, pctLabel, deriveYearOptions, calculateNetSalary, readBulkPayOutcome } from "./payrollMath";
export type { NetSalaryParts } from "./payrollMath";

/**
 * Payroll screen state, composed from focused sub-hooks:
 * period (usePayrollPeriod) -> filters/pagination/selection-ids
 * (usePayrollFilters) -> data (usePayrollData) -> derived selection
 * (usePayrollSelection) -> advances (usePayrollAdvances) -> mutations
 * (usePayrollMutations) -> print (usePayrollPrint). The return contract
 * is unchanged; the page destructures the same fields as before.
 */
export function usePayroll() {
  const { t } = useTranslation("owner");

  const {
    navigate,
    employeeIdFilter,
    employeeNameFilter,
    period,
    setPeriod,
    applyPreset,
    isCurrentPreset,
    periodLabel,
    prevLabel,
  } = usePayrollPeriod();

  const {
    searchTerm,
    setSearchTerm,
    debouncedSearch,
    statusFilter,
    setStatusFilter,
    viewMode,
    setViewMode,
    sortKey,
    setSortKey,
    sortDir,
    setSortDir,
    showAllStaff,
    setShowAllStaff,
    page,
    setPage,
    size,
    setSize,
    totalCount,
    setTotalCount,
    selectedIds,
    setSelectedIds,
    sortParam,
  } = usePayrollFilters({ period, employeeIdFilter });

  const {
    employees,
    payrolls,
    periodRows,
    advances,
    summary,
    prevSummary,
    insights,
    insightsLoading,
    loading,
    refreshing,
    error,
    fetchData,
    periodSynced,
    rawRows,
    recordsByEmployee,
    advancesByEmployee,
    growth,
    paidPct,
    pendingAdvancesTotal,
  } = usePayrollData({
    period,
    employeeIdFilter,
    page,
    size,
    debouncedSearch,
    statusFilter,
    sortParam,
    setTotalCount,
  });

  const {
    selectableRows,
    selectedRows,
    selectedTotal,
    allSelected,
    toggleSelect,
    toggleSelectAll,
    clearSelection,
  } = usePayrollSelection(rawRows, selectedIds, setSelectedIds);

  const invalidate = useCallback(() => {
    void fetchData(true);
  }, [fetchData]);
  const resetPageAndSelection = useCallback(() => {
    setPage(1);
    clearSelection();
  }, [clearSelection, setPage]);

  const {
    isAdvanceModalOpen,
    setIsAdvanceModalOpen,
    isSavingAdvance,
    advanceDeleteId,
    setAdvanceDeleteId,
    deletingAdvance,
    advanceData,
    setAdvanceData,
    handleCreateAdvance,
    requestDeleteAdvance,
    handleDeleteAdvance,
  } = usePayrollAdvances({ invalidate });

  const {
    isPayModalOpen,
    setIsPayModalOpen,
    isEditModalOpen,
    setIsEditModalOpen,
    isExpectedModalOpen,
    setIsExpectedModalOpen,
    isBulkPayModalOpen,
    setIsBulkPayModalOpen,
    expectedData,
    expectedLoading,
    isSavingEdit,
    isPaying,
    bulkPaying,
    selectedRecord,
    setSelectedRecord,
    openPayModal,
    editingRecord,
    setEditingRecord,
    cancelId,
    setCancelId,
    auditingId,
    payData,
    setPayData,
    editData,
    setEditData,
    handleCalculate,
    handlePay,
    requestBulkPay,
    confirmBulkPay,
    handleCancel,
    handleAudit,
    fetchExpectedNet,
    handleSendPayslipWhatsapp,
    openEditModal,
    closeEditModal,
    handleSaveEdit,
    editedNetSalary,
  } = usePayrollMutations({
    period,
    invalidate,
    selectedIds,
    clearSelection,
    resetPageAndSelection,
  });

  const { handlePrint } = usePayrollPrint({
    period,
    periodLabel,
    employeeIdFilter,
    debouncedSearch,
    statusFilter,
    sortParam,
    rawRows,
  });

  // URL state for the shareable screen: period + debounced search + status +
  // view mode. Employee deep-link params are preserved (we start from the
  // current params), and the write is skipped when nothing changed so the
  // effect cannot loop through its own setSearchParams.
  const [urlSearchParams, setUrlSearchParams] = useSearchParams();
  useEffect(() => {
    const next = new URLSearchParams(urlSearchParams);
    next.set("period", `${period.year}-${String(period.month).padStart(2, "0")}`);
    if (debouncedSearch) next.set("q", debouncedSearch);
    else next.delete("q");
    if (statusFilter !== "all") next.set("status", statusFilter);
    else next.delete("status");
    if (viewMode === "grid") next.set("view", "grid");
    else next.delete("view");
    if (next.toString() !== urlSearchParams.toString()) {
      setUrlSearchParams(next, { replace: true });
    }
    // urlSearchParams is deliberately not a dependency: including it would
    // re-run the effect on our own write.
  }, [period, debouncedSearch, statusFilter, viewMode, setUrlSearchParams]);

  /**
   * The years the period picker offers.
   *
   * Derived from the data: the years the loaded records belong to, the selected
   * period, the current one and the one before it. A future year is never
   * offered — no payroll run can exist for it.
   */
  const availableYears = useMemo(() => {
    const dataYears = [...periodRows, ...payrolls].map((row) => Number(row.period_year));
    return deriveYearOptions(period, dataYears);
  }, [period, periodRows, payrolls]);

  const systemLinks = usePayrollSystemLinks({
    employeesCount: employees.length,
    advances,
    summary,
  });

  return {
    navigate,
    employeeIdFilter,
    employeeNameFilter,
    employees,
    payrolls,
    advances,
    summary,
    prevSummary,
    insights,
    insightsLoading,
    loading,
    refreshing,
    error,
    fetchData,
    isPayModalOpen,
    setIsPayModalOpen,
    isEditModalOpen,
    setIsEditModalOpen,
    isAdvanceModalOpen,
    setIsAdvanceModalOpen,
    isExpectedModalOpen,
    setIsExpectedModalOpen,
    isBulkPayModalOpen,
    setIsBulkPayModalOpen,
    expectedData,
    expectedLoading,
    isSavingAdvance,
    isSavingEdit,
    isPaying,
    selectedRecord,
    setSelectedRecord,
    openPayModal,
    editingRecord,
    setEditingRecord,
    cancelId,
    setCancelId,
    advanceDeleteId,
    setAdvanceDeleteId,
    deletingAdvance,
    auditingId,
    period,
    setPeriod,
    periodSynced,
    availableYears,
    advancesByEmployee,
    payData,
    setPayData,
    advanceData,
    setAdvanceData,
    editData,
    setEditData,
    searchTerm,
    setSearchTerm,
    statusFilter,
    setStatusFilter,
    viewMode,
    setViewMode,
    sortKey,
    setSortKey,
    sortDir,
    setSortDir,
    showAllStaff,
    setShowAllStaff,
    selectedIds,
    setSelectedIds,
    bulkPaying,
    handleCalculate,
    handlePay,
    requestBulkPay,
    confirmBulkPay,
    handleCancel,
    handleAudit,
    handleCreateAdvance,
    requestDeleteAdvance,
    handleDeleteAdvance,
    fetchExpectedNet,
    openEditModal,
    closeEditModal,
    handleSaveEdit,
    rawRows,
    recordsByEmployee,
    page,
    setPage,
    size,
    setSize,
    totalCount,
    editedNetSalary,
    growth,
    paidPct,
    selectableRows,
    selectedRows,
    selectedTotal,
    allSelected,
    toggleSelect,
    toggleSelectAll,
    handlePrint,
    handleSendPayslipWhatsapp,
    pendingAdvancesTotal,
    systemLinks,
    applyPreset,
    isCurrentPreset,
    periodLabel,
    prevLabel,
  };
}
