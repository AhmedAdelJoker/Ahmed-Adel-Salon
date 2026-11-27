import { usePayroll, toNumber, formatSignedPct, PeriodChartPanel, StaffSnapshot, PayrollTable, PayrollModals } from "@/features/payroll";
import { Pagination, createPaginationState } from "@/components/shared/Pagination";
import exportService from "@/services/exportService";
import {
  Archive,
  Banknote,
  FileSpreadsheet,
  MinusCircle,
  RefreshCw,
  Trash2,
  Clock,
  ArrowUpRight,
  Wallet,
  Building2,
  Printer,
  CheckSquare,
  Sparkles,
  Target,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { cn, formatCurrency } from "@/lib/core/utils";
import { PageHeader, PremiumCard, SkeletonCard } from "@/components/shared/PremiumUI";
import { CurrencyStatCard, StatCard as DisplayStatCard } from "@/components/shared/DisplayComponents";
import { Badge } from "@/components/ui/badge";
import { useTranslation } from "react-i18next";
import { getIntlLocale } from "@/lib/format/locale";

export default function Payroll() {
  const { t, i18n } = useTranslation("owner");
  const locale = getIntlLocale(i18n.resolvedLanguage || i18n.language || "ar");
  const lang: "ar" | "en" = (i18n.resolvedLanguage || i18n.language || "ar").startsWith("en") ? "en" : "ar";
  const {
    navigate,
    employeeIdFilter,
    employeeNameFilter,
    employees,
    advances,
    summary,
    loading,
    refreshing,
    isPayModalOpen,
    setIsPayModalOpen,
    isEditModalOpen,
    setIsEditModalOpen,
    isAdvanceModalOpen,
    setIsAdvanceModalOpen,
    isExpectedModalOpen,
    setIsExpectedModalOpen,
    expectedData,
    isSavingAdvance,
    isSavingEdit,
    selectedRecord,
    setSelectedRecord,
    editingRecord,
    cancelId,
    setCancelId,
    period,
    setPeriod,
    payData,
    setPayData,
    advanceData,
    setAdvanceData,
    editData,
    setEditData,
    searchTerm,
    setSearchTerm,
    viewMode,
    setViewMode,
    sortKey,
    setSortKey,
    sortDir,
    setSortDir,
    showAllStaff,
    setShowAllStaff,
    selectedIds,
    bulkPaying,
    handleCalculate,
    handlePay,
    handleBulkPay,
    handleCancel,
    handleCreateAdvance,
    handleDeleteAdvance,
    fetchExpectedNet,
    openEditModal,
    closeEditModal,
    handleSaveEdit,
    rawRows,
    filteredRows,
    // Phase 2: pagination
    page,
    setPage,
    size,
    totalCount,
    editedNetSalary,
    growth,
    paidGrowth,
    unpaidGrowth,
    avgSalary,
    paidPct,
    selectableRows,
    allSelected,
    toggleSelect,
    toggleSelectAll,
    handlePrint,
    pieData,
    pieTotal,
    systemLinks,
    applyPreset,
    isCurrentPreset,
    prevLabel,
  } = usePayroll();

  if (loading && rawRows.length === 0) {
    return (
      <div className="erp-page-container space-y-6 pb-10">
        <div className="flex flex-col items-center gap-3 py-10">
          <Sparkles className="h-10 w-10 animate-pulse text-primary" />
          <p className="text-[11px] font-black uppercase tracking-[0.3em] text-content-secondary">{t("payroll.auditing")}</p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <SkeletonCard variant="stats" />
          <SkeletonCard variant="stats" />
          <SkeletonCard variant="stats" />
          <SkeletonCard variant="stats" />
        </div>
        <SkeletonCard variant="content" height={260} />
      </div>
    );
  }

  return (
    <div className="erp-page-container space-y-6 pb-10">
      <ConfirmDialog open={!!cancelId} onOpenChange={(o) => !o && setCancelId(null)} title={t("payroll.cancelTitle")} description={t("payroll.cancelDesc")} onConfirm={handleCancel} />

      <PageHeader
        title={t("payroll.title")}
        subtitle={t("payroll.subtitle")}
        badge={t("payroll.badge")}
        icon={Banknote}
        actions={
          <div className="flex flex-col gap-2 w-full xl:w-auto print:hidden">
            <div className="flex flex-wrap items-center gap-2">
              <Button variant={isCurrentPreset ? "primary" : "outline"} size="sm" onClick={() => applyPreset("current")} className="h-9 rounded-xl text-[11px] font-black">{t("payroll.currentMonth")}</Button>
              <Button variant={!isCurrentPreset ? "primary" : "outline"} size="sm" onClick={() => applyPreset("prev")} className="h-9 rounded-xl text-[11px] font-black">{t("payroll.prevMonth")}</Button>
              <span className="hidden sm:inline h-6 w-px bg-border" />
              <Button variant="outline" onClick={() => exportService.downloadExcel("/exports/payroll/excel", "payroll_report", period as unknown as Record<string, unknown>)} className="h-9 rounded-xl px-3 text-[11px] font-black"><FileSpreadsheet size={14} className="ms-1.5 text-success" />Excel</Button>
              <Button variant="outline" onClick={handlePrint} className="h-9 rounded-xl px-3 text-[11px] font-black"><Printer size={14} className="ms-1.5" /> {t("payroll.print")}</Button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" onClick={() => setIsAdvanceModalOpen(true)} className="h-9 rounded-xl px-3 text-[11px] font-black text-rose-600 border-rose-200 bg-rose-50 hover:bg-rose-600 hover:text-white"><MinusCircle size={14} className="ms-1.5" /> {t("payroll.advance")}</Button>
              <Button variant="outline" onClick={() => navigate("/owner/payroll/archive")} className="h-9 rounded-xl px-3 text-[11px] font-black"><Archive size={14} className="ms-1.5" /> {t("payroll.archive")}</Button>
              <Button onClick={handleCalculate} disabled={loading || refreshing} className="h-9 rounded-xl px-5 bg-primary hover:bg-primary-strong text-white font-black shadow-lg"><RefreshCw size={14} className={cn("ms-1.5", refreshing && "animate-spin")} /> {t("payroll.recalculate")}</Button>
            </div>
          </div>
        }
      />

      {/* Dynamic System Relations */}
      <PremiumCard noPadding className="overflow-hidden border-dashed bg-gradient-to-br from-card via-card to-soft/20" animate={false}>
        <div className="p-4 sm:p-5 space-y-4">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-xl bg-primary text-white flex items-center justify-center"><Building2 size={16} /></div>
            <div><h3 className="text-sm font-black text-content">{t("payroll.linkTitle")}</h3><p className="text-[11px] font-bold text-content-secondary">{t("payroll.linkDesc")}</p></div>
            <Badge className="me-auto hidden rounded-full border-primary/20 bg-primary-soft text-primary text-[10px] font-black sm:flex">{t("payroll.autoSync")} • {t(`payroll.months.m${period.month}`)} {period.year}</Badge>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
            {systemLinks.map((l) => (
              <button key={l.label} onClick={() => { if (l.href.includes("#advances")) document.getElementById("advances")?.scrollIntoView({ behavior: "smooth" }); else navigate(l.href); }} className="group flex items-center gap-3 rounded-2xl border border-line bg-raised p-3 text-right hover:border-primary hover:shadow-md transition-all">
                <div className={cn("h-10 w-10 rounded-xl text-white flex items-center justify-center shrink-0", l.color)}><l.icon size={18} /></div>
                <div className="min-w-0 flex-1"><div className="text-xs font-black text-content flex items-center gap-1">{l.label} <span className="me-auto rounded-full bg-sunken border border-line px-2 py-0.5 text-[9px] font-black">{l.badge}</span> <ArrowUpRight size={12} className="text-content-secondary group-hover:text-primary shrink-0" /></div><div className="text-[10px] font-bold text-content-secondary leading-tight mt-0.5 line-clamp-2 text-start">{l.desc}</div></div>
              </button>
            ))}
          </div>
        </div>
      </PremiumCard>

      {/* KPIs with growth */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <CurrencyStatCard
          label={t("payroll.totalBlock")}
          value={toNumber(summary?.total_net_salary)}
          icon={Wallet}
          variant="primary"
          trend={growth === null ? undefined : growth >= 0 ? "positive" : "negative"}
          trendValue={growth === null ? undefined : formatSignedPct(growth)}
          hint={t("payroll.employeesAbout", { count: toNumber(summary?.employees_count) || employees.length, period: prevLabel })}
        />
        <CurrencyStatCard
          label={t("payroll.paid")}
          value={toNumber(summary?.paid_total)}
          icon={CheckSquare}
          variant="success"
          trend={paidGrowth === null ? undefined : paidGrowth >= 0 ? "positive" : "negative"}
          trendValue={paidGrowth === null ? undefined : formatSignedPct(paidGrowth)}
          hint={t("payroll.pctOfTotal", { pct: paidPct })}
        />
        <CurrencyStatCard
          label={t("payroll.remaining")}
          value={toNumber(summary?.unpaid_total)}
          icon={Clock}
          variant={unpaidGrowth === null ? "warning" : unpaidGrowth > 0 ? "danger" : "warning"}
          trend={unpaidGrowth === null ? undefined : unpaidGrowth > 0 ? "negative" : "positive"}
          trendValue={unpaidGrowth === null ? undefined : formatSignedPct(unpaidGrowth)}
          hint={toNumber(summary?.unpaid_total) === 0 ? t("payroll.completed") : t("payroll.awaitingPay")}
        />
        <DisplayStatCard
          label={t("payroll.avgSalary")}
          value={formatCurrency(avgSalary)}
          icon={Target}
          variant="info"
          hint={t("payroll.forPeriod", { period: `${t(`payroll.months.m${period.month}`)} ${period.year}` })}
        />
      </div>

      <PeriodChartPanel
        period={period}
        setPeriod={setPeriod}
        summary={summary}
        paidPct={paidPct}
        pieData={pieData}
        pieTotal={pieTotal}
        growth={growth}
        prevLabel={prevLabel}
      />

      {employeeIdFilter && (
        <PremiumCard className="flex flex-col gap-3 border-primary/20 bg-primary-soft/40 p-4 sm:flex-row sm:items-center justify-between" animate={false}>
          <div><div className="text-[10px] font-black uppercase text-primary">{t("payroll.filterEmployeeTitle")}</div><div className="font-black text-content">{employeeNameFilter || t("payroll.employeeWithId", { id: employeeIdFilter })}</div></div>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => navigate(`/manager/hr?employeeId=${employeeIdFilter}`)} className="rounded-xl font-black">{t("payroll.viewEmployee")}</Button>
            <Button variant="outline" size="sm" onClick={() => navigate("/owner/payroll")} className="rounded-xl font-black">{t("payroll.clearFilter")}</Button>
          </div>
        </PremiumCard>
      )}

      <StaffSnapshot
        employees={employees}
        rawRows={rawRows}
        employeeIdFilter={employeeIdFilter}
        showAllStaff={showAllStaff}
        setShowAllStaff={setShowAllStaff}
        navigate={navigate}
      />

      <PayrollTable
        filteredRows={filteredRows}
        searchTerm={searchTerm}
        setSearchTerm={setSearchTerm}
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
        handleBulkPay={handleBulkPay}
        bulkPaying={bulkPaying}
        setSelectedRecord={setSelectedRecord}
        setIsPayModalOpen={setIsPayModalOpen}
        openEditModal={openEditModal}
        setCancelId={setCancelId}
        fetchExpectedNet={fetchExpectedNet}
        period={period}
      />

      {/* Advances */}
      <div id="advances">
        <PremiumCard noPadding className="overflow-hidden" animate={false}>
          <div className="p-5 border-b border-line bg-sunken/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div><h3 className="font-black flex items-center gap-2"><Banknote size={16} className="text-rose-600" /> {t("payroll.advancesTitle")} <Badge className="bg-rose-500 text-white rounded-full">{advances.length}</Badge></h3><p className="text-xs font-bold text-content-secondary">{t("payroll.advancesDesc")}</p></div>
          <Button variant="outline" size="sm" onClick={() => setIsAdvanceModalOpen(true)} className="rounded-xl font-black text-rose-600 border-rose-200">{t("payroll.advanceNew")}</Button>
        </div>
        <div className="overflow-x-auto custom-scrollbar">
          <table className="w-full text-start min-w-[640px]">
            <thead><tr className="bg-sunken/50 border-b border-line"><th className="px-6 py-3 text-[10px] font-black uppercase text-content-secondary">{t("payroll.tblEmployee")}</th><th className="px-6 py-3 text-[10px] font-black uppercase text-content-secondary">{t("payroll.tblAmount")}</th><th className="px-6 py-3 text-[10px] font-black uppercase text-content-secondary">{t("payroll.tblDate")}</th><th className="px-6 py-3 text-[10px] font-black uppercase text-content-secondary">{t("payroll.tblNote")}</th><th className="px-6 py-3 text-center text-[10px] font-black uppercase text-content-secondary">{t("payroll.tblDelete")}</th></tr></thead>
            <tbody className="divide-y divide-border/30">
              {advances.length === 0 ? <tr><td colSpan={5} className="py-12 text-center font-bold text-content-secondary">{t("payroll.noAdvances")}</td></tr> : advances.map((adv) => (
                <tr key={String(adv.id)} className="hover:bg-sunken/20">
                  <td className="px-6 py-4 font-black text-sm">{String((adv as unknown as { employee_name?: string }).employee_name || t("payroll.employeeWithId", { id: String(adv.employee_id) }))}</td>
                  <td className="px-6 py-4 font-black text-rose-600 tabular-nums">{formatCurrency(adv.amount)}</td>
                  <td className="px-6 py-4 text-xs font-bold text-content-secondary">{adv.advance_date ? new Date(String(adv.advance_date)).toLocaleDateString(locale) : "—"}</td>
                  <td className="px-6 py-4 text-xs font-bold text-content-secondary truncate max-w-[220px]">{String(adv.description || "—")}</td>
                  <td className="px-6 py-4 text-center"><Button variant="ghost" size="icon" onClick={() => handleDeleteAdvance(adv.id as number | string)} className="h-8 w-8 text-rose-400 hover:text-rose-600"><Trash2 size={14} /></Button></td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </PremiumCard>
      </div>

      {/* Phase 2: unified pagination — reads X-Total-Count header */}
      {totalCount > 0 && (() => {
        const paginator = createPaginationState({
          page,
          size,
          total: totalCount,
        });
        return (
          <PremiumCard className="p-3">
            <Pagination
              paginator={paginator}
              onPageChange={setPage}
              showSizeChanger={false}
              locale={lang}
            />
            <p className="mt-1 text-center text-[10px] font-bold text-content-secondary">
              {t("payroll.pageTotal", { page, total: totalCount })}
            </p>
          </PremiumCard>
        );
      })()}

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
        isAdvanceModalOpen={isAdvanceModalOpen}
        setIsAdvanceModalOpen={setIsAdvanceModalOpen}
        advanceData={advanceData}
        setAdvanceData={setAdvanceData}
        employees={employees}
        handleCreateAdvance={handleCreateAdvance}
        isSavingAdvance={isSavingAdvance}
        isExpectedModalOpen={isExpectedModalOpen}
        setIsExpectedModalOpen={setIsExpectedModalOpen}
        expectedData={expectedData}
      />
    </div>
  );
}
