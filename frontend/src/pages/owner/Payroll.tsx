import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertTriangle, Banknote } from "lucide-react";
import { useAuth } from "@/context/AuthContext";

import {
  DischargePanel,
  EmployeeFilterBanner,
  PAGE_SIZES,
<<<<<<< Updated upstream
  PayrollCurrencyControl,
  PayrollDensityControl,
=======
  PayrollAdvancesPanel,
  PayrollHeaderActions,
>>>>>>> Stashed changes
  PayrollHero,
  PayrollPeriodLockControl,
  PayrollAnomalies,
  PayrollInsights,
  PayrollModals,
  PayrollQuickLinks,
  PayrollSkeleton,
  PayrollTable,
  PAYROLL_CARD_SURFACE,
  StaffSnapshot,
  toNumber,
  usePayroll,
  usePayrollDischarge,
  usePayrollMoney,
} from "@/features/payroll";
import { Pagination, createPaginationState } from "@/components/shared/Pagination";
import { ReportShell } from "@/components/shared/ReportShell";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { PremiumCard } from "@/components/shared/PremiumUI";
import { Button } from "@/components/ui/button";
<<<<<<< Updated upstream
import exportService from "@/services/exportService";
import { cn, formatDate } from "@/lib/core/utils";
import { daySpan, salonDayKey } from "@/lib/format/salonTime";
import { getToday } from "@/lib/format/date";
import type { AdvanceRecord } from "@/types/payroll";
import { SavedViewsMenu } from "@/features/operational-reports";
=======
import { cn, formatCurrency } from "@/lib/core/utils";
>>>>>>> Stashed changes
import "@/features/payroll/styles/payroll.css";

export default function Payroll() {
  const { t, i18n } = useTranslation("owner");
  const lang: "ar" | "en" = (i18n.resolvedLanguage || i18n.language || "ar").startsWith("en") ? "en" : "ar";
<<<<<<< Updated upstream
  const money = usePayrollMoney();
=======
  // Accountants are read/audit only on payroll (deps.py:65-68): hide write
  // controls rather than letting them open a modal that ends in a 403.
  const { user } = useAuth();
  const canEditPayroll = ["OWNER", "ADMIN", "MANAGER"].includes(String(user?.role || "").toUpperCase());
>>>>>>> Stashed changes

  const {
    navigate,
    employeeIdFilter,
    employeeNameFilter,
    employees,
    advances,
    summary,
    insights,
    insightsLoading,
    loading,
    refreshing,
    error,
    fetchData,
    isPayModalOpen,
    setIsPayModalOpen,
    isBulkPayModalOpen,
    setIsBulkPayModalOpen,
    expectedData,
    expectedLoading,
    isSavingAdvance,
    isSavingEdit,
    isPaying,
    isEditModalOpen,
    closeEditModal,
    editingRecord,
    editData,
    setEditData,
    editedNetSalary,
    handleSaveEdit,
    isAdvanceModalOpen,
    setIsAdvanceModalOpen,
    isExpectedModalOpen,
    setIsExpectedModalOpen,
    selectedRecord,
    openPayModal,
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
    selectedRows,
    selectedTotal,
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
    rawRows,
    recordsByEmployee,
    page,
    setPage,
    size,
    setSize,
    totalCount,
    growth,
    paidPct,
    selectableRows,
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
  } = usePayroll();

  /**
   * The discharge sheets of the period the owner picked.
   *
   * The panel used to own a period of its own, so its month picker and the
   * payroll table could show two different months. One selection now.
   */
  const discharge = usePayrollDischarge(period, setPeriod);

  /**
   * Below-the-table detail tabs (Phase 4): the payslip table is the work
   * surface and sits directly under the hero; insights, discharge sheets,
   * staff snapshot and the advances ledger live in one tab bar below it
   * instead of stacking ~3,000px of panels above the table.
   */
  type BelowTab = "insights" | "discharge" | "staff" | "advances";
  const [belowTab, setBelowTab] = useState<BelowTab>("insights");

  // Deep links (#advances / #discharge from the quick-links strip and the
  // insights panel) must land on the tab that owns the section.
  useEffect(() => {
    const checkHash = () => {
      if (window.location.hash === "#advances") setBelowTab("advances");
      else if (window.location.hash === "#discharge") setBelowTab("discharge");
    };
    checkHash();
    window.addEventListener("hashchange", checkHash);
    return () => window.removeEventListener("hashchange", checkHash);
  }, []);

  const scrollToSection = useCallback((id: string) => {
    requestAnimationFrame(() => {
      document.getElementById(id)?.scrollIntoView({
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
        block: "start",
      });
    });
  }, []);

  const dischargeTotal = useMemo(
    () => discharge.monthSheets.reduce((sum, sheet) => sum + toNumber(sheet.total_net_salary), 0),
    [discharge.monthSheets],
  );

  /** Roving-tabindex arrow-key navigation for the detail tabs (ARIA tabs pattern). */
  const DETAIL_TABS: BelowTab[] = ["insights", "discharge", "staff", "advances"];
  const handleTabKeyDown = (event: React.KeyboardEvent, active: BelowTab) => {
    const index = DETAIL_TABS.indexOf(active);
    const rtl = i18n.dir() === "rtl";
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") nextIndex = index + ((rtl ? -1 : 1) + DETAIL_TABS.length) % DETAIL_TABS.length;
    else if (event.key === "ArrowLeft") nextIndex = index + ((rtl ? 1 : -1) + DETAIL_TABS.length) % DETAIL_TABS.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = DETAIL_TABS.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    const next = DETAIL_TABS[((nextIndex % DETAIL_TABS.length) + DETAIL_TABS.length) % DETAIL_TABS.length];
    setBelowTab(next);
    requestAnimationFrame(() => document.getElementById(`payroll-tab-${next}`)?.focus());
  };

  const handleShowAdvances = () => {
    setBelowTab("advances");
    scrollToSection("advances");
  };

  const handleShowDischarge = () => {
    setBelowTab("discharge");
    scrollToSection("discharge");
  };

  const advanceToDelete = useMemo(
    () => advances.find((advance) => String(advance.id) === String(advanceDeleteId)),
    [advances, advanceDeleteId],
  );

  /** The server's own ageing buckets, shown next to the rows they describe. */
  const agingSummary = useMemo(() => {
    const buckets = insights?.advance_aging || [];
    if (buckets.length === 0) return "";
    const labels: Record<string, string> = {
      "0-30": t("payroll.bucket0_30"),
      "31-60": t("payroll.bucket31_60"),
      "61-90": t("payroll.bucket61_90"),
      "90+": t("payroll.bucket90Plus"),
    };
    return buckets
      .filter((bucket) => toNumber(bucket.count) > 0)
      .map((bucket) => `${labels[bucket.bucket] || bucket.bucket}: ${bucket.count}`)
      .join(" · ");
  }, [insights, t]);

  /**
   * The screen is loading while the figures on it do not belong to the
   * selected period.
   *
   * The previous period's numbers under the new period's name are worse than
   * no numbers at all, so the picker and the data move together.
   */
  const showLoading = !periodSynced;

  if (showLoading) {
    return <PayrollSkeleton />;
  }

  const paginator = createPaginationState({ page, size, total: totalCount });

  return (
    <ReportShell
      title={t("payroll.title")}
      subtitle={t("payroll.subtitle")}
      icon={Banknote}
      className="payroll-shell"
      printHideHeader
      badge={
        <span className="inline-flex items-center gap-1.5 rounded-full border border-line-accent bg-accent-soft px-2.5 py-1 text-[11px] font-bold tabular-nums text-content-accent">
          {periodLabel}
        </span>
      }
      actions={
<<<<<<< Updated upstream
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => exportService.downloadCsv("/exports/payroll/csv", "payroll_report", exportParams)}
              className="h-9 rounded-xl px-3 text-[11px] font-black"
            >
              <Download size={14} className="me-1.5" aria-hidden />
              CSV
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => exportService.downloadExcel("/exports/payroll/excel", "payroll_report", exportParams)}
              className="h-9 rounded-xl px-3 text-[11px] font-black"
            >
              <FileSpreadsheet size={14} className="me-1.5 text-success" aria-hidden />
              Excel
            </Button>
            <Button variant="outline" size="sm" onClick={handlePrint} className="h-9 rounded-xl px-3 text-[11px] font-black">
              <Printer size={14} className="me-1.5" aria-hidden />
              {t("payroll.print")}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                exportService.downloadCsv("/exports/payroll/transfers", "payroll_transfers", {
                  month: period.month,
                  year: period.year,
                })
              }
              className="h-9 rounded-xl px-3 text-[11px] font-black"
              title={t("payroll.transfers")}
            >
              <Send size={14} className="me-1.5" aria-hidden />
              {t("payroll.transfers")}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigate("/owner/payroll/archive")}
              className="h-9 rounded-xl px-3 text-[11px] font-black"
            >
              <Archive size={14} className="me-1.5" aria-hidden />
              {t("payroll.archive")}
            </Button>
            <PayrollDensityControl />
            <PayrollCurrencyControl />
            <PayrollPeriodLockControl period={period} />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <SavedViewsMenu
              kind="payroll"
              current={{
                period: { month: period.month, year: period.year },
                q: searchTerm,
                status: statusFilter,
                view: viewMode,
              }}
              onApply={(payload) => {
                const p = payload as {
                  period?: { month: number; year: number };
                  q?: string;
                  status?: string;
                  view?: string;
                };
                if (p.period) setPeriod(p.period);
                setSearchTerm(p.q ?? "");
                setStatusFilter(p.status ?? "all");
                setViewMode(p.view === "grid" ? "grid" : "table");
              }}
            />
            <Button
              variant="outline"
              size="sm"
              onClick={handleShowDischarge}
              className="h-9 rounded-xl border-line-accent bg-accent-soft/40 px-3 text-[11px] font-black text-content-accent hover:bg-accent-soft"
            >
              <Landmark size={14} className="me-1.5" aria-hidden />
              {t("payroll.dischargeSectionTitle")}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsAdvanceModalOpen(true)}
              className="h-9 rounded-xl border-danger-line bg-danger-bg px-3 text-[11px] font-black text-danger-content transition-colors hover:border-danger hover:bg-danger hover:text-white dark:hover:text-zinc-950"
            >
              <MinusCircle size={14} className="me-1.5" aria-hidden />
              {t("payroll.advance")}
            </Button>
            <Button
              onClick={handleCalculate}
              disabled={loading || refreshing}
              className="h-9 rounded-xl bg-accent px-5 font-black text-white shadow-accent hover:bg-accent-strong focus-visible:ring-2 focus-visible:ring-accent-500/60"
            >
              <RefreshCw size={14} className={cn("me-1.5", refreshing && "animate-spin motion-reduce:animate-none")} aria-hidden />
              {t("payroll.recalculate")}
            </Button>
          </div>
        </>
=======
        <PayrollHeaderActions
          period={period}
          setPeriod={setPeriod}
          employeeIdFilter={employeeIdFilter}
          searchTerm={searchTerm}
          setSearchTerm={setSearchTerm}
          statusFilter={statusFilter}
          setStatusFilter={setStatusFilter}
          viewMode={viewMode}
          setViewMode={setViewMode}
          handlePrint={handlePrint}
          navigate={navigate}
          onShowDischarge={handleShowDischarge}
          onNewAdvance={() => setIsAdvanceModalOpen(true)}
          onRecalculate={handleCalculate}
          canEditPayroll={canEditPayroll}
          loading={loading}
          refreshing={refreshing}
        />
>>>>>>> Stashed changes
      }
    >
      <ConfirmDialog
        open={!!cancelId}
        onOpenChange={(open) => !open && setCancelId(null)}
        title={t("payroll.cancelTitle")}
        description={t("payroll.cancelDesc")}
        onConfirm={handleCancel}
        confirmText={t("payroll.cancelRecord")}
        cancelText={t("payroll.cancelDialog")}
      />

      <ConfirmDialog
        open={canEditPayroll && !!advanceDeleteId}
        onOpenChange={(open) => !open && setAdvanceDeleteId(null)}
        title={t("payroll.deleteAdvanceTitle")}
        description={t("payroll.deleteAdvanceDesc", {
          name: String(advanceToDelete?.employee_name || t("payroll.employeeShort")),
          amount: money.format(advanceToDelete?.amount),
        })}
        onConfirm={handleDeleteAdvance}
        confirmText={deletingAdvance ? t("payroll.deletingLabel") : t("payroll.tblDelete")}
        cancelText={t("payroll.cancelDialog")}
        loading={deletingAdvance}
      />

      {error ? (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-2xl border border-danger-line bg-danger-bg px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
        >
          <span className="flex min-w-0 items-start gap-2.5 text-sm font-bold text-danger-content">
            <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-danger/10">
              <AlertTriangle size={14} aria-hidden />
            </span>
            <span className="min-w-0 break-words">{error}</span>
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void fetchData(true)}
            className="h-9 shrink-0 rounded-xl border-danger-line bg-raised text-[11px] font-black text-danger-content hover:bg-danger-bg"
          >
            {t("payroll.retry")}
          </Button>
        </div>
      ) : null}

      <PayrollHero
        period={period}
        setPeriod={setPeriod}
        years={availableYears}
        summary={summary}
        insights={insights}
        paidPct={paidPct}
        growth={growth}
        periodLabel={periodLabel}
        prevLabel={prevLabel}
        advancesCount={advances.length}
        isCurrentPreset={isCurrentPreset}
        applyPreset={applyPreset}
        filtersActive={statusFilter !== "all" || searchTerm.trim().length > 0}
        dischargeTotal={dischargeTotal}
        loading={refreshing}
      />

      {employeeIdFilter ? (
        <EmployeeFilterBanner
          employeeIdFilter={employeeIdFilter}
          employeeNameFilter={employeeNameFilter}
          navigate={navigate}
        />
      ) : null}

      <PayrollTable
        rows={rawRows}
        employees={employees}
        loading={loading}
        searchTerm={searchTerm}
        setSearchTerm={setSearchTerm}
        statusFilter={statusFilter}
        setStatusFilter={setStatusFilter}
        viewMode={viewMode}
        setViewMode={setViewMode}
        sortKey={sortKey}
        setSortKey={setSortKey}
        sortDir={sortDir}
        setSortDir={setSortDir}
        selectedIds={selectedIds}
        selectableRows={selectableRows}
        allSelected={allSelected}
        toggleSelect={toggleSelect}
        toggleSelectAll={toggleSelectAll}
        payData={payData}
        setPayData={setPayData}
        onRequestBulkPay={requestBulkPay}
        bulkPaying={bulkPaying}
        openPayModal={openPayModal}
        openEditModal={openEditModal}
        setCancelId={setCancelId}
        handleAudit={handleAudit}
        auditingId={auditingId}
        fetchExpectedNet={fetchExpectedNet}
        onSendWhatsApp={canEditPayroll ? handleSendPayslipWhatsapp : undefined}
        onRecalculate={handleCalculate}
        canEditPayroll={canEditPayroll}
        period={period}
        totalCount={totalCount}
        selectedTotal={selectedTotal}
      />

      {totalCount > 0 ? (
        <PremiumCard className={`${PAYROLL_CARD_SURFACE} p-3 sm:p-4`} animate={false}>
          <Pagination
            paginator={paginator}
            onPageChange={setPage}
            onSizeChange={setSize}
            sizeOptions={PAGE_SIZES}
            showSizeChanger
            sizePosition="left"
            locale={lang}
          />
          <p className="mt-2 text-center text-[11px] font-bold tabular-nums text-content-tertiary">
            {t("payroll.pageTotal", { page, total: totalCount })}
          </p>
        </PremiumCard>
      ) : null}

      {/* Quick links — compact, consistent navigation strip */}
      <PayrollQuickLinks
        links={systemLinks}
        onShowAdvances={handleShowAdvances}
        navigate={navigate}
      />

      {/* Below-fold detail tabs: insights / discharge sheets / staff / advances */}
      <div
        className="flex flex-wrap items-center gap-1 rounded-2xl border border-line bg-raised p-1.5 shadow-soft print:hidden"
        role="tablist"
        aria-label={t("payroll.detailTabs")}
      >
        {(
          [
            ["insights", t("payroll.insightsTitle")],
            ["discharge", t("payroll.dischargeSectionTitle")],
            ["staff", t("payroll.staffTitle")],
            ["advances", t("payroll.advancesTitle")],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`payroll-tab-${id}`}
            aria-selected={belowTab === id}
            aria-controls={id === "discharge" || id === "advances" ? id : `payroll-panel-${id}`}
            tabIndex={belowTab === id ? 0 : -1}
            onKeyDown={(event) => handleTabKeyDown(event, id)}
            onClick={() => setBelowTab(id)}
            className={cn(
              "flex h-10 flex-1 items-center justify-center rounded-xl px-3 text-[11px] font-black transition-colors sm:flex-none sm:px-4",
              belowTab === id
                ? "bg-accent text-white shadow-sm"
                : "text-content-secondary hover:bg-sunken/70 hover:text-content",
            )}
          >
            {label}
            {id === "advances" && advances.length > 0 ? (
              <span className="ms-1.5 rounded-full bg-danger-bg px-1.5 py-px text-[11px] font-black tabular-nums text-danger-content">
                {advances.length}
              </span>
            ) : null}
          </button>
        ))}
      </div>

      {belowTab === "insights" && (
      <div id="payroll-panel-insights" role="tabpanel" aria-labelledby="payroll-tab-insights" tabIndex={0}>
      <PayrollInsights
        insights={insights}
        summary={summary}
        loading={insightsLoading}
        onShowAdvances={handleShowAdvances}
        advancesTotal={pendingAdvancesTotal}
        advancesCount={advances.length}
      />
      <div className="mt-4">
        <PayrollAnomalies period={period} />
      </div>
      </div>
      )}

      {belowTab === "discharge" && (
      <div id="discharge" role="tabpanel" aria-labelledby="payroll-tab-discharge" tabIndex={0} className="scroll-mt-24">
        <DischargePanel data={discharge} canEditPayroll={canEditPayroll} />
      </div>
      )}

      {belowTab === "staff" && (
      <div id="payroll-panel-staff" role="tabpanel" aria-labelledby="payroll-tab-staff" tabIndex={0}>
      <StaffSnapshot
        employees={employees}
        recordsByEmployee={recordsByEmployee}
        advancesByEmployee={advancesByEmployee}
        employeeIdFilter={employeeIdFilter}
        showAllStaff={showAllStaff}
        setShowAllStaff={setShowAllStaff}
        navigate={navigate}
      />
      </div>
      )}

      {/* Advances ledger */}
      {belowTab === "advances" && (
      <div id="advances" role="tabpanel" aria-labelledby="payroll-tab-advances" tabIndex={0} className="scroll-mt-24">
<<<<<<< Updated upstream
        <PremiumCard noPadding className={`${PAYROLL_CARD_SURFACE} overflow-hidden`} animate={false}>
          <div className="flex flex-col justify-between gap-4 border-b border-line bg-gradient-to-b from-danger-bg/40 to-transparent p-4 sm:flex-row sm:items-center sm:p-5">
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-danger-line bg-danger-bg text-danger-content shadow-soft">
                <Banknote size={18} aria-hidden />
              </span>
              <div className="min-w-0">
                <h2 className="flex flex-wrap items-center gap-2 font-display text-base font-black text-content">
                  {t("payroll.advancesTitle")}
                  <Badge className="rounded-full border-none bg-danger px-2.5 tabular-nums text-[11px] font-black text-white dark:text-zinc-950">
                    {advances.length}
                  </Badge>
                </h2>
                <p className="mt-0.5 text-xs font-bold text-content-tertiary">{t("payroll.advancesDesc")}</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {advances.length > 0 ? (
                <span className="inline-flex items-center gap-1.5 rounded-xl border border-warning-line bg-warning-bg px-3 py-1.5 text-[11px] font-black tabular-nums text-warning-content">
                  {t("payroll.pendingAdvancesTotal")}
                  <span dir="ltr">{money.format(pendingAdvancesTotal)}</span>
                </span>
              ) : null}
              {agingSummary ? (
                <span className="hidden rounded-xl border border-line bg-sunken px-3 py-1.5 text-[11px] font-black tabular-nums text-content-secondary sm:inline-flex">
                  {agingSummary}
                </span>
              ) : null}
              <Button
                variant="outline"
                size="sm"
                onClick={() => setIsAdvanceModalOpen(true)}
                className="h-9 rounded-xl border-danger-line bg-raised font-black text-danger-content transition-colors hover:border-danger hover:bg-danger hover:text-white dark:hover:text-zinc-950"
              >
                <MinusCircle size={14} className="me-1.5" aria-hidden />
                {t("payroll.advanceNew")}
              </Button>
            </div>
          </div>

          <div className="overflow-x-auto custom-scrollbar">
            <table className="w-full min-w-[720px] text-start">
              <thead>
                <tr className="border-b border-line bg-sunken/60">
                  <th scope="col" className="px-4 py-3 text-start text-[11px] font-black uppercase tracking-[0.14em] text-content-tertiary sm:px-5">
                    {t("payroll.tblEmployee")}
                  </th>
                  <th scope="col" className="px-4 py-3 text-end text-[11px] font-black uppercase tracking-[0.14em] text-content-tertiary sm:px-5">
                    {t("payroll.tblAmount")}
                  </th>
                  <th scope="col" className="px-4 py-3 text-start text-[11px] font-black uppercase tracking-[0.14em] text-content-tertiary sm:px-5">
                    {t("payroll.tblDate")}
                  </th>
                  <th scope="col" className="px-4 py-3 text-start text-[11px] font-black uppercase tracking-[0.14em] text-content-tertiary sm:px-5">
                    {t("payroll.advanceAgeHeader")}
                  </th>
                  <th scope="col" className="px-4 py-3 text-start text-[11px] font-black uppercase tracking-[0.14em] text-content-tertiary sm:px-5">
                    {t("payroll.tblNote")}
                  </th>
                  <th scope="col" className="px-4 py-3 text-center text-[11px] font-black uppercase tracking-[0.14em] text-content-tertiary print:hidden sm:px-5">
                    {t("payroll.tblDelete")}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-subtle">
                {loading && advances.length === 0 ? (
                  <tr aria-hidden>
                    <td colSpan={6} className="px-6 py-5">
                      <div className="h-10 motion-safe:animate-pulse rounded-xl bg-sunken" />
                    </td>
                  </tr>
                ) : advances.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-6 py-6">
                      <EmptyState
                        variant="table"
                        icon={Banknote}
                        title={t("payroll.noAdvances")}
                        message={t("payroll.noAdvancesHint")}
                      />
                    </td>
                  </tr>
                ) : (
                  advances.map((advance) => {
                    const age = advanceAge(advance, todayKey);
                    const critical = age > 90;
                    const warning = age > 60;
                    return (
                      <tr key={String(advance.id)} className="group transition-colors hover:bg-sunken/40">
                        <td className="payroll-cell">
                          <div className="flex items-center gap-3">
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-line bg-sunken text-xs font-black text-content-accent transition-colors group-hover:border-line-accent group-hover:bg-accent-soft/30">
                              {String(advance.employee_name || "?").slice(0, 1).toUpperCase()}
                            </span>
                            <div className="min-w-0">
                              <div className="truncate text-sm font-black text-content">
                                {String(advance.employee_name || t("payroll.employeeWithId", { id: String(advance.employee_id) }))}
                              </div>
                              <div className="text-[11px] font-bold text-content-tertiary">{t("payroll.pendingBadge")}</div>
                            </div>
                          </div>
                        </td>
                        <td className="payroll-cell text-end sm:px-5">
                          <span className="inline-flex rounded-lg bg-danger-bg px-2 py-1 text-sm font-black tabular-nums text-danger-content" dir="ltr">
                            {money.format(advance.amount)}
                          </span>
                        </td>
                        <td className="payroll-cell text-xs font-bold tabular-nums text-content-secondary sm:px-5">
                          {advance.advance_date ? formatDate(advance.advance_date) : "—"}
                        </td>
                        <td className="payroll-cell">
                          <span
                            className={cn(
                              "inline-flex items-center rounded-full border px-2.5 py-1 text-[11px] font-black tabular-nums",
                              critical
                                ? "border-danger-line bg-danger-bg text-danger-content"
                                : warning
                                  ? "border-warning-line bg-warning-bg text-warning-content"
                                  : "border-line bg-sunken text-content-secondary",
                            )}
                          >
                            {t("payroll.ageDays", { count: age })}
                          </span>
                        </td>
                        <td className="max-w-[240px] truncate payroll-cell text-xs font-bold text-content-secondary sm:px-5" title={String(advance.description || "")}>
                          {String(advance.description || "—")}
                        </td>
                        <td className="payroll-cell text-center print:hidden sm:px-5">
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => requestDeleteAdvance(advance.id as number | string)}
                            className="h-8 w-8 rounded-lg text-content-tertiary transition-colors hover:bg-danger-bg hover:text-danger-content focus-visible:ring-2 focus-visible:ring-danger/40"
                            aria-label={t("payroll.deleteAdvanceAction", {
                              name: String(advance.employee_name || ""),
                            })}
                          >
                            <Trash2 size={14} aria-hidden />
                          </Button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </PremiumCard>
=======
        <PayrollAdvancesPanel
          advances={advances}
          loading={loading}
          pendingAdvancesTotal={pendingAdvancesTotal}
          agingSummary={agingSummary}
          onRequestDelete={requestDeleteAdvance}
          onNewAdvance={() => setIsAdvanceModalOpen(true)}
          canEditPayroll={canEditPayroll}
        />
>>>>>>> Stashed changes
      </div>

      )}
      <PayrollModals
        isEditModalOpen={isEditModalOpen}
        closeEditModal={closeEditModal}
        editingRecord={editingRecord}
        editData={editData}
        setEditData={setEditData}
        editedNetSalary={editedNetSalary}
        handleSaveEdit={handleSaveEdit}
        isSavingEdit={isSavingEdit}
        isPayModalOpen={isPayModalOpen}
        setIsPayModalOpen={setIsPayModalOpen}
        selectedRecord={selectedRecord}
        payData={payData}
        setPayData={setPayData}
        handlePay={handlePay}
        isPaying={isPaying}
        isBulkPayModalOpen={isBulkPayModalOpen}
        setIsBulkPayModalOpen={setIsBulkPayModalOpen}
        confirmBulkPay={confirmBulkPay}
        bulkPaying={bulkPaying}
        selectedRows={selectedRows}
        selectedTotal={selectedTotal}
        isAdvanceModalOpen={isAdvanceModalOpen}
        setIsAdvanceModalOpen={setIsAdvanceModalOpen}
        advanceData={advanceData}
        setAdvanceData={setAdvanceData}
        employees={employees}
        advancesByEmployee={advancesByEmployee}
        handleCreateAdvance={handleCreateAdvance}
        isSavingAdvance={isSavingAdvance}
        isExpectedModalOpen={isExpectedModalOpen}
        setIsExpectedModalOpen={setIsExpectedModalOpen}
        expectedData={expectedData}
        expectedLoading={expectedLoading}
      />
    </ReportShell>
  );
}
