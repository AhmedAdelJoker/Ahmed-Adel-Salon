import { lazy, Suspense, useCallback, useMemo } from "react";
import {
  RefreshCw,
} from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/shared/EmptyState";
import { SkeletonCard } from "@/components/shared/PremiumUI";

import { ReportSchedulesPanel } from "@/features/report-schedules";

import { ReportTabBar } from "./operational-reports/ReportTabBar";
import { CustomersTab } from "./operational-reports/CustomersTab";
import { LedgerTab } from "./operational-reports/LedgerTab";
import { OperationsTab } from "./operational-reports/OperationsTab";
import { PerformanceTab } from "./operational-reports/PerformanceTab";
import { OverviewTab } from "./operational-reports/OverviewTab";
import { useReportsHubUrl } from "./operational-reports/useReportsHubUrl";
import { useReportMetrics } from "./operational-reports/useReportMetrics";
import { useReportPrintActions } from "./operational-reports/useReportPrintActions";
import { ReportsHubSwitcher } from "./operational-reports/ReportsHubSwitcher";
import { OverviewHeaderBlock } from "./operational-reports/OverviewHeaderBlock";

import {
  isDayKey,
  isOpTabId,
  longDayLabel,
  useOperationalReports,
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

export default function OperationalReports() {
  const { t, i18n } = useTranslation("owner");
  const dir = i18n.dir() as "rtl" | "ltr";

  // Unified reports hub: ?view=overview|employees|daily replaces the old
  // standalone /owner/employee-reports and /owner/daily-summary pages
  // (both now redirect here), and range/preset/tab live in the same URL.
  const { view, setView, urlState, syncUrl } = useReportsHubUrl();

  const model = useOperationalReports({
    enabled: view === "overview",
    initialState: urlState,
    onStateChange: syncUrl,
  });

  const {
    activeTab,
    setActiveTab,
    preset,
    range,
    setFrom,
    setTo,
    compareRange,
    loading,
    refreshing,
    hasLoaded,
    loadError,
    cash,
    invoices,
    refresh,
  } = model;

  const applySavedView = useCallback(
    (payload: ReportsViewPayload) => {
      // Saved rows can predate server-side validation: guard before
      // applying, or a bad tab/day key blanks the whole page (the guards
      // exist in urlState for exactly this).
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

  const compareLabel = useMemo(
    () => `${longDayLabel(compareRange.from)} — ${longDayLabel(compareRange.to)}`,
    [compareRange.from, compareRange.to],
  );

  const metrics = useReportMetrics(model);

  const { handlePrint } = useReportPrintActions({
    model,
    compareLabel,
    numberLocale,
    locale,
    dir,
  });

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
        action={
          <Button variant="outline" onClick={() => refresh()} className="h-11 rounded-xl px-5 font-black">
            <RefreshCw size={14} className="me-1.5" aria-hidden="true" />
            {t("opRep.loadRetry")}
          </Button>
        }
      />
    );
  }

  const busy = loading || refreshing;

  return (
    <div className="erp-page-container mx-auto max-w-7xl space-y-5 pb-16" dir={dir} aria-busy={busy}>
      <ReportsHubSwitcher
        view={view}
        onViewChange={setView}
        preset={preset}
        range={range}
        activeTab={activeTab}
        onApplySavedView={applySavedView}
      />

      {view === "overview" ? (
        <>
      <OverviewHeaderBlock model={model} metrics={metrics} onPrint={handlePrint} />

      <ReportTabBar activeTab={activeTab} onChange={setActiveTab} />

      {activeTab === "overview" && <OverviewTab model={model} />}

      {activeTab === "performance" && (
        <PerformanceTab model={model} onOpenEmployees={() => setView("employees")} />
      )}

      {activeTab === "operations" && <OperationsTab model={model} />}

      {activeTab === "ledger" && <LedgerTab model={model} />}

      {activeTab === "customers" && <CustomersTab locale={locale} />}

      <div id="report-schedules" className="scroll-mt-24">
        <ReportSchedulesPanel />
      </div>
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
