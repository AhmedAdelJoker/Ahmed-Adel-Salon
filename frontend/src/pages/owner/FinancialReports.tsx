import { useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Activity,
  AlertTriangle,
  BellRing,
  Calculator,
  Calendar,
  ChevronDown,
  CreditCard,
  Download,
  FileDown,
  Info,
  LayoutGrid,
  Play,
  Receipt,
  RefreshCw,
  Trash2,
  Wallet,
  Zap,
} from "lucide-react";

import { EmptyState } from "@/components/shared/EmptyState";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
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
  printFinancialReport,
  useFinancialReports,
} from "@/features/financial-reports";
import { FinancialHero } from "@/features/reports";

import { staticURL } from "@/services/api";
import { cn, formatCurrency, formatNumber } from "@/lib/core/utils";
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
    schedules,
    schedLoading,
    schedBusyId,
    schedFreq,
    setSchedFreq,
    schedChannel,
    setSchedChannel,
    schedPhone,
    setSchedPhone,
    canEditTarget,
    hasData,
    paymentsWithPct,
    topPayment,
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
    anomalies,
    anomalyDates,
    paymentInvoices,
    categoryMovements,
    forecast,
    aiInsights,
    fetchFinancials,
    fetchSixMonths,
    applyPreset,
    handleCreateSchedule,
    handleToggleSchedule,
    handleDeleteSchedule,
    handleRunScheduleNow,
    handleSaveTarget,
    handleExport,
    handleExportDay,
    handleExportCategory,
    handleExportPayment,
  } = useFinancialReports();

  const [activeTab, setActiveTab] = useState("overview");
  const [showPrev, setShowPrev] = useState(false);
  const [showQuick, setShowQuick] = useState(true);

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

  const handleExportAll = useCallback(async () => {
    if (!hasData) return;
    for (const item of REPORT_EXPORTS) {
      await handleExport(item.endpoint, item.file, item.type);
    }
  }, [hasData, handleExport]);

  const handleInspectAnomalyDay = (date: string) => {
    const trend = financials.dailyTrends.find((d) => d.date === date);
    if (trend) {
      setSelectedExpenseCategory(null);
      setSelectedPayment(null);
      setSelectedDay(trend);
    }
  };

  const quickMetrics = useMemo(
    () => [
      { icon: Receipt, key: "invoices", label: t("finRep.quick.invoices"), value: formatNumber(financials.invoiceCount), onClick: undefined as undefined | (() => void) },
      { icon: Calculator, key: "avgTicket", label: t("finRep.quick.avgTicket"), value: formatCurrency(financials.avgTicket), onClick: undefined as undefined | (() => void) },
      {
        icon: CreditCard,
        key: "topPayment",
        label: t("finRep.quick.topPayment"),
        value: topPayment ? topPayment.label : "—",
        onClick: topPayment ? () => { setSelectedDay(null); setSelectedExpenseCategory(null); setSelectedPayment(topPayment); } : undefined,
      },
      {
        icon: Activity,
        key: "bestDay",
        label: t("finRep.quick.bestDay"),
        value: financials.bestDay ? formatCurrency(financials.bestDay.net) : "—",
        onClick: financials.bestDay ? () => { setSelectedExpenseCategory(null); setSelectedPayment(null); setSelectedDay(financials.bestDay ?? null); } : undefined,
      },
    ],
    [t, financials.invoiceCount, financials.avgTicket, financials.bestDay, topPayment, setSelectedDay, setSelectedExpenseCategory, setSelectedPayment],
  );

  /* ── Loading ──────────────────────────────────────────────── */
  if (loading && !hasLoaded) {
    return (
      <div className="erp-page-container pb-16">
        <div className="flex flex-col items-center gap-4 py-16 text-center">
          <span className="h-9 w-9 animate-pulse rounded-xl bg-accent/15" aria-hidden />
          <p className="text-label-sm font-medium text-content-secondary" role="status" aria-live="polite">{t("finRep.loading")}</p>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4" data-stats-grid="true">
          <SkeletonCard variant="stats" />
          <SkeletonCard variant="stats" />
          <SkeletonCard variant="stats" />
          <SkeletonCard variant="stats" />
        </div>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <SkeletonCard variant="chart" className="lg:col-span-2" height={320} />
          <SkeletonCard variant="chart" height={320} />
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

  /* ── Content ──────────────────────────────────────────────── */
  return (
    <div className="erp-page-container pb-16">
      {/* Toolbar band — period context + primary actions (not a duplicate title) */}
      <FinancialHero
        revenue={financials.revenue}
        net={financials.netProfit}
        expenses={financials.expenses}
        marginPct={financials.margin}
        growthRevenue={financials.growth.revenue}
        growthNet={financials.growth.net}
        growthExpenses={financials.growth.expenses}
        isFetching={refreshing}
        onRefresh={() => fetchFinancials()}
        onPrint={handlePrint}
        onExportAll={handleExportAll}
        onTarget={() => setEditingTarget(true)}
        rangeLabel={`${fromDate} — ${toDate}`}
        compareLabel={financials.prevRange ? `${financials.prevRange.from} — ${financials.prevRange.to}` : undefined}
      />

      {/* KPI band */}
      <KpiRow financials={financials} />

      {/* Quick metrics — collapsible; a plain band, not a card inside a card */}
      <section className="space-y-3">
        <button
          type="button"
          onClick={() => setShowQuick((v) => !v)}
          aria-expanded={showQuick}
          className="focus-ring flex w-full items-center justify-between gap-2 rounded-xl px-1 py-1"
        >
          <span className="text-label-sm font-semibold text-content-secondary">{t("finRep.quickPanelTitle")}</span>
          <ChevronDown size={16} className={cn("text-content-secondary transition-transform duration-base", showQuick && "rotate-180")} aria-hidden />
        </button>

        {showQuick && (
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {quickMetrics.map((m) => (
              <button
                key={m.key}
                type="button"
                onClick={m.onClick}
                disabled={!m.onClick}
                className={cn(
                  "focus-ring flex min-w-0 items-center gap-3 rounded-2xl border border-line bg-raised p-3 text-start shadow-soft transition-colors duration-base",
                  m.onClick ? "cursor-pointer hover:border-line-strong" : "cursor-default",
                )}
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sunken text-accent" aria-hidden>
                  <m.icon size={18} />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-label-sm font-medium text-content-secondary">{m.label}</span>
                  <span className="block truncate text-sm font-semibold tabular-nums text-content" title={m.value}>{m.value}</span>
                </span>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Main tabs — full width. Sticky stack keeps period filters + tabs reachable. */}
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <div className="sticky top-0 z-20 space-y-3 rounded-2xl bg-canvas/90 pb-3 pt-1 backdrop-blur-xl print:hidden">
          {/* Sticky period filters */}
          <FilterBar
            fromDate={fromDate}
            toDate={toDate}
            preset={preset}
            lastUpdated={lastUpdated}
            prevRange={financials.prevRange}
            autoRefresh={autoRefresh}
            setFromDate={setFromDate}
            setToDate={setToDate}
            setAutoRefresh={setAutoRefresh}
            applyPreset={applyPreset}
          />

          <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1.5 rounded-2xl border border-line bg-raised p-1.5 shadow-soft">
            <TabsTrigger value="overview" className="gap-1.5 text-xs font-semibold"><LayoutGrid size={14} /> {t("finRep.tabs.overview")}</TabsTrigger>
            <TabsTrigger value="cashflow" className="gap-1.5 text-xs font-semibold"><Activity size={14} /> {t("finRep.tabs.cashflow")}</TabsTrigger>
            <TabsTrigger value="expenses" className="gap-1.5 text-xs font-semibold"><Wallet size={14} /> {t("finRep.tabs.expenses")}</TabsTrigger>
            <TabsTrigger value="forecast" className="gap-1.5 text-xs font-semibold"><Zap size={14} /> {t("finRep.tabs.forecast")}</TabsTrigger>
            <TabsTrigger value="reports" className="gap-1.5 text-xs font-semibold"><BellRing size={14} /> {t("finRep.tabs.reports")}</TabsTrigger>
          </TabsList>
        </div>

        {/* ── Overview ─────────────────────────────── */}
        <TabsContent value="overview" className="mt-4 space-y-6">
          <OverviewTrend trends={financials.dailyTrends} previousTrends={financials.prevDailyTrends} />

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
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
              onCancelEditTarget={() => { setEditingTarget(false); setTargetDraft(String(Math.round(monthlyTarget))); }}
              onSaveTarget={handleSaveTarget}
            />

            <AnomalyAlerts anomalies={anomalies} onInspectDay={handleInspectAnomalyDay} />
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
              <div className="space-y-4">
                <div className="flex flex-wrap items-end gap-2 rounded-2xl border border-dashed border-line bg-sunken/60 p-3">
                  <label className="flex min-w-32 flex-1 flex-col gap-1 text-label-sm font-semibold text-content-secondary sm:flex-none">
                    {t("finRep.sched.frequency")}
                    <Select value={schedFreq} onValueChange={setSchedFreq}>
                      <SelectTrigger className="h-10 rounded-xl text-xs font-semibold"><SelectValue placeholder={t("finRep.sched.freqPlaceholder")} /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="daily">{t("finRep.sched.freqDaily")}</SelectItem>
                        <SelectItem value="weekly">{t("finRep.sched.freqWeekly")}</SelectItem>
                        <SelectItem value="monthly">{t("finRep.sched.freqMonthly")}</SelectItem>
                      </SelectContent>
                    </Select>
                  </label>

                  <label className="flex min-w-36 flex-1 flex-col gap-1 text-label-sm font-semibold text-content-secondary sm:flex-none">
                    {t("finRep.sched.channel")}
                    <Select value={schedChannel} onValueChange={setSchedChannel}>
                      <SelectTrigger className="h-10 rounded-xl text-xs font-semibold"><SelectValue placeholder={t("finRep.sched.channelPlaceholder")} /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="notification">{t("finRep.sched.channelNotification")}</SelectItem>
                        <SelectItem value="whatsapp">{t("finRep.sched.channelWhatsapp")}</SelectItem>
                        <SelectItem value="both">{t("finRep.sched.channelBoth")}</SelectItem>
                      </SelectContent>
                    </Select>
                  </label>

                  {(schedChannel === "whatsapp" || schedChannel === "both") && (
                    <label className="flex min-w-40 flex-1 flex-col gap-1 text-label-sm font-semibold text-content-secondary sm:flex-none">
                      {t("finRep.sched.phoneLabel")}
                      <input
                        value={schedPhone}
                        onChange={(e) => setSchedPhone(e.target.value)}
                        placeholder={t("finRep.sched.phonePlaceholder")}
                        dir="ltr"
                        className="focus-ring h-10 rounded-xl border border-line bg-raised px-3 text-label-sm font-semibold tabular-nums text-content outline-none"
                      />
                    </label>
                  )}

                  <Button onClick={handleCreateSchedule} loading={schedBusyId === "new"} disabled={schedBusyId !== null} className="h-10 gap-2 text-xs font-semibold">
                    <BellRing size={15} /> {t("finRep.sched.create")}
                  </Button>
                </div>

                {schedLoading ? (
                  <p className="py-6 text-center text-label-sm font-medium text-content-secondary" role="status" aria-live="polite">{t("finRep.sched.loading")}</p>
                ) : schedules.length === 0 ? (
                  <div className="flex flex-col items-center gap-2 py-6 text-center">
                    <BellRing size={24} className="text-content-secondary" />
                    <p className="text-sm font-semibold text-content">{t("finRep.sched.emptyTitle")}</p>
                    <p className="text-xs font-medium text-content-secondary">{t("finRep.sched.emptyHint")}</p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {schedules.map((s) => (
                      <div
                        key={s.id}
                        className={cn(
                          "flex flex-col gap-3 rounded-xl border p-3 sm:flex-row sm:items-center sm:justify-between",
                          s.is_active ? "border-line bg-raised" : "border-line bg-sunken opacity-70",
                        )}
                      >
                        <div className="min-w-0">
                          <p className="truncate text-xs font-semibold text-content">
                            {s.name} • {t("finRep.sched." + (s.frequency === "daily" ? "freqDaily" : s.frequency === "weekly" ? "freqWeekly" : "freqMonthly"))} •{" "}
                            {t("finRep.sched." + (s.channel === "notification" ? "channelNotification" : s.channel === "whatsapp" ? "channelWhatsapp" : "channelBothShort"))}
                          </p>
                          <p className="mt-1 text-label-sm font-medium tabular-nums text-content-secondary">
                            {s.last_run_at
                              ? t("finRep.sched.lastRun", { time: s.last_run_at.slice(0, 16).replace("T", " "), status: t("finRep.sched." + (s.last_status === "ok" ? "statusOk" : "statusFailed")) })
                              : t("finRep.sched.notRun")}
                            {s.next_run_at ? t("finRep.sched.nextRun", { time: s.next_run_at.slice(0, 16).replace("T", " ") }) : ""}
                          </p>
                          {s.last_summary && <p className="mt-1 line-clamp-2 text-label-sm font-medium leading-relaxed text-content-secondary">{s.last_summary}</p>}
                          {s.last_pdf_url && (
                            <a
                              href={`${staticURL}${s.last_pdf_url}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="focus-ring mt-1.5 inline-flex items-center gap-1.5 rounded-lg border border-line bg-sunken/60 px-2.5 py-1 text-label-sm font-semibold text-accent hover:underline"
                            >
                              <FileDown size={12} /> {t("finRep.sched.downloadPdf")}
                            </a>
                          )}
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                          <label className="flex items-center gap-2 text-label-sm font-semibold text-content-secondary">
                            <Switch checked={s.is_active} onCheckedChange={() => handleToggleSchedule(s)} aria-label={t("finRep.sched.toggleAria")} />
                            {t("finRep.sched." + (s.is_active ? "activeOn" : "activeOff"))}
                          </label>
                          <Button size="sm" variant="outline" onClick={() => handleRunScheduleNow(s)} loading={schedBusyId === s.id} disabled={schedBusyId !== null} className="gap-1.5 text-label-sm font-semibold" title={t("finRep.sched.runNowTitle")}>
                            <Play size={13} /> {t("finRep.sched.runNow")}
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => handleDeleteSchedule(s)} disabled={schedBusyId !== null} className="gap-1.5 text-label-sm font-semibold text-danger" aria-label={t("finRep.sched.deleteAria")}>
                            <Trash2 size={13} />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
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

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {REPORT_EXPORTS.map((item) => (
                <div key={item.endpoint} className="group flex flex-col gap-4 rounded-2xl border border-line bg-raised p-5 shadow-soft transition-all duration-base hover:shadow-elev2">
                  <div className="flex items-start justify-between gap-3">
                    <span className={cn("flex h-12 w-12 items-center justify-center rounded-2xl transition-transform duration-base", item.color)}>
                      <item.icon size={24} />
                    </span>
                    <Badge variant="outline" className="text-label-sm font-semibold">{item.format}</Badge>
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
          />
        </DialogContent>
      </Dialog>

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
