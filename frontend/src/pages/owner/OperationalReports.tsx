import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  BarChart3,
  Calendar,
  Clock,
  Command,
  History,
  Receipt,
  RefreshCw,
  Repeat,
  Scissors,
  TrendingUp,
  Users,
  Wallet,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { useNavigate, useSearchParams } from "react-router-dom";

import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/shared/EmptyState";
import { SkeletonCard } from "@/components/shared/PremiumUI";

import { cn, formatCurrency, formatNumber } from "@/lib/core/utils";
import { ReportSchedulesPanel } from "@/features/report-schedules";

import {
  CashflowChart,
  CohortRetentionPanel,
  DayInvoicesDialog,
  DataQualityStrip,
  DemandByHour,
  DemandHeatmapPanel,
  LedgerTable,
  MixDonut,
  OpEmpty,
  OpHeader,
  OpKpiCell,
  OperationalInsights,
  OpOnboarding,
  OpPanel,
  OpSummaryBar,
  OpTruncationNotice,
  RankList,
  ReportsExportMenu,
  RevenueBridge,
  ServiceRanking,
  StaffPerformanceTable,
  appointmentStatusKey,
  longDayLabel,
  isDayKey,
  isOpTabId,
  printOperationalReport,
  readOperationalUrl,
  useOperationalReports,
  writeOperationalUrl,
  SavedViewsMenu,
  type OperationalUrlState,
  type OpSummaryMetric,
  type OpTabId,
  type ReportsViewPayload,
} from "@/features/operational-reports";


/**
 * `/owner/reports` — the modern operational cockpit.
 *
 * Layout: sticky-free header band (scope, status, quick range, actions) →
 * executive summary strip → sticky tab bar → four tabs. The data layer and
 * the per-panel semantics are unchanged from Phase 1+2; the presentation is
 * reworked so the page reads like a dashboard, not a worksheet.
 */

/** The three report surfaces, unified under /owner/reports (Phase 1). */
const EmployeeReportsPage = lazy(() => import("@/pages/owner/EmployeeReports"));
const DailySummaryPage = lazy(() => import("@/pages/owner/DailySummaryReport"));

type ReportsView = "overview" | "employees" | "daily";

const VIEWS: Array<{ id: ReportsView; label: string; icon: typeof Activity }> = [
  { id: "overview", label: "opRep.views.overview", icon: BarChart3 },
  { id: "employees", label: "opRep.views.employees", icon: Users },
  { id: "daily", label: "opRep.views.daily", icon: Calendar },
];

const TABS: Array<{ id: OpTabId; label: string; icon: typeof Activity }> = [
  { id: "overview", label: "opRep.tabs.overview", icon: TrendingUp },
  { id: "performance", label: "opRep.tabs.performance", icon: Users },
  { id: "operations", label: "opRep.tabs.operations", icon: Activity },
  { id: "ledger", label: "opRep.tabs.ledger", icon: History },
  { id: "customers", label: "opRep.tabs.customers", icon: Repeat },
];

function lastDays<Row>(rows: Row[], pick: (row: Row) => number) {
  return rows.slice(-7).map(pick);
}

export default function OperationalReports() {
  const { t, i18n } = useTranslation("owner");
  const dir = i18n.dir() as "rtl" | "ltr";

  // Unified reports hub: ?view=overview|employees|daily replaces the old
  // standalone /owner/employee-reports and /owner/daily-summary pages
  // (both now redirect here). The view lives in the URL so a link pasted
  // to a colleague opens exactly the surface that was on screen.
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const [drillDate, setDrillDate] = useState<string | null>(null);
  const viewParam = searchParams.get("view");
  const view: ReportsView =
    viewParam === "employees" || viewParam === "daily" ? viewParam : "overview";
  const setView = useCallback(
    (next: ReportsView) => {
      const params = new URLSearchParams(searchParams);
      if (next === "overview") params.delete("view");
      else params.set("view", next);
      setSearchParams(params, { replace: true });
    },
    [searchParams, setSearchParams],
  );

  // Range/preset/tab live in the URL too: a refresh, a Back press or a
  // pasted link reopens exactly the report that was on screen. The hook is
  // router-free; it reports changes and this page writes them (defaults are
  // omitted so the canonical URL stays short).
  const urlState = useMemo(() => readOperationalUrl(searchParams), [searchParams]);
  const syncUrl = useCallback(
    (state: OperationalUrlState) => {
      const next = writeOperationalUrl(searchParams, state);
      if (next.toString() !== searchParams.toString()) {
        setSearchParams(next, { replace: true });
      }
    },
    [searchParams, setSearchParams],
  );

  const {
    activeTab,
    setActiveTab,
    preset,
    applyPreset,
    range,
    setFrom,
    setTo,
    compareRange,
    loading,
    refreshing,
    hasLoaded,
    loadError,
    autoRefresh,
    setAutoRefresh,
    lastUpdated,
    cash,
    previousCash,
    invoices,
    previousInvoices,
    appointments,
    failures,
    previousFailures,
    deltas,
    accrualProfit,
    refresh,
    exportLedgerCsv,
    exportPerformanceCsv,
    ledgerRows,
    ledgerTotal,
    ledgerVoidedCount,
    ledgerVoidedValue,
    ledgerLoading,
    ledgerPage,
    setLedgerPage,
    ledgerPageSize,
    setLedgerPageSize,
    ledgerQuery,
    setLedgerQuery,
    ledgerDirection,
    setLedgerDirection,
    target,
    rangeLabel,
  } = useOperationalReports({
    enabled: view === "overview",
    initialState: urlState,
    onStateChange: syncUrl,
  });

  const applySavedView = useCallback(
    (payload: ReportsViewPayload) => {
      // Legacy rows written before server-side payload validation can hold
      // anything; a bad tab or range must never blank the page on apply.
      if (isDayKey(payload.range?.to)) setTo(payload.range.to);
      if (isDayKey(payload.range?.from)) setFrom(payload.range.from);
      if (isOpTabId(payload.tab)) setActiveTab(payload.tab);
      setView(
        payload.view === "employees" || payload.view === "daily" ? payload.view : "overview",
      );
    },
    [setActiveTab, setFrom, setTo, setView],
  );

  const locale = i18n.resolvedLanguage || i18n.language || "ar";
  const numberLocale = locale.startsWith("ar") ? "ar-EG-u-nu-latn" : locale;

  const lastUpdatedLabel = useMemo(
    () =>
      t("opRep.filters.lastUpdated", {
        time: lastUpdated.toLocaleString(numberLocale, {
          day: "2-digit",
          month: "short",
          hour: "2-digit",
          minute: "2-digit",
          hour12: true,
        }),
      }),
    [lastUpdated, numberLocale, t],
  );

  const compareLabel = useMemo(
    () => `${longDayLabel(compareRange.from)} — ${longDayLabel(compareRange.to)}`,
    [compareRange.from, compareRange.to],
  );

  const peakHour = useMemo(() => {
    let bestHour: string | null = null;
    let bestCount = -1;
    appointments.byHour.forEach((row) => {
      if (row.count > bestCount) {
        bestCount = row.count;
        bestHour = row.hour;
      }
    });
    return bestCount > 0 ? bestHour : null;
  }, [appointments.byHour]);

  const staffRevenue = useMemo(
    () => invoices.staffRanking.reduce((sum, staff) => sum + staff.revenue, 0),
    [invoices.staffRanking],
  );

  const mostExecuted = useMemo(
    () => [...invoices.serviceRanking].sort((a, b) => b.count - a.count).slice(0, 8),
    [invoices.serviceRanking],
  );
  const highestRevenue = useMemo(
    () => [...invoices.serviceRanking].sort((a, b) => b.revenue - a.revenue).slice(0, 8),
    [invoices.serviceRanking],
  );

  const accrualSeries = useMemo(
    () => invoices.timeline.map((day, index) => day.revenue - (cash.timeline[index]?.expenses ?? 0)),
    [invoices.timeline, cash.timeline],
  );

  const metrics = useMemo<OpSummaryMetric[]>(
    () => [
      {
        icon: Wallet,
        label: t("opRep.stats.income"),
        value: failures.cash ? null : cash.income,
        delta: deltas.income,
        accent: "success",
        definition: t("opRep.definitions.cashIn"),
        series: lastDays(cash.timeline, (day) => day.income),
        tab: "ledger",
      },
      {
        icon: TrendingUp,
        label: t("opRep.stats.netProfit"),
        value: failures.cash ? null : cash.net,
        delta: deltas.net,
        accent: "accent",
        definition: t("opRep.definitions.cashNet"),
        series: lastDays(cash.timeline, (day) => day.net),
        tab: "ledger",
      },
      {
        icon: BarChart3,
        label: t("opRep.stats.revenue"),
        value: failures.invoices ? null : invoices.revenue,
        delta: deltas.revenue,
        accent: "accent",
        definition: t("opRep.definitions.netSales"),
        series: lastDays(invoices.timeline, (day) => day.revenue),
        tab: "performance",
      },
      {
        icon: TrendingUp,
        label: t("opRep.stats.accrualProfit"),
        value: accrualProfit,
        delta: deltas.accrualProfit,
        accent: "accent",
        definition: t("opRep.definitions.accrualProfit"),
        series: accrualSeries,
      },
      {
        icon: Clock,
        label: t("opRep.stats.completion"),
        value: failures.appointments ? null : appointments.completionPct,
        percent: true,
        accent: "success",
        definition: t("opRep.definitions.completion"),
        tab: "operations",
      },
    ],
    [
      failures,
      cash,
      invoices,
      appointments,
      deltas,
      accrualProfit,
      accrualSeries,
      t,
    ],
  );

  // A chart day opens its invoices drawer; the drawer can still narrow
  // the whole report to that single day on request.
  const handleDayDrill = useCallback((date: string) => {
    setDrillDate(date);
  }, []);

  const handlePrint = () => {
    printOperationalReport(t, {
      rangeLabel,
      compareLabel,
      generatedAt: new Date().toLocaleString(numberLocale, {
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
      }),
      cash,
      invoices,
      appointments,
      failures,
      locale,
      direction: dir,
    });
  };

  // The global command palette (Ctrl/Cmd+K) reaches print and the staff CSV
  // through this event: it cannot rebuild the print sheet or the CSV from
  // the URL alone, so the page keeps owning those two actions.
  const printRef = useRef(handlePrint);
  printRef.current = handlePrint;
  const exportCsvRef = useRef(exportPerformanceCsv);
  exportCsvRef.current = exportPerformanceCsv;
  useEffect(() => {
    const handler = (event: Event) => {
      const action = (event as CustomEvent<{ action?: string }>).detail?.action;
      if (action === "print") printRef.current();
      else if (action === "export-csv") exportCsvRef.current();
    };
    window.addEventListener("owner-reports-action", handler);
    return () => window.removeEventListener("owner-reports-action", handler);
  }, []);

  const handleTabKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      let next = index;
      if (event.key === "Home") next = 0;
      else if (event.key === "End") next = TABS.length - 1;
      else {
        const forward = event.key === "ArrowRight" ? dir === "ltr" : dir === "rtl";
        next = (index + (forward ? 1 : -1) + TABS.length) % TABS.length;
      }
      setActiveTab(TABS[next].id);
      document.getElementById(`oprep-tab-${TABS[next].id}`)?.focus();
    },
    [dir, setActiveTab],
  );

  if (view === "overview" && loading && !hasLoaded) {
    return (
      <div className="erp-page-container space-y-5 pb-16" dir={dir} aria-busy="true">
        <span className="sr-only" role="status">
          {t("opRep.loading")}
        </span>
        {/* Mirrors the real rhythm (view switcher → header → summary → tabs)
            so the page does not jump when the data lands. */}
        <div className="h-14 animate-pulse rounded-2xl border border-line bg-raised/60" />
        <div className="h-40 animate-pulse rounded-2xl border border-line bg-raised/60" />
        <div className="h-32 animate-pulse rounded-3xl border border-line bg-raised/60" />
        <div className="h-14 animate-pulse rounded-2xl border border-line bg-raised/60" />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <SkeletonCard variant="stats" />
          <SkeletonCard variant="stats" />
          <SkeletonCard variant="stats" />
          <SkeletonCard variant="stats" />
        </div>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <SkeletonCard variant="chart" className="lg:col-span-2" height={320} />
          <SkeletonCard variant="chart" height={320} />
        </div>
      </div>
    );
  }

  if (view === "overview" && loadError && !cash.timeline.length && !invoices.count) {
    return (
      <EmptyState
        variant="section"
        icon={RefreshCw}
        title={t("opRep.loadFailedTitle")}
        message={t("opRep.loadFailedMessage", { from: range.from, to: range.to })}
      />
    );
  }

  const busy = loading || refreshing;

  return (
    <div className="erp-page-container mx-auto max-w-7xl space-y-5 pb-16" dir={dir} aria-busy={busy}>
      <div
        className="flex flex-wrap items-center gap-1 rounded-2xl border border-line bg-raised p-1.5 shadow-soft print:hidden"
        role="group"
        aria-label={t("opRep.viewsAria")}
      >
        {VIEWS.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={view === item.id}
            onClick={() => setView(item.id)}
            className={cn(
              "flex h-11 items-center justify-center gap-2 rounded-2xl px-3 text-[11px] font-black transition-all sm:flex-none sm:px-4 sm:text-sm",
              view === item.id
                ? "bg-accent text-white shadow-md shadow-accent/20"
                : "text-content-secondary hover:bg-sunken/70 hover:text-content active:scale-[0.98]",
            )}
          >
            <item.icon size={17} aria-hidden="true" />
            {t(item.label)}
          </button>
        ))}
        <div className="ms-auto flex items-center gap-2 ps-2">
          <button
            type="button"
            onClick={() => window.dispatchEvent(new Event("open-command-palette"))}
            className="flex h-10 items-center gap-2 rounded-xl border border-line px-3 text-[11px] font-black text-content-secondary transition-colors hover:bg-sunken/70 hover:text-content"
          >
            <Command size={15} aria-hidden="true" />
            <span className="hidden sm:inline">{t("opRep.palette.button")}</span>
            <kbd
              dir="ltr"
              className="hidden rounded border border-line bg-sunken px-1.5 py-0.5 text-[11px] font-bold md:inline"
            >
              Ctrl K
            </kbd>
          </button>
          <SavedViewsMenu
            current={{ preset, range, view, tab: activeTab }}
            onApply={(payload) => applySavedView(payload as unknown as ReportsViewPayload)}
          />
        </div>
      </div>

      {view === "overview" ? (
        <>
      {/* Print always runs: failed sections render as em dashes on paper
          (per-section degradation), never a confident zero. */}
      <OpHeader
        rangeLabel={rangeLabel}
        compareLabel={compareLabel}
        lastUpdatedLabel={lastUpdatedLabel}
        preset={preset}
        applyPreset={applyPreset}
        range={range}
        setFrom={setFrom}
        setTo={setTo}
        autoRefresh={autoRefresh}
        setAutoRefresh={setAutoRefresh}
        refresh={refresh}
        onPrint={handlePrint}
        canPrint
        failures={failures}
      >
        <ReportsExportMenu
          range={range}
          csvDisabled={failures.invoices || !invoices.staffRanking.length}
          csvDisabledHint={failures.invoices ? t("opRep.sources.exportDisabled") : undefined}
          onExportCsv={() => exportPerformanceCsv()}
        />
      </OpHeader>

      {target?.inSingleMonth && target.pct !== null && (
        <section
          className="rounded-2xl border border-line bg-raised p-4 shadow-soft print:hidden"
          aria-label={t("opRep.target.title")}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[13px] font-black text-content">{t("opRep.target.title")}</h2>
            <span className="text-[11px] font-bold tabular-nums text-content-secondary">
              {t("opRep.target.progress", {
                pct: target.pct.toFixed(1),
                target: formatCurrency(target.monthlyTarget),
              })}
            </span>
          </div>
          <div
            className="relative mt-3 h-2 overflow-hidden rounded-full bg-sunken"
            role="progressbar"
            aria-valuenow={Math.round(Math.min(100, Math.max(0, target.pct)))}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={t("opRep.target.title")}
          >
            <div
              className={cn(
                "h-full rounded-full transition-all",
                target.paceDeltaPct !== null && target.paceDeltaPct < -10
                  ? "bg-warning"
                  : "bg-accent",
              )}
              style={{ width: `${Math.min(100, Math.max(0, target.pct))}%` }}
            />
          </div>
          <p className="mt-2 text-[11px] font-bold text-content-secondary">
            {target.expectedPct !== null &&
              `${t("opRep.target.expected", { pct: target.expectedPct.toFixed(1) })} • `}
            {target.paceDeltaPct === null
              ? ""
              : target.paceDeltaPct < -10
                ? t("opRep.target.behind", { delta: Math.abs(target.paceDeltaPct).toFixed(1) })
                : target.paceDeltaPct > 10
                  ? t("opRep.target.ahead", { delta: target.paceDeltaPct.toFixed(1) })
                  : t("opRep.target.onTrack")}
          </p>
        </section>
      )}

      <OpOnboarding metrics={metrics} />
      <OpSummaryBar
        title={t("opRep.summary.title")}
        subtitle={t("opRep.summary.subtitle")}
        metrics={metrics}
        onMetricClick={(metric) => {
          if (metric.tab) setActiveTab(metric.tab);
        }}
      />

      <DataQualityStrip />

      <div
        className="sticky top-2 z-10 flex items-center gap-1 overflow-x-auto rounded-2xl border border-line bg-raised/95 p-1.5 shadow-soft [scrollbar-width:none] print:static print:overflow-visible print:bg-raised print:shadow-soft [&::-webkit-scrollbar]:hidden sm:flex-wrap sm:overflow-visible"
        role="tablist"
        aria-label={t("opRep.tabsAria")}
      >
        {TABS.map((tab, index) => (
          <button
            key={tab.id}
            id={`oprep-tab-${tab.id}`}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            aria-controls={`oprep-panel-${tab.id}`}
            tabIndex={activeTab === tab.id ? 0 : -1}
            onClick={() => setActiveTab(tab.id)}
            onKeyDown={(event) => handleTabKeyDown(event, index)}
            className={cn(
              "flex h-12 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-2xl px-4 text-sm font-black transition-all sm:flex-none sm:px-5",
              activeTab === tab.id
                ? "bg-accent text-white shadow-md shadow-accent/20"
                : "text-content-secondary transition-colors hover:bg-sunken/70 hover:text-content active:scale-[0.98]",
            )}
          >
            <tab.icon size={18} aria-hidden="true" />
            {t(tab.label)}
          </button>
        ))}
      </div>

      {activeTab === "overview" && (
        <div role="tabpanel" id="oprep-panel-overview" aria-labelledby="oprep-tab-overview" tabIndex={0} className="space-y-5">
          <OperationalInsights
            cash={cash}
            invoices={invoices}
            appointments={appointments}
            deltas={deltas}
            failures={failures}
            onNavigateTab={setActiveTab}
            onDayDrill={handleDayDrill}
          />
          {/* The executive strip above already carries income, net profit,
              revenue, accrual profit and completion. Repeating them here
              pushed the charts two screens down, so this row only adds the
              four figures the strip does not show. */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <OpKpiCell
              label={t("opRep.stats.expenses")}
              onClick={() => setActiveTab("ledger")}
              value={failures.cash ? null : cash.expenses}
              delta={deltas.expenses}
              icon={Receipt}
              money
              invertDelta
              accent="danger"
              hint={failures.cash ? undefined : t("opRep.kpi.cashBasis")}
              definition={t("opRep.definitions.expenses")}
            />
            <OpKpiCell
              label={t("opRep.stats.invoices")}
              onClick={() => setActiveTab("performance")}
              value={failures.invoices ? null : invoices.count}
              delta={deltas.count}
              icon={Receipt}
              hint={failures.invoices ? undefined : t("opRep.kpi.invoicesHint", { avg: formatCurrency(invoices.avgTicket) })}
            />
            <OpKpiCell
              label={t("opRep.stats.customers")}
              onClick={() => setActiveTab("performance")}
              value={failures.invoices ? null : invoices.customers}
              delta={deltas.customers}
              icon={Users}
              hint={t("opRep.kpi.customersHint")}
            />
            <OpKpiCell
              label={t("opRep.stats.services")}
              onClick={() => setActiveTab("performance")}
              value={failures.invoices ? null : invoices.services}
              delta={deltas.services}
              icon={Scissors}
              hint={t("opRep.kpi.servicesHint")}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            <OpPanel
              className="xl:col-span-2"
              title={t("opRep.cashflow.title")}
              subtitle={t("opRep.cashflow.subtitle")}
              icon={TrendingUp}
              actions={
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge variant="outline" size="sm" className="gap-1.5 tracking-normal text-[11px]">
                    <span className="h-2 w-2 rounded-full bg-chart-3" />
                    {t("opRep.cashflow.income")}
                  </Badge>
                  <Badge variant="outline" size="sm" className="gap-1.5 tracking-normal text-[11px]">
                    <span className="h-2 w-2 rounded-full bg-chart-7" />
                    {t("opRep.cashflow.expenses")}
                  </Badge>
                  {!previousFailures.cash && (
                    <Badge variant="outline" size="sm" className="gap-1.5 tracking-normal text-[11px]">
                      <span className="h-2 w-2 rounded-full bg-chart-6" />
                      {t("opRep.cashflow.previousIncome")}
                    </Badge>
                  )}
                </div>
              }
              unavailable={failures.cash}
            >
              <CashflowChart
                current={cash.timeline}
                previous={previousCash.timeline}
                unavailable={failures.cash}
                previousUnavailable={previousFailures.cash}
                onDayClick={handleDayDrill}
              />
            </OpPanel>

            <OpPanel
              title={t("opRep.expenseChart.title")}
              subtitle={t("opRep.expenseChart.subtitle")}
              icon={Receipt}
              unavailable={failures.cash}
            >
              <MixDonut
                onSliceClick={() => setActiveTab("ledger")}
                items={cash.categories.filter((category) => category.value > 0)}
                total={cash.expenses}
                centerLabel={t("opRep.expenseChart.total")}
                emptyTitle={t("opRep.expenseChart.emptyTitle")}
                unavailable={failures.cash}
                otherLabel={t("opRep.types.other")}
                ariaLabel={t("opRep.charts.expenseAria")}
              />
            </OpPanel>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <OpPanel
              title={t("opRep.operations.title")}
              subtitle={t("opRep.operations.subtitle")}
              icon={Activity}
              unavailable={failures.appointments}
              actions={
                !failures.appointments ? (
                  <Badge variant="outline" size="sm" className="tracking-normal text-[11px]">
                    {t("opRep.operations.completion", { pct: appointments.completionPct.toFixed(1) })}
                  </Badge>
                ) : undefined
              }
            >
              {failures.appointments ? (
                <OpEmpty title={t("opRep.panel.unavailable")} />
              ) : (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <OpKpiCell
                    label={t("opRep.operations.booked")}
                    value={appointments.booked}
                    icon={Calendar}
                    hint={t("opRep.operations.bookedHint")}
                  />
                  <OpKpiCell
                    label={t("opRep.operations.completed")}
                    value={appointments.completed}
                    icon={Activity}
                    accent="success"
                    hint={t("opRep.operations.completedHint", { pct: appointments.completionPct.toFixed(1) })}
                  />
                  <OpKpiCell
                    label={t("opRep.operations.cancelled")}
                    value={appointments.cancelled}
                    icon={Clock}
                    accent="danger"
                    hint={t("opRep.operations.cancelledHint", { pct: appointments.cancelledPct.toFixed(1) })}
                  />
                  <OpKpiCell
                    label={t("opRep.operations.noShow")}
                    value={appointments.noShow}
                    icon={Users}
                    accent="warning"
                    hint={t("opRep.operations.noShowHint", { pct: appointments.noShowPct.toFixed(1) })}
                  />
                </div>
              )}
            </OpPanel>

            <OpPanel
              title={t("opRep.methods.title")}
              subtitle={t("opRep.methods.subtitle")}
              icon={Wallet}
              unavailable={failures.cash}
            >
              <MixDonut
                onSliceClick={() => setActiveTab("ledger")}
                items={cash.methods}
                total={failures.cash ? 0 : cash.income}
                centerLabel={t("opRep.methods.total")}
                emptyTitle={t("opRep.methods.emptyTitle")}
                unavailable={failures.cash}
                otherLabel={t("opRep.methods.other")}
                ariaLabel={t("opRep.charts.methodsAria")}
              />
            </OpPanel>
          </div>
        </div>
      )}

      {activeTab === "performance" && (
        <div role="tabpanel" id="oprep-panel-performance" aria-labelledby="oprep-tab-performance" tabIndex={0} className="space-y-5">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <OpKpiCell
              label={t("opRep.performance.totalSales")}
              value={failures.invoices ? null : invoices.revenue}
              delta={deltas.revenue}
              icon={TrendingUp}
              money
              accent="accent"
              hint={failures.invoices ? undefined : t("opRep.performance.totalSalesHint", { gross: formatCurrency(invoices.grossRevenue) })}
              definition={t("opRep.definitions.netSales")}
            />
            <OpKpiCell
              label={t("opRep.performance.totalServices")}
              value={failures.invoices ? null : invoices.services}
              delta={deltas.services}
              icon={Scissors}
              hint={t("opRep.performance.totalServicesHint")}
            />
            <OpKpiCell
              label={t("opRep.performance.products")}
              value={failures.invoices ? null : invoices.productCount}
              icon={Wallet}
              hint={failures.invoices ? undefined : t("opRep.performance.productsHint", { value: formatCurrency(invoices.productRevenue) })}
            />
            <OpKpiCell
              label={t("opRep.performance.staffCount")}
              value={failures.invoices ? null : invoices.staffRanking.length}
              icon={Users}
              hint={t("opRep.performance.staffCountHint")}
            />
            <OpKpiCell
              label={t("opRep.performance.avgTicket")}
              value={failures.invoices ? null : invoices.avgTicket}
              delta={deltas.avgTicket}
              icon={Receipt}
              money
            />
          </div>

          <RevenueBridge
            gross={invoices.grossRevenue}
            discount={invoices.discount}
            tax={invoices.tax}
            net={invoices.revenue}
            products={invoices.productRevenue}
            staff={staffRevenue}
            unattributed={invoices.unattributedRevenue}
            difference={invoices.bridgeDifference}
            unavailable={failures.invoices}
          />

          <OpPanel
            title={t("opRep.team.title")}
            subtitle={t("opRep.team.subtitle")}
            icon={Users}
            unavailable={failures.invoices}
          >
            <StaffPerformanceTable
              rows={invoices.staffRanking}
              unavailable={failures.invoices}
              onExport={exportPerformanceCsv}
              onRowClick={(staff) => {
                const params = new URLSearchParams(searchParams);
                if (staff.id != null) params.set("employee", String(staff.id));
                else params.delete("employee");
                params.set("view", "employees");
                setSearchParams(params, { replace: true });
              }}
            />
            <OpTruncationNotice rows={invoices.fetched} total={invoices.total} />
          </OpPanel>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <OpPanel
              title={t("opRep.services.title")}
              subtitle={t("opRep.services.subtitle")}
              icon={Scissors}
              unavailable={failures.invoices}
            >
              <ServiceRanking rows={mostExecuted} metric="count" unavailable={failures.invoices} emptyTitle={t("opRep.services.emptyTitle")} />
            </OpPanel>

            <OpPanel
              title={t("opRep.services.byRevenue")}
              subtitle={t("opRep.services.byRevenueHint")}
              icon={BarChart3}
              unavailable={failures.invoices}
            >
              <RankList
                rows={highestRevenue.map((service) => ({
                  name: service.name,
                  value: service.revenue,
                  trailing: formatCurrency(service.revenue),
                }))}
                unavailable={failures.invoices}
                emptyTitle={t("opRep.services.emptyTitle")}
              />
            </OpPanel>
          </div>
        </div>
      )}

      {activeTab === "operations" && (
        <div role="tabpanel" id="oprep-panel-operations" aria-labelledby="oprep-tab-operations" tabIndex={0} className="space-y-5">
          <OpPanel
            title={t("opRep.hourly.title")}
            subtitle={t("opRep.hourly.subtitle")}
            icon={Clock}
            unavailable={failures.appointments}
            actions={
              peakHour ? (
                <Badge variant="outline" size="sm" className="gap-1.5 tracking-normal text-[11px]">
                  <span className="h-2 w-2 rounded-full bg-chart-4" />
                  {t("opRep.hourly.peak", { hour: peakHour })}
                </Badge>
              ) : undefined
            }
          >
            <DemandByHour data={appointments.byHour} peakHour={peakHour} unavailable={failures.appointments} />
          </OpPanel>

          <DemandHeatmapPanel from={range.from} to={range.to} locale={locale} />

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <OpPanel
              title={t("opRep.revenueTrend.title")}
              subtitle={t("opRep.revenueTrend.subtitle")}
              icon={BarChart3}
              unavailable={failures.invoices}
            >
              <CashflowChart
                current={invoices.timeline.map((day) => ({
                  date: day.date,
                  label: day.label,
                  income: day.revenue,
                  expenses: 0,
                  net: day.revenue,
                }))}
                previous={previousInvoices.timeline.map((day) => ({
                  date: day.date,
                  label: day.label,
                  income: day.revenue,
                  expenses: 0,
                  net: day.revenue,
                }))}
                unavailable={failures.invoices}
                previousUnavailable={previousFailures.invoices}
                showExpenses={false}
                onDayClick={handleDayDrill}
                incomeLabel={t("opRep.revenueTrend.series")}
                previousLabel={t("opRep.revenueTrend.previousSeries")}
                ariaLabel={t("opRep.charts.revenueAria")}
              />
            </OpPanel>

            <OpPanel
              title={t("opRep.revenueTrend.invoiceMix")}
              subtitle={t("opRep.revenueTrend.invoiceMixHint")}
              icon={Receipt}
              unavailable={failures.invoices}
            >
              <RankList
                rows={invoices.paymentMethods.map((method) => ({
                  name: t(method.labelKey),
                  value: method.value,
                  trailing: formatCurrency(method.value),
                }))}
                unavailable={failures.invoices}
                emptyTitle={t("opRep.methods.emptyTitle")}
              />
            </OpPanel>
          </div>

          <OpPanel
            title={t("opRep.status.title")}
            subtitle={t("opRep.status.subtitle")}
            icon={Calendar}
            unavailable={failures.appointments}
          >
            <RankList
              rows={appointments.byStatus.map((row) => ({
                name:
                  appointmentStatusKey(row.status) === "opRep.status.other"
                    ? `${t("opRep.status.other")} (${row.status})`
                    : t(appointmentStatusKey(row.status)),
                value: row.count,
                trailing: formatNumber(row.count),
              }))}
              unavailable={failures.appointments}
              emptyTitle={t("opRep.hourly.emptyTitle")}
            />
          </OpPanel>
        </div>
      )}

      {activeTab === "ledger" && (
        <div role="tabpanel" id="oprep-panel-ledger" aria-labelledby="oprep-tab-ledger" tabIndex={0} className="focus:outline-none">
          <OpPanel
            title={t("opRep.history.title")}
            subtitle={t("opRep.history.subtitle", { count: ledgerTotal })}
            icon={History}
            unavailable={failures.cash}
          >
            <LedgerTable
              rows={ledgerRows}
              unavailable={failures.cash}
              onExport={() => void exportLedgerCsv()}
              serverTotal={ledgerTotal}
              page={ledgerPage}
              pageSize={ledgerPageSize}
              onPageChange={setLedgerPage}
              onPageSizeChange={setLedgerPageSize}
              query={ledgerQuery}
              onQueryChange={setLedgerQuery}
              filter={ledgerDirection}
              onFilterChange={setLedgerDirection}
              voidedCount={ledgerVoidedCount}
              voidedValue={ledgerVoidedValue}
              loading={ledgerLoading}
            />
          </OpPanel>
        </div>
      )}

      {activeTab === "customers" && (
        <div role="tabpanel" id="oprep-panel-customers" aria-labelledby="oprep-tab-customers" tabIndex={0} className="focus:outline-none">
          <CohortRetentionPanel locale={locale} />
        </div>
      )}

      <div id="report-schedules" className="scroll-mt-24">
        <ReportSchedulesPanel />
      </div>

      <DayInvoicesDialog
        date={drillDate}
        onClose={() => setDrillDate(null)}
        onOpenInvoice={(invoiceNo) => {
          setDrillDate(null);
          navigate(`/invoices?q=${encodeURIComponent(invoiceNo)}`);
        }}
        onViewDay={(date) => {
          setDrillDate(null);
          setFrom(date);
          setTo(date);
        }}
      />
        </>
      ) : (
        <Suspense
          fallback={
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3" aria-busy="true">
              <SkeletonCard variant="chart" className="lg:col-span-2" height={320} />
              <SkeletonCard variant="chart" height={320} />
            </div>
          }
        >
          {view === "employees" ? <EmployeeReportsPage embedded /> : <DailySummaryPage />}
        </Suspense>
      )}
    </div>
  );
}
