import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import {
  Activity,
  AlertTriangle,
  BellRing,
  Info,
  LayoutGrid,
  RefreshCw,
  Wallet,
  Zap,
} from "lucide-react";

import { EmptyState } from "@/components/shared/EmptyState";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SkeletonCard } from "@/components/shared/PremiumUI";

import {
  AnomalyAlerts,
  CashflowTab,
  DrilldownPanel,
  FilterBar,
  ForecastTab,
  KpiRow,
  MonthlyTargetProgress,
  OverviewTrend,
  ReportsTabPanel,
  SavedViewsBar,
  TopDaysPanel,
  ExpensesChartPanel,
  printFinancialReport,
  useFinancialReports,
} from "@/features/financial-reports";
import { useFinancialSavedViews } from "@/features/financial-reports/hooks/useFinancialSavedViews";
import {
  isFinancialTabId,
  readFinancialUrl,
  writeFinancialUrl,
  type FinancialTabId,
} from "@/features/financial-reports/urlState";
import type { FinancialSavedView } from "@/features/financial-reports/api/savedViews";
import { FinancialHero } from "@/features/reports";

import { getIntlLocale } from "@/lib/format/locale";

export default function FinancialReports() {
  const { t, i18n } = useTranslation("owner");
  const locale = getIntlLocale(i18n.resolvedLanguage || i18n.language || "ar");

  const {
    fromDate,
    setFromDate,
    toDate,
    setToDate,
    preset,
    setPreset,
    compareMode,
    setCompareMode,
    loading,
    refreshing,
    hasLoaded,
    loadError,
    exporting,
    lastUpdated,
    financials,
    monthly,
    monthlyLoading,
    monthlyLoaded,
    autoRefresh,
    setAutoRefresh,
    monthlyTarget,
    editingTarget,
    setEditingTarget,
    targetDraft,
    setTargetDraft,
    savingTarget,
    canEditTarget,
    hasData,
    paymentsWithPct,
    topExpense,
    topDays,
    maxDayNet,
    monthStart,
    isCurrentMonth,
    currentMonthRevenue,
    targetProgress,
    selectedDay,
    setSelectedDay,
    selectedExpenseCategory,
    setSelectedExpenseCategory,
    selectedPayment,
    setSelectedPayment,
    dayInvoices,
    dayExpenses,
    dayInvoicesTotal,
    dayExpensesTotal,
    paymentTotal,
    categoryTotal,
    anomalies,
    anomalyDates,
    anomalyReady,
    anomalySample,
    paymentInvoices,
    categoryMovements,
    drillLoading,
    drillLoadingMore,
    hasMoreDrill,
    loadMoreDrill,
    drillError,
    retryDrill,
    forecast,
    aiInsights,
    fetchFinancials,
    fetchSixMonths,
    applyPreset,
    handleSaveTarget,
    handleCancelTarget,
    handleExport,
    handleExportBundle,
    handleExportDay,
    handleExportCategory,
    handleExportPayment,
  } = useFinancialReports();

  // Phase 1 URL state for the tab (the period lives in the hook's query).
  const [searchParams, setSearchParams] = useSearchParams();
  const [activeTab, setActiveTab] = useState<FinancialTabId>(
    () => readFinancialUrl(searchParams).tab,
  );

  // Single writer for the report URL: tab + period + drill-down together,
  // so they never overwrite each other within the same commit.
  useEffect(() => {
    setSearchParams(
      (previous) => {
        const next = writeFinancialUrl(previous, {
          tab: activeTab,
          range: { from: fromDate, to: toDate },
          preset,
        });
        if (compareMode === "prev") next.delete("compare");
        else next.set("compare", compareMode);
        if (selectedDay) {
          next.set(
            "drill",
            selectedDay.rangeEnd && selectedDay.isBucket
              ? `day:${selectedDay.date}_${selectedDay.rangeEnd}`
              : `day:${selectedDay.date}`,
          );
        } else if (selectedPayment) {
          next.set("drill", `pay:${selectedPayment.name}`);
        } else if (selectedExpenseCategory) {
          next.set("drill", `cat:${selectedExpenseCategory.rawName ?? selectedExpenseCategory.name}`);
        } else {
          next.delete("drill");
        }
        return next;
      },
      { replace: true },
    );
  }, [activeTab, fromDate, toDate, preset, compareMode, selectedDay, selectedPayment, selectedExpenseCategory, setSearchParams]);
  const [showPrev, setShowPrev] = useState(false);

  const savedViews = useFinancialSavedViews();

  const handleSaveCurrentView = useCallback(
    (name: string) => {
      savedViews.saveView(name, { tab: activeTab, from: fromDate, to: toDate, preset, compare: compareMode });
    },
    [savedViews, activeTab, fromDate, toDate, preset, compareMode],
  );

  const handleApplySavedView = useCallback(
    (view: FinancialSavedView) => {
      if (isFinancialTabId(view.tab)) {
        setActiveTab(view.tab);
      }
      if (view.from && view.to) {
        setFromDate(view.from);
        setToDate(view.to);
      }
      if (["today", "week", "month", "lastMonth", "ytd", "quarter"].includes(view.preset)) {
        setPreset(view.preset as typeof preset);
      }
      setCompareMode(view.compare === "none" ? "none" : view.compare === "lastYear" ? "lastYear" : "prev");
    },
    [setFromDate, setToDate, setPreset, setCompareMode],
  );

  const drillOpen = Boolean(selectedDay || selectedExpenseCategory || selectedPayment);

  const closeDrill = () => {
    setSelectedDay(null);
    setSelectedExpenseCategory(null);
    setSelectedPayment(null);
  };

  const handlePrint = () => {
    printFinancialReport(t, {
      financials,
      rangeLabel: `${fromDate} — ${toDate}`,
      compareLabel: financials.prevRange ? `${financials.prevRange.from} — ${financials.prevRange.to}` : "—",
      generatedAt: new Date().toLocaleString(locale, { dateStyle: "full", timeStyle: "short" }),
      // The paper follows the interface: an English user gets an English sheet.
      locale: i18n.resolvedLanguage || i18n.language || "ar",
      direction: (i18n.resolvedLanguage || i18n.language || "ar").startsWith("ar") ? "rtl" : "ltr",
    });
  };

  // One deliberate download: the server bundle zips all five reports in
  // a single file (replacing the old five sequential downloads that
  // popup blockers routinely ate).
  const handleExportAll = useCallback(async () => {
    if (!hasData) {
      setActiveTab("reports");
      return;
    }
    await handleExportBundle();
  }, [hasData, handleExportBundle]);

  const handleInspectAnomalyDay = (date: string) => {
    const trend = financials.dailyTrends.find((d) => d.date === date);
    if (trend) {
      setSelectedExpenseCategory(null);
      setSelectedPayment(null);
      setSelectedDay(trend);
    }
  };

  /* ── Loading ────────────────────────────────────────────────
     Skeleton mirrors the loaded layout (filters → saved views → KPI
     cards → secondary strip → tabs → chart) so content landing does
     not shift the page. */
  if (loading && !hasLoaded) {
    return (
      <div className="erp-page-container pb-16" style={{ gap: "0.75rem" }}>
        <p className="sr-only text-label-sm font-medium text-content-secondary" role="status" aria-live="polite">{t("finRep.loading")}</p>
        <div aria-hidden className="h-16 animate-pulse rounded-2xl border border-line bg-sunken/40" />
        <div aria-hidden className="h-11 w-56 animate-pulse rounded-xl bg-sunken/40" />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4" data-stats-grid="true">
          <SkeletonCard variant="stats" />
          <SkeletonCard variant="stats" />
          <SkeletonCard variant="stats" />
          <SkeletonCard variant="stats" />
        </div>
        <div aria-hidden className="h-16 animate-pulse rounded-2xl border border-line bg-sunken/40" />
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <SkeletonCard variant="chart" className="lg:col-span-2" height={340} />
          <SkeletonCard variant="chart" height={340} />
        </div>
      </div>
    );
  }

  /* ── Error ────────────────────────────────────────────────── */
  if (loadError && !hasData && hasLoaded) {
    return (
      <EmptyState
        variant="section"
        icon={RefreshCw}
        title={t("finRep.loadFailedTitle")}
        message={t("finRep.loadFailedMessage", { from: fromDate, to: toDate })}
      />
    );
  }

  /* ── Content ────────────────────────────────────────────────
     Order is the argument: controls first (the numbers below answer to
     them), then four decisions-grade KPIs, a compact secondary strip,
     and only then the tabs. The sticky element is the tab bar alone —
     the old sticky stack (filters + tabs) ate 376px of a phone screen. */
  return (
    <div className="erp-page-container pb-16" style={{ gap: "0.75rem" }}>
      <FilterBar
        fromDate={fromDate}
        toDate={toDate}
        preset={preset}
        autoRefresh={autoRefresh}
        compareMode={compareMode}
        setFromDate={setFromDate}
        setToDate={setToDate}
        setAutoRefresh={setAutoRefresh}
        setCompareMode={setCompareMode}
        applyPreset={applyPreset}
      />

      <SavedViewsBar
        views={savedViews.views}
        loading={savedViews.viewsLoading}
        saving={savedViews.saving}
        onApply={handleApplySavedView}
        onSave={handleSaveCurrentView}
        onDelete={savedViews.removeView}
      />

      <FinancialHero
        revenue={financials.revenue}
        netRevenue={financials.netRevenue}
        taxAmount={financials.taxAmount}
        net={financials.operatingNet}
        expenses={financials.expenses}
        pendingExpenses={financials.pendingExpenses}
        pendingExpenseCount={financials.pendingExpenseCount}
        marginPct={financials.margin}
        growthRevenue={financials.growth.revenue}
        growthNetRevenue={financials.growth.netRevenue ?? null}
        growthNet={financials.growth.operatingNet ?? null}
        growthExpenses={financials.growth.expenses}
        growthMargin={financials.growth.marginDelta}
        isFetching={refreshing}
        onRefresh={() => fetchFinancials()}
        onPrint={handlePrint}
        onExportAll={handleExportAll}
        rangeLabel={`${fromDate} — ${toDate}`}
        compareLabel={financials.prevRange ? `${financials.prevRange.from} — ${financials.prevRange.to}` : undefined}
      />

      {/* Secondary strip — context metrics, deliberately quieter than the KPIs */}
      <KpiRow financials={financials} />

      {/* One-sentence verdict + definitions: trust is a feature, not a footnote */}
      {hasData && aiInsights.insights[0] && (
        <p className="rounded-2xl border border-line bg-accent-soft/50 px-4 py-3 text-sm font-medium leading-relaxed text-content" role="status">
          <span className="font-bold">{t("finRep.insightLabel")}: </span>
          {aiInsights.insights[0]}
        </p>
      )}
      <Tabs
        value={activeTab}
        onValueChange={(value) => {
          if (isFinancialTabId(value)) setActiveTab(value);
        }}
      >
        <div className="sticky top-0 z-20 rounded-2xl bg-canvas/90 pb-2 pt-1 backdrop-blur-xl print:hidden">
          <TabsList
            aria-label={t("finRep.tabs.label")}
            className="flex h-auto w-full flex-nowrap justify-start gap-1.5 overflow-x-auto rounded-2xl border border-line bg-raised p-1.5 shadow-soft [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            <TabsTrigger value="overview" className="min-h-10 shrink-0 gap-1.5 text-xs font-semibold"><LayoutGrid size={14} /> {t("finRep.tabs.overview")}</TabsTrigger>
            <TabsTrigger value="cashflow" className="min-h-10 shrink-0 gap-1.5 text-xs font-semibold"><Activity size={14} /> {t("finRep.tabs.cashflow")}</TabsTrigger>
            <TabsTrigger value="expenses" className="min-h-10 shrink-0 gap-1.5 text-xs font-semibold"><Wallet size={14} /> {t("finRep.tabs.expenses")}</TabsTrigger>
            <TabsTrigger value="forecast" className="min-h-10 shrink-0 gap-1.5 text-xs font-semibold"><Zap size={14} /> {t("finRep.tabs.forecast")}</TabsTrigger>
            <TabsTrigger value="reports" className="min-h-10 shrink-0 gap-1.5 text-xs font-semibold"><BellRing size={14} /> {t("finRep.tabs.reports")}</TabsTrigger>
          </TabsList>
        </div>

        {/* ── Overview ─────────────────────────────── */}
        <TabsContent value="overview" className="mt-4 space-y-5">
          <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
            <OverviewTrend trends={financials.dailyTrends} previousTrends={financials.prevDailyTrends} />
            <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-1">
              <MonthlyTargetProgress
                monthlyTarget={monthlyTarget}
                currentMonthRevenue={currentMonthRevenue}
                targetProgress={targetProgress}
                monthStart={monthStart}
                toDate={toDate}
                editingTarget={editingTarget}
                targetDraft={targetDraft}
                savingTarget={savingTarget}
                canEditTarget={canEditTarget}
                disabledReason={isCurrentMonth ? null : t("finRep.targetOutOfMonth")}
                onTargetDraftChange={setTargetDraft}
                onEditTarget={() => setEditingTarget(true)}
                onCancelEditTarget={handleCancelTarget}
                onSaveTarget={handleSaveTarget}
              />
              <AnomalyAlerts
                anomalies={anomalies}
                onInspectDay={handleInspectAnomalyDay}
                sampleSufficient={anomalyReady}
                sampleLabel={`(${anomalySample.activeDays}/${anomalySample.points})`}
              />
            </div>
          </div>

          <TopDaysPanel
            topDays={topDays}
            hasData={hasData}
            maxDayNet={maxDayNet}
            anomalyDates={anomalyDates}
            onSelectDay={(d) => { setSelectedExpenseCategory(null); setSelectedPayment(null); setSelectedDay(d); }}
          />
        </TabsContent>

        {/* ── Cashflow ─────────────────────────────── */}
        <TabsContent value="cashflow" className="mt-4">
          <CashflowTab
            financials={financials}
            paymentsWithPct={paymentsWithPct}
            selectedPayment={selectedPayment}
            showPrev={showPrev}
            setShowPrev={setShowPrev}
            setSelectedDay={setSelectedDay}
            setSelectedExpenseCategory={setSelectedExpenseCategory}
            setSelectedPayment={setSelectedPayment}
          />
        </TabsContent>

        {/* ── Expenses ─────────────────────────────── */}
        <TabsContent value="expenses" className="mt-4">
          <ExpensesChartPanel
            expenseCategories={financials.expenseCategories}
            expenses={financials.expenses}
            topExpense={topExpense}
            selectedExpenseCategory={selectedExpenseCategory}
            onSelectCategory={(slice) => { setSelectedDay(null); setSelectedPayment(null); setSelectedExpenseCategory(slice); }}
          />
        </TabsContent>

        {/* ── Forecast ─────────────────────────────── */}
        <TabsContent value="forecast" className="mt-4 space-y-6">
          <ForecastTab
            monthly={monthly}
            monthlyLoading={monthlyLoading}
            monthlyLoaded={monthlyLoaded}
            forecast={forecast}
            aiInsights={aiInsights}
            fetchSixMonths={fetchSixMonths}
          />
        </TabsContent>

        {/* ── Reports & schedules ──────────────────── */}
        <TabsContent value="reports" className="mt-4 space-y-6">
          <ReportsTabPanel
            canEditTarget={canEditTarget}
            exporting={exporting}
            hasData={hasData}
            fromDate={fromDate}
            toDate={toDate}
            onExportBundle={() => void handleExportBundle()}
            onExport={handleExport}
          />
        </TabsContent>
      </Tabs>

      {/* Drill-down dialog */}
      <Dialog open={drillOpen} onOpenChange={(open) => { if (!open) closeDrill(); }}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DrilldownPanel
            selectedDay={selectedDay}
            selectedExpenseCategory={selectedExpenseCategory}
            selectedPayment={selectedPayment}
            dayInvoices={dayInvoices}
            dayExpenses={dayExpenses}
            financials={financials}
            categoryMovements={categoryMovements}
            paymentInvoices={paymentInvoices}
            onClose={closeDrill}
            onExportDay={handleExportDay}
            onExportCategory={handleExportCategory}
            onExportPayment={handleExportPayment}
            onPrint={handlePrint}
            drillLoading={drillLoading}
            drillError={drillError}
            onRetryDrill={retryDrill}
            dayInvoicesTotal={dayInvoicesTotal}
            dayExpensesTotal={dayExpensesTotal}
            categoryTotal={categoryTotal}
            paymentTotal={paymentTotal}
            hasMore={hasMoreDrill}
            loadingMore={drillLoadingMore}
            onLoadMore={loadMoreDrill}
          />
        </DialogContent>
      </Dialog>

      {/* Definitions live below the fold: trust sits next to the numbers
          without pushing the trend chart out of the first screen. */}
      <details className="group rounded-2xl border border-line bg-raised px-4 py-3 shadow-soft print:hidden">
        <summary className="flex min-h-9 cursor-pointer list-none items-center gap-2 text-label-sm font-bold text-content-secondary [&::-webkit-details-marker]:hidden">
          <Info size={15} className="text-accent" aria-hidden />
          {t("finRep.defs.title")}
        </summary>
        <dl className="mt-3 grid gap-3 text-label-sm leading-relaxed text-content-secondary md:grid-cols-2">
          <div>
            <dt className="font-bold text-content">{t("finFeat.kpi.netRevenue")}</dt>
            <dd className="mt-1">{t("finRep.defs.netRevenue")}</dd>
          </div>
          <div>
            <dt className="font-bold text-content">{t("finFeat.cashflow.collected")}</dt>
            <dd className="mt-1">{t("finRep.defs.collected")}</dd>
          </div>
          <div>
            <dt className="font-bold text-content">{t("finFeat.kpi.expenses")}</dt>
            <dd className="mt-1">{t("finRep.defs.expenses")}</dd>
          </div>
          <div>
            <dt className="font-bold text-content">{t("finFeat.kpi.margin")}</dt>
            <dd className="mt-1">{t("finRep.defs.margin")}</dd>
          </div>
        </dl>
      </details>

      {/* Status footer — announced, not color-only */}
      <div className="flex flex-col items-center justify-center gap-2 border-t border-line pt-5 pb-1 text-center" role="status" aria-live="polite">
        <span className="text-label-sm font-medium text-content-secondary">
          {t("finRep.status.lastAudit", { time: lastUpdated.toLocaleString(locale, { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: true }), from: fromDate, to: toDate })}
          {financials.prevRange && t("finRep.status.compare", { from: financials.prevRange.from, to: financials.prevRange.to })}
        </span>
        {financials.truncated && (
          <Badge variant="outline" className="gap-1.5 border-warning-line bg-warning-bg text-label-sm font-semibold text-warning-content">
            <AlertTriangle size={12} /> {t("finRep.status.truncated", { count: financials.invoiceCount, total: financials.totalInvoices })}
          </Badge>
        )}
        {refreshing && <span className="text-label-sm font-medium text-accent">{t("finRep.status.refreshing")}</span>}
        {autoRefresh && <span className="text-label-sm font-medium text-success">{t("finRep.status.autoOn")}</span>}
      </div>
    </div>
  );
}
