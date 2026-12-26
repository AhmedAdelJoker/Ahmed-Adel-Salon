/**
 * Financial reports page hook — composition only.
 *
 * Deep parts live in focused sub-hooks (each unit-tested through this
 * facade's existing regression suite):
 * - financialRange.ts          pure date-window maths
 * - financialSummaryMapper.ts  /financial-summary payload → FinancialsState
 * - useFinancialTarget.ts      monthly target state, settings sync, pacing
 * - useFinancialForecast.ts    monthly buckets + 30-day projection
 * - useFinancialDrilldown.ts   lazy drill-down rows + CSV exports
 *
 * What remains here: URL range state, the headline fetch (ETag-aware),
 * auto-refresh, report exports, and the derived insights memos.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "react-hot-toast";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";

import api from "@/services/api";
import { adaptObject } from "@/services/apiAdapter";
import { paymentLabel } from "@/features/financial-reports/utils";
import type { PresetId } from "@/features/financial-reports/constants";
import { presetRange } from "@/features/financial-reports/hooks/financialRange";
import {
  EMPTY_SUMMARY,
  formatSignedPct,
  toFinancials,
  type SummaryPayload,
} from "@/features/financial-reports/hooks/financialSummaryMapper";
import { useFinancialTarget } from "@/features/financial-reports/hooks/useFinancialTarget";
import { useFinancialForecast } from "@/features/financial-reports/hooks/useFinancialForecast";
import { useFinancialDrilldown } from "@/features/financial-reports/hooks/useFinancialDrilldown";
import {
  anomalySample,
  detectAnomalies,
  selectTopDays,
} from "@/lib/money/financialAnalytics";
import type { FinancialsState } from "@/types/reports";
import { exportService } from "@/services/exportService";
import { businessSettingsService } from "@/services/businessSettingsService";
import { useAuth } from "@/context/AuthContext";
import { formatCurrency } from "@/lib/core/utils";
import { CHART_COLORS } from "@/lib/core/chart";

export type { PresetId };
export { formatSignedPct } from "@/features/financial-reports/hooks/financialSummaryMapper";
export { monthLabelOf } from "@/features/financial-reports/hooks/financialRange";

export function useFinancialReports() {
  const { t } = useTranslation("owner");

  // Phase 1 URL state: ?from=&to=&preset= so a report link survives a
  // refresh and can be shared/pasted into a ticket. A valid preset wins
  // over raw dates; raw dates alone leave the preset highlight as-is
  // (the same quirk the custom date inputs already had).
  // NOTE: no sync effect here — the page owns the single writer for
  // these params (it also writes `tab`); two setSearchParams writers
  // in the same commit race and the second overwrites the first.
  const [searchParams] = useSearchParams();
  const initial = useMemo(() => {
    const validPreset = (["today", "week", "month", "lastMonth", "ytd", "quarter"] as const).find(
      (id) => searchParams.get("preset") === id,
    );
    if (validPreset) return { ...presetRange(validPreset), preset: validPreset as PresetId };
    const from = searchParams.get("from") ?? "";
    const to = searchParams.get("to") ?? "";
    const dayOk = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));
    if (dayOk(from) && dayOk(to)) return { from, to, preset: "month" as PresetId };
    return { ...presetRange("month"), preset: "month" as PresetId };
    // Initial mount only — later param writes are this hook's own echo.
  }, []);
  const [fromDate, setFromDate] = useState(initial.from);
  const [toDate, setToDate] = useState(initial.to);
  const [preset, setPreset] = useState<PresetId>(initial.preset);
  // Comparison basis: previous equal window (default), same dates last
  // year, or none. ?compare=lastYear|none in URL (absent = prev).
  const [compareMode, setCompareMode] = useState<"prev" | "lastYear" | "none">(() => {
    const raw = searchParams.get("compare");
    return raw === "none" ? "none" : raw === "lastYear" ? "lastYear" : "prev";
  });

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [exporting, setExporting] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState(new Date());
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [financials, setFinancials] = useState<FinancialsState>(toFinancials(EMPTY_SUMMARY));

  const { user, currentUser } = useAuth();
  const activeRole = String((currentUser || user)?.role || "").toLowerCase();
  const canEditTarget = ["owner", "admin", "manager", "accountant"].includes(activeRole);

  const hasLoadedRef = useRef(false);
  const fetchRequestIdRef = useRef(0);
  // ETags from /financial-summary, keyed by window. The endpoint already
  // answers 304 to If-None-Match; the hook now actually benefits: an
  // unchanged window costs headers, not a re-serialised body + re-render.
  const etagByWindowRef = useRef(new Map<string, string>());

  const target = useFinancialTarget({ dailyTrends: financials.dailyTrends, fromDate, toDate });

  const hasData =
    financials.revenue > 0 ||
    financials.expenses > 0 ||
    financials.invoiceCount > 0 ||
    financials.expenseCount > 0;

  const drilldown = useFinancialDrilldown({
    fromDate,
    toDate,
    dailyTrends: financials.dailyTrends,
    categories: financials.expenseCategories,
    payments: financials.payments,
  });
  const forecastHook = useFinancialForecast({ dailyTrends: financials.dailyTrends, hasData });

  /* -------------------------- headline numbers -------------------------- */
  const fetchFinancials = useCallback(async () => {
    const requestId = ++fetchRequestIdRef.current;
    if (hasLoadedRef.current) setRefreshing(true);
    else setLoading(true);
    setLoadError(null);

    const windowKey = `${fromDate}|${toDate}|${compareMode}`;
    try {
      const [summaryRes, settingsRes] = await Promise.all([
        api.get("/reports/financial-summary", {
          params: {
            from_date: fromDate,
            to_date: toDate,
            compare: compareMode === "prev" ? "true" : compareMode === "lastYear" ? "lastYear" : "false",
          },
          headers: etagByWindowRef.current.has(windowKey)
            ? { "If-None-Match": etagByWindowRef.current.get(windowKey) }
            : undefined,
        }),
        businessSettingsService.get().catch(() => null),
      ]);
      if (requestId !== fetchRequestIdRef.current) return;
      const etag = (summaryRes as { headers?: Record<string, string> })?.headers?.etag;
      if (etag) etagByWindowRef.current.set(windowKey, etag);
      const summary = adaptObject<SummaryPayload>(summaryRes, EMPTY_SUMMARY) || EMPTY_SUMMARY;
      setFinancials(toFinancials(summary));
      target.applySettingsTarget(settingsRes as Record<string, unknown> | null);
      setLastUpdated(new Date());
    } catch (err) {
      // 304 Not Modified: the window's numbers are unchanged — keep what
      // is on screen instead of flashing the empty error state.
      const status = (err as { response?: { status?: number } })?.response?.status;
      if (status === 304 && requestId === fetchRequestIdRef.current) {
        setLastUpdated(new Date());
        return;
      }
      if (requestId !== fetchRequestIdRef.current) return;
      setFinancials(toFinancials(EMPTY_SUMMARY));
      setLoadError(t("finFeat.toast.loadFailed"));
      toast.error(t("finFeat.toast.loadFailed"));
    } finally {
      if (requestId !== fetchRequestIdRef.current) return;
      setLoading(false);
      setRefreshing(false);
      setHasLoaded(true);
      hasLoadedRef.current = true;
    }
  }, [fromDate, toDate, compareMode, t, target.applySettingsTarget]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchFinancials();
    }, hasLoadedRef.current ? 400 : 0);
    return () => clearTimeout(timer);
  }, [fetchFinancials]);

  useEffect(() => {
    if (!autoRefresh || !hasLoaded) return undefined;
    const id = setInterval(() => {
      if (document.visibilityState === "visible" && !document.hidden) void fetchFinancials();
    }, 60000);
    return () => clearInterval(id);
  }, [autoRefresh, hasLoaded, fetchFinancials]);

  /* -------------------------- exports ----------------------------------- */
  /** All five reports as ONE zip (server bundle) — replaces the old
      sequential five-download loop that popup blockers swallowed. */
  const handleExportBundle = useCallback(async () => {
    const endpoint = "/exports/reports/bundle/zip";
    if (exporting) return;
    setExporting(endpoint);
    try {
      await exportService.downloadZip(endpoint, `financial_bundle_${fromDate}_${toDate}`, {
        start_date: fromDate,
        end_date: toDate,
      });
    } finally {
      setExporting(null);
    }
  }, [exporting, fromDate, toDate]);

  const handleExport = useCallback(
    async (endpoint: string, baseName: string, type: "pdf" | "excel") => {
      if (exporting) return;
      setExporting(endpoint);
      try {
        const filename = `${baseName}_${fromDate}_${toDate}`;
        const params = { start_date: fromDate, end_date: toDate };
        if (type === "excel") await exportService.downloadExcel(endpoint, filename, params);
        else await exportService.downloadPdf(endpoint, filename, params);
      } finally {
        setExporting(null);
      }
    },
    [exporting, fromDate, toDate],
  );

  /* -------------------------- derived UI values ------------------------- */
  const applyPreset = useCallback((id: PresetId) => {
    const range = presetRange(id);
    setPreset(id);
    setFromDate(range.from);
    setToDate(range.to);
  }, []);

  const paymentsWithPct = useMemo(() => {
    const total = financials.payments.reduce((sum, p) => sum + p.value, 0) || 1;
    return financials.payments.map((p, i) => ({
      ...p,
      pct: (p.value / total) * 100,
      color: CHART_COLORS[i % CHART_COLORS.length],
      label: paymentLabel(p.name, t),
    }));
  }, [financials.payments, t]);

  const topPayment = paymentsWithPct[0];
  const topExpense = financials.expenseCategories[0];
  // Zero-revenue days excluded: a closed day must never rank as a "top day".
  const topDays = useMemo(() => selectTopDays(financials.dailyTrends), [financials.dailyTrends]);
  const maxDayNet = topDays[0]?.net || 1;

  // Anomaly verdict needs enough evidence; below the floor the panel shows
  // an explicit insufficient-sample state rather than a green all-clear.
  const sample = useMemo(() => anomalySample(financials.dailyTrends), [financials.dailyTrends]);
  const anomalyReady = sample.sufficient;

  const anomalies = useMemo(
    () =>
      hasData
        ? detectAnomalies(financials.dailyTrends).map((a) => ({
            ...a,
            message: t(
              a.kind === "rev_spike"
                ? "finFeat.anomaly.revSpike"
                : a.kind === "exp_spike"
                  ? "finFeat.anomaly.expSpike"
                  : "finFeat.anomaly.netDrop",
              { date: a.date, value: formatCurrency(a.value), mean: formatCurrency(a.mean) },
            ),
          }))
        : [],
    [hasData, financials.dailyTrends, t],
  );
  const anomalyDates = useMemo(() => new Set(anomalies.map((a) => a.date)), [anomalies]);

  const aiInsights = useMemo(() => {
    // Phase 0: these alerts used to merge in lib/aiService — hardcoded
    // Arabic strings and `predicted = net * 1.2` presented as an "AI
    // advisor". The alerts below are the whole truth now: transparent
    // rules over the server aggregates, localized through finFeat.*
    // keys. No predicted-profit figure is fabricated here anymore.
    const extra: string[] = [];
    if (!hasData) {
      extra.push(t("finFeat.insights.noMovements"));
      return { insights: extra };
    }
    if (financials.margin < 0) {
      extra.push(t("finFeat.insights.loss", { net: formatCurrency(financials.netProfit), margin: financials.margin.toFixed(1) }));
    } else if (financials.margin >= 20) {
      extra.push(t("finFeat.insights.healthy", { margin: financials.margin.toFixed(1), net: formatCurrency(financials.netProfit) }));
    } else {
      extra.push(t("finFeat.insights.tight", { margin: financials.margin.toFixed(1), net: formatCurrency(financials.netProfit) }));
    }
    if (financials.growth.revenue !== null && financials.prevRange) {
      const g = financials.growth.revenue;
      extra.push(
        g >= 0
          ? t("finFeat.insights.growthUp", { growth: formatSignedPct(g), from: financials.prevRange.from, to: financials.prevRange.to })
          : t("finFeat.insights.growthDown", { growth: formatSignedPct(g), from: financials.prevRange.from, to: financials.prevRange.to }),
      );
    }
    if (financials.expenseRatio > 70) {
      extra.push(t("finFeat.insights.expenseHigh", { ratio: financials.expenseRatio.toFixed(1) }));
    }
    if (financials.invoiceCount > 0) {
      extra.push(t("finFeat.insights.avgTicket", { avg: formatCurrency(financials.avgTicket), count: financials.invoiceCount }));
    }
    if (financials.bestDay && financials.bestDay.net !== 0) {
      extra.push(t("finFeat.insights.bestDay", { date: financials.bestDay.date, net: formatCurrency(financials.bestDay.net) }));
    }
    if (topPayment && topPayment.pct > 70) {
      extra.push(t("finFeat.insights.payConcentration", { method: topPayment.label, pct: topPayment.pct.toFixed(0) }));
    }
    if (topExpense) {
      const share = financials.expenses > 0 ? (topExpense.value / financials.expenses) * 100 : 0;
      extra.push(t("finFeat.insights.topExpense", { name: topExpense.name, value: formatCurrency(topExpense.value), share: share.toFixed(0) }));
    }
    if (anomalies.length > 0) {
      extra.push(t("finFeat.insights.anomalies", { count: anomalies.length, detail: anomalies[0].message }));
    }
    return { insights: extra.filter(Boolean).slice(0, 5) };
  }, [
    financials.revenue,
    financials.expenses,
    financials.netProfit,
    financials.margin,
    financials.invoiceCount,
    financials.avgTicket,
    financials.expenseRatio,
    financials.bestDay,
    financials.expenseCategories,
    financials.growth,
    financials.prevRange,
    hasData,
    topPayment,
    topExpense,
    anomalies,
    t,
  ]);

  return {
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
    monthly: forecastHook.monthly,
    monthlyLoading: forecastHook.monthlyLoading,
    monthlyLoaded: forecastHook.monthlyLoaded,
    projection30: forecastHook.projection30,
    autoRefresh,
    setAutoRefresh,
    monthlyTarget: target.monthlyTarget,
    editingTarget: target.editingTarget,
    setEditingTarget: target.setEditingTarget,
    targetDraft: target.targetDraft,
    setTargetDraft: target.setTargetDraft,
    savingTarget: target.savingTarget,
    canEditTarget,
    hasData,
    paymentsWithPct,
    topPayment,
    topExpense,
    topDays,
    maxDayNet,
    monthStart: target.monthStart,
    isCurrentMonth: target.isCurrentMonth,
    currentMonthRevenue: target.currentMonthRevenue,
    targetProgress: target.targetProgress,
    selectedDay: drilldown.selectedDay,
    setSelectedDay: drilldown.setSelectedDay,
    selectedExpenseCategory: drilldown.selectedExpenseCategory,
    setSelectedExpenseCategory: drilldown.setSelectedExpenseCategory,
    selectedPayment: drilldown.selectedPayment,
    setSelectedPayment: drilldown.setSelectedPayment,
    dayInvoices: drilldown.dayInvoices,
    dayExpenses: drilldown.dayExpenses,
    dayInvoicesTotal: drilldown.dayInvoicesTotal,
    dayExpensesTotal: drilldown.dayExpensesTotal,
    paymentTotal: drilldown.paymentTotal,
    categoryTotal: drilldown.categoryTotal,
    anomalies,
    anomalyDates,
    anomalyReady,
    anomalySample: sample,
    paymentInvoices: drilldown.paymentInvoices,
    categoryMovements: drilldown.categoryMovements,
    drillLoading: drilldown.drillLoading,
    drillLoadingMore: drilldown.drillLoadingMore,
    hasMoreDrill: drilldown.hasMoreDrill,
    loadMoreDrill: drilldown.loadMoreDrill,
    drillError: drilldown.drillError,
    retryDrill: drilldown.retryDrill,
    forecast: forecastHook.forecast,
    aiInsights,
    fetchFinancials,
    fetchSixMonths: forecastHook.fetchSixMonths,
    applyPreset,
    handleSaveTarget: target.handleSaveTarget,
    handleCancelTarget: target.handleCancelTarget,
    handleExport,
    handleExportBundle,
    handleExportDay: drilldown.handleExportDay,
    handleExportCategory: drilldown.handleExportCategory,
    handleExportPayment: drilldown.handleExportPayment,
    closeDrill: drilldown.closeDrill,
    handleInspectAnomalyDay: drilldown.handleInspectAnomalyDay,
  };
}

export default useFinancialReports;
