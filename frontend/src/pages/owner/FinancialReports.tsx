import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router-dom";
import {
  Activity,
  AlertTriangle,
  BellRing,
  Calendar,
  Download,
  Info,
  LayoutGrid,
  RefreshCw,
  Wallet,
  Zap,
} from "lucide-react";

import { EmptyState } from "@/components/shared/EmptyState";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ChartCard } from "@/components/shared/DisplayComponents";
import { ContentPanel, SkeletonCard } from "@/components/shared/PremiumUI";

import {
  AnomalyAlerts,
  CashflowTab,
  CHART_COLORS,
  DrilldownPanel,
  FilterBar,
  ForecastTab,
  KpiRow,
  MonthlyTargetProgress,
  OverviewTrend,
  REPORT_EXPORTS,
  SavedViewsBar,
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

import { cn, formatCurrency } from "@/lib/core/utils";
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

          <ContentPanel
            title={
              <span className="flex items-center gap-2"><Calendar size={16} className="text-accent" /> {t("finRep.topDaysTitle")}</span>
            }
            subtitle={t("finRep.topDaysSubtitle")}
          >
            {!topDays.length || !hasData ? (
              <div className="flex flex-col items-center gap-2 py-10 text-center">
                <Calendar size={26} className="text-content-secondary" />
                <p className="text-sm font-semibold text-content">{t("finRep.topDaysEmptyTitle")}</p>
                <p className="text-xs font-medium text-content-secondary">{t("finRep.topDaysEmptyHint")}</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                {topDays.map((d, i) => (
                  <button
                    key={d.isBucket && d.rangeEnd ? `${d.date}_${d.rangeEnd}` : d.date}
                    type="button"
                    onClick={() => { setSelectedExpenseCategory(null); setSelectedPayment(null); setSelectedDay(d); }}
                    className="focus-ring flex w-full items-center gap-3 rounded-2xl border border-line bg-sunken/50 p-3 text-start transition-colors duration-base hover:border-line-strong hover:bg-sunken"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-raised text-sm font-semibold text-content shadow-soft tabular-nums" aria-hidden>{i + 1}</span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 text-xs font-semibold tabular-nums text-content">
                          {t("finRep.rangeBucket", { from: d.date, to: d.rangeEnd })}
                          {anomalyDates.has(d.date) && (
                            <span title={t("finRep.anomalyDayTitle")}><AlertTriangle size={12} className="text-warning" /></span>
                          )}
                        </span>
                        <span className={cn("shrink-0 text-xs font-semibold tabular-nums", d.net >= 0 ? "text-success" : "text-danger")}>{formatCurrency(d.net)}</span>
                      </span>
                      <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-line">
                        <span
                          className={cn("block h-full rounded-full", d.net >= 0 ? "bg-success" : "bg-danger")}
                          style={{ width: `${Math.max(4, (Math.abs(d.net) / Math.abs(maxDayNet)) * 100)}%` }}
                        />
                      </span>
                      <span className="mt-1 block truncate text-label-sm font-medium tabular-nums text-content-secondary">{t("finRep.dayLine", { rev: formatCurrency(d.rev), exp: formatCurrency(d.exp) })}</span>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </ContentPanel>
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
          <ChartCard
            title={t("finRep.expensesTab.title")}
            subtitle={t("finRep.expensesTab.subtitle")}
            data={financials.expenseCategories}
            height={280}
            emptyTitle={t("finRep.expensesTab.emptyTitle")}
            emptyHint={t("finRep.expensesTab.emptyHint")}
            className="overflow-hidden"
            badge={topExpense ? <Badge className="shrink-0">{formatCurrency(topExpense.value)}</Badge> : undefined}
          >
            <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
              {financials.expenseCategories.slice(0, 6).map((c, i) => {
                const pct = financials.expenses > 0 ? (c.value / financials.expenses) * 100 : 0;
                const active = selectedExpenseCategory?.name === c.name;
                return (
                  <button
                    key={`${c.name}-${i}`}
                    type="button"
                    onClick={() => { setSelectedDay(null); setSelectedPayment(null); setSelectedExpenseCategory(active ? null : c); }}
                    aria-pressed={active}
                    className={cn(
                      "focus-ring space-y-1.5 rounded-xl border p-3 text-start transition-colors duration-base",
                      active ? "border-accent bg-accent/5" : "border-line hover:border-line-strong hover:bg-sunken/50",
                    )}
                  >
                    <span className="flex items-center justify-between gap-3">
                      <span className="truncate text-xs font-semibold text-content">{c.name}</span>
                      <span className="shrink-0 text-xs font-semibold tabular-nums text-content">{formatCurrency(c.value)} • {pct.toFixed(0)}%</span>
                    </span>
                    <span className="block h-2 overflow-hidden rounded-full bg-sunken">
                      <span
                        className="block h-full rounded-full transition-all duration-base"
                        style={{ width: `${Math.max(4, Math.min(100, pct))}%`, backgroundColor: CHART_COLORS[i % CHART_COLORS.length] }}
                      />
                    </span>
                  </button>
                );
              })}
            </div>
          </ChartCard>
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
          {canEditTarget && (
            <ContentPanel
              title={<span className="flex items-center gap-2"><BellRing size={16} className="text-info" /> {t("finRep.sched.title")}</span>}
              subtitle={t("finRep.sched.subtitle")}
              className="print:hidden"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="max-w-xl text-xs font-bold leading-relaxed text-content-secondary">
                  {t("finRep.sched.movedDesc")}
                </p>
                <Button asChild className="h-11 gap-2 rounded-xl text-xs font-semibold">
                  <Link to="/owner/reports#report-schedules">
                    <BellRing size={15} /> {t("finRep.sched.movedCta")}
                  </Link>
                </Button>
              </div>
            </ContentPanel>
          )}

          <ContentPanel
            title={<span className="flex items-center gap-2"><LayoutGrid size={16} className="text-accent" /> {t("finRep.exports.title")}</span>}
            subtitle={t("finRep.exports.subtitle", { from: fromDate, to: toDate })}
            className="print:hidden"
          >
            {!hasData && (
              <p className="mb-4 rounded-xl border border-dashed border-line bg-sunken/60 px-3 py-2 text-label-sm font-medium text-content-secondary">{t("finRep.exports.emptyNote")}</p>
            )}

            <div className="mb-5 flex flex-col items-start justify-between gap-3 rounded-2xl border border-accent/25 bg-accent-soft/40 p-4 sm:flex-row sm:items-center">
              <div className="min-w-0">
                <p className="text-sm font-bold text-content">{t("finRep.exports.bundleTitle")}</p>
                <p className="mt-1 text-xs font-medium leading-relaxed text-content-secondary">{t("finRep.exports.bundleDesc")}</p>
              </div>
              <Button
                onClick={() => void handleExportBundle()}
                loading={exporting === "/exports/reports/bundle/zip"}
                disabled={exporting !== null || !hasData}
                title={!hasData ? t("finRep.exports.noDataTitle") : t("finRep.exports.bundleCta")}
                className="min-h-11 shrink-0 gap-2 rounded-xl px-4 text-xs font-bold"
              >
                <Download size={16} /> {t("finRep.exports.bundleCta")}
              </Button>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {REPORT_EXPORTS.map((item) => (
                <div key={item.endpoint} className="group flex flex-col gap-4 rounded-2xl border border-line bg-raised p-5 shadow-soft transition-all duration-base hover:shadow-elev2">
                  <div className="flex items-start justify-between gap-3">
                    <span className={cn("flex h-12 w-12 items-center justify-center rounded-2xl transition-transform duration-base", item.color)}>
                      <item.icon size={24} />
                    </span>
                    <Badge variant="outline" className="text-label-sm font-semibold">{t(item.format)}</Badge>
                  </div>
                  <div>
                    <h3 className="mb-1.5 text-base font-semibold text-content">{t(item.title)}</h3>
                    <p className="mb-2.5 text-xs font-medium leading-relaxed text-content-secondary">{t(item.desc)}</p>
                    <div className="flex items-start gap-2 rounded-xl border border-dashed border-line bg-sunken/60 p-2.5">
                      <Info size={14} className="mt-0.5 shrink-0 text-accent" />
                      <p className="text-label-sm font-medium leading-relaxed text-content-secondary">{t(item.details)}</p>
                    </div>
                  </div>
                  <Button
                    onClick={() => handleExport(item.endpoint, item.file, item.type)}
                    loading={exporting === item.endpoint}
                    disabled={exporting !== null || !hasData}
                    title={!hasData ? t("finRep.exports.noDataTitle") : t("finRep.exports.exportNow")}
                    className="mt-auto h-11 w-full gap-2 rounded-xl text-xs font-semibold"
                  >
                    <Download size={16} /> {t("finRep.exports.exportNow")}
                  </Button>
                </div>
              ))}
            </div>
          </ContentPanel>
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
