import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "react-hot-toast";
import { useTranslation } from "react-i18next";

import api from "@/services/api";
import { adaptApiResponse, adaptList, adaptObject } from "@/services/apiAdapter";

import { expenseCatLabelFor, paymentLabel } from "@/features/financial-reports/utils";
import {
  detectAnomalies,
  downloadCsvFile,
  lastNMonthKeys,
  type MonthlyBucket,
} from "@/lib/money/financialAnalytics";
import type { FinancialsState, RawRow, TrendPoint, ExpenseSlice } from "@/types/reports";
import { exportService } from "@/services/exportService";
import { businessSettingsService } from "@/services/businessSettingsService";
import { useAuth } from "@/context/AuthContext";
import { getIntlLocale } from "@/lib/format/locale";
import { salonDayKey } from "@/lib/format/salonTime";
import { formatCurrency } from "@/lib/core/utils";
import { CHART_COLORS } from "@/lib/core/chart";

type PresetId = "today" | "week" | "month" | "quarter";

/* -------------------------------------------------------------------------- */
/* The server response — one scope, no client-side sums                       */
/* -------------------------------------------------------------------------- */

interface SummaryPayload {
  range: { from: string; to: string };
  previous: { from: string; to: string } | null;
  totals: {
    revenue: number;
    expenses: number;
    net: number;
    margin: number;
    invoice_count: number;
    expense_count: number;
    avg_ticket: number;
    expense_ratio: number;
  };
  growth: {
    revenue: number | null;
    expenses: number | null;
    net: number | null;
    margin_delta: number | null;
  };
  previous_totals: Record<string, number> | null;
  series: Array<{ date: string; label: string; revenue: number; expenses: number; net: number }>;
  previous_series: Array<{ date: string; label: string; revenue: number; expenses: number; net: number }> | null;
  payments: Array<{ method: string; amount: number; count: number; share: number }>;
  categories: Array<{ name: string; label_ar: string | null; amount: number; count: number; share: number }>;
  best_day: { date: string; label: string; revenue: number; expenses: number; net: number } | null;
}

const EMPTY_SUMMARY: SummaryPayload = {
  range: { from: "", to: "" },
  previous: null,
  totals: { revenue: 0, expenses: 0, net: 0, margin: 0, invoice_count: 0, expense_count: 0, avg_ticket: 0, expense_ratio: 0 },
  growth: { revenue: null, expenses: null, net: null, margin_delta: null },
  previous_totals: null,
  series: [],
  previous_series: null,
  payments: [],
  categories: [],
  best_day: null,
};

/* -------------------------------------------------------------------------- */
/* date + number helpers                                                      */
/* -------------------------------------------------------------------------- */

function toISODate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function presetRange(id: PresetId): { from: string; to: string } {
  const now = new Date();
  const to = toISODate(now);
  if (id === "today") return { from: to, to };
  if (id === "week") {
    const s = new Date(now);
    s.setDate(s.getDate() - 6);
    return { from: toISODate(s), to };
  }
  if (id === "quarter") {
    const s = new Date(now);
    s.setDate(s.getDate() - 89);
    return { from: toISODate(s), to };
  }
  return { from: toISODate(new Date(now.getFullYear(), now.getMonth(), 1)), to };
}

function eachDayISO(from: string, to: string, cap = 92): string[] {
  const start = new Date(`${from}T00:00:00`);
  const end = new Date(`${to}T00:00:00`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) return [];
  const out: string[] = [];
  const cursor = new Date(start);
  while (cursor <= end && out.length < cap) {
    out.push(toISODate(cursor));
    cursor.setDate(cursor.getDate() + 1);
  }
  return out;
}

function shortLabel(iso: string): string {
  const parts = iso.split("-");
  return parts.length === 3 ? `${parts[2]}/${parts[1]}` : iso;
}

/** Month label for the forecast buckets: localized long month + year. */
export function monthLabelOf(key: string, locale: string): string {
  try {
    const d = new Date(`${key}-01`);
    if (!Number.isNaN(d.getTime())) {
      const label = d.toLocaleDateString(locale, { month: "long", year: "numeric" });
      return label === "Invalid Date" ? key : label;
    }
  } catch {
    /* keep the raw key */
  }
  return key;
}

function safeNum(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function dayKeyOf(v: unknown): string {
  return salonDayKey(v);
}

function prevRangeOf(from: string, to: string): { from: string; to: string } | null {
  const start = new Date(`${from}T00:00:00`);
  const end = new Date(`${to}T00:00:00`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) return null;
  const length = Math.round((end.getTime() - start.getTime()) / 86400000) + 1;
  const prevEnd = new Date(start);
  prevEnd.setDate(prevEnd.getDate() - 1);
  const prevStart = new Date(prevEnd);
  prevStart.setDate(prevStart.getDate() - (length - 1));
  return { from: toISODate(prevStart), to: toISODate(prevEnd) };
}

/** Signed number for the trend chip (the chip appends the % sign itself). */
export function formatSignedPct(v: number): string {
  const sign = v > 0 ? "+" : v < 0 ? "-" : "";
  return `${sign}${Math.abs(v).toFixed(1)}`;
}

function toPoint(row: SummaryPayload["series"][number]): TrendPoint {
  return {
    name: row.label,
    date: row.date,
    label: row.label,
    rev: safeNum(row.revenue),
    exp: safeNum(row.expenses),
    net: safeNum(row.net),
  };
}

function toFinancials(summary: SummaryPayload): FinancialsState {
  const t = summary.totals;
  const payments = summary.payments.map((p) => ({ name: p.method, value: safeNum(p.amount) }));
  const categories: ExpenseSlice[] = summary.categories
    .filter((c) => safeNum(c.amount) > 0)
    .map((c) => ({
      name: c.label_ar || c.name,
      value: safeNum(c.amount),
      count: safeNum(c.count),
      labelAr: c.label_ar || c.name,
    }));
  return {
    revenue: safeNum(t.revenue),
    expenses: safeNum(t.expenses),
    netProfit: safeNum(t.net),
    margin: safeNum(t.margin),
    payments,
    expenseCategories: categories,
    dailyTrends: summary.series.map(toPoint),
    prevDailyTrends: (summary.previous_series || []).map(toPoint),
    invoiceCount: safeNum(t.invoice_count),
    expenseCount: safeNum(t.expense_count),
    avgTicket: safeNum(t.avg_ticket),
    expenseRatio: safeNum(t.expense_ratio),
    bestDay: summary.best_day ? toPoint(summary.best_day) : null,
    growth: {
      revenue: summary.growth.revenue,
      expenses: summary.growth.expenses,
      net: summary.growth.net,
      marginDelta: summary.growth.margin_delta,
    },
    prevRange: summary.previous,
    totalInvoices: safeNum(t.invoice_count),
    // SQL aggregates cover every row: no browser-side cap, nothing truncated.
    truncated: false,
    invoiceRows: [],
    expenseRows: [],
  };
}

export interface ReportSchedule {
  id: number;
  name: string;
  frequency: string;
  channel: string;
  target_phone?: string | null;
  is_active: boolean;
  last_run_at?: string | null;
  next_run_at?: string | null;
  last_status?: string;
  last_summary?: string | null;
  last_pdf_url?: string | null;
}

/* -------------------------------------------------------------------------- */
/* hook                                                                       */
/* -------------------------------------------------------------------------- */

export function useFinancialReports() {
  const { t, i18n } = useTranslation("owner");
  const locale = getIntlLocale(i18n.resolvedLanguage || i18n.language || "ar");

  const initial = useMemo(() => presetRange("month"), []);
  const [fromDate, setFromDate] = useState(initial.from);
  const [toDate, setToDate] = useState(initial.to);
  const [preset, setPreset] = useState<PresetId>("month");

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [exporting, setExporting] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState(new Date());

  const [financials, setFinancials] = useState<FinancialsState>(toFinancials(EMPTY_SUMMARY));
  const [monthly, setMonthly] = useState<MonthlyBucket[]>([]);
  const [monthlyLoading, setMonthlyLoading] = useState(false);
  const [monthlyLoaded, setMonthlyLoaded] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(false);

  const [monthlyTarget, setMonthlyTarget] = useState(500000);
  const [editingTarget, setEditingTarget] = useState(false);
  const [targetDraft, setTargetDraft] = useState("500000");
  const [savedTargetValue, setSavedTargetValue] = useState("500000");
  const [savingTarget, setSavingTarget] = useState(false);

  const [schedules, setSchedules] = useState<ReportSchedule[]>([]);
  const [schedLoading, setSchedLoading] = useState(false);
  const [schedBusyId, setSchedBusyId] = useState<number | string | null>(null);
  const [schedFreq, setSchedFreq] = useState("daily");
  const [schedChannel, setSchedChannel] = useState("notification");
  const [schedPhone, setSchedPhone] = useState("");

  const [selectedDay, setSelectedDay] = useState<TrendPoint | null>(null);
  const [selectedExpenseCategory, setSelectedExpenseCategory] = useState<ExpenseSlice | null>(null);
  const [selectedPayment, setSelectedPayment] = useState<{ name: string; value: number } | null>(null);

  // Drill-down rows are fetched only when a panel opens. The headline numbers
  // never wait for—or depend on—these lists.
  const [drillRows, setDrillRows] = useState<{ invoices: RawRow[]; expenses: RawRow[] }>({
    invoices: [],
    expenses: [],
  });

  const { user, currentUser } = useAuth();
  const activeRole = String((currentUser || user)?.role || "").toLowerCase();
  const canEditTarget = ["owner", "admin", "manager", "accountant"].includes(activeRole);

  const hasLoadedRef = useRef(false);
  const fetchRequestIdRef = useRef(0);
  const monthlyRequestIdRef = useRef(0);

  /* -------------------------- headline numbers -------------------------- */
  const fetchFinancials = useCallback(async () => {
    const requestId = ++fetchRequestIdRef.current;
    if (hasLoadedRef.current) setRefreshing(true);
    else setLoading(true);
    setLoadError(null);

    try {
      const [summaryRes, settingsRes] = await Promise.all([
        api.get("/reports/financial-summary", {
          params: { from_date: fromDate, to_date: toDate, compare: true },
        }),
        businessSettingsService.get().catch(() => null),
      ]);
      if (requestId !== fetchRequestIdRef.current) return;
      const summary = adaptObject<SummaryPayload>(summaryRes, EMPTY_SUMMARY) || EMPTY_SUMMARY;
      setFinancials(toFinancials(summary));

      const settings = settingsRes as Record<string, unknown> | null;
      const targetValue = settings?.monthlyRevenueTarget ?? settings?.monthly_revenue_target ?? 500000;
      const target = safeNum(targetValue);
      if (target > 0) {
        const exactTarget = String(targetValue);
        setMonthlyTarget(target);
        setTargetDraft(exactTarget);
        setSavedTargetValue(exactTarget);
      }
      setLastUpdated(new Date());
    } catch {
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
  }, [fromDate, toDate, t]);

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

  /* -------------------------- lazy drill-down rows ---------------------- */
  const drillKey = selectedDay
    ? `day:${selectedDay.date}${selectedDay.rangeEnd ? `:${selectedDay.rangeEnd}` : ""}`
    : selectedPayment
      ? `pay:${selectedPayment.name}`
      : selectedExpenseCategory
        ? `cat:${selectedExpenseCategory.name}`
        : "";

  useEffect(() => {
    if (!drillKey) {
      setDrillRows({ invoices: [], expenses: [] });
      return;
    }
    let cancelled = false;
    const load = async () => {
      try {
        const end = selectedDay?.isBucket && selectedDay.rangeEnd
          ? selectedDay.rangeEnd
          : selectedDay?.date;
        const range = {
          from_date: selectedDay?.date || fromDate,
          to_date: end || toDate,
        };
        const invoiceRows: RawRow[] = [];
        let invoiceSkip = 0;
        let invoiceTotal = Infinity;
        do {
          const response = await api.get("/invoices", {
            params: {
              ...range,
              limit: 1000,
              skip: invoiceSkip,
              status: "open",
              ...(selectedPayment ? { payment_method: selectedPayment.name } : {}),
            },
          });
          const batch = adaptApiResponse<RawRow>(response);
          invoiceRows.push(...batch.items);
          invoiceSkip += batch.items.length;
          invoiceTotal = batch.total;
          if (batch.items.length === 0) break;
        } while (invoiceSkip < invoiceTotal);

        const expenseRows: RawRow[] = [];
        let expenseSkip = 0;
        let expenseTotal = Infinity;
        do {
          const response = await api.get("/expenses", {
            params: {
              date_from: range.from_date,
              date_to: range.to_date,
              status: "approved",
              limit: 200,
              skip: expenseSkip,
            },
          });
          const batch = adaptApiResponse<RawRow>(response);
          expenseRows.push(...batch.items);
          expenseSkip += batch.items.length;
          expenseTotal = batch.total;
          if (batch.items.length === 0) break;
        } while (expenseSkip < expenseTotal);

        if (!cancelled) setDrillRows({ invoices: invoiceRows, expenses: expenseRows });
      } catch {
        if (!cancelled) setDrillRows({ invoices: [], expenses: [] });
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [drillKey, selectedDay, selectedPayment, fromDate, toDate]);

  /* -------------------------- six-month forecast ------------------------ */
  const fetchSixMonths = useCallback(async () => {
    if (monthlyLoading) return;
    const requestId = ++monthlyRequestIdRef.current;
    setMonthlyLoading(true);
    try {
      const keys = lastNMonthKeys(6);
      const batches = await Promise.all(
        keys.map(async (key) => {
          const [year, month] = key.split("-").map(Number);
          const last = new Date(year, month, 0);
          try {
            const res = await api.get("/reports/financial-summary", {
              params: {
                from_date: `${key}-01`,
                to_date: toISODate(last),
                compare: false,
              },
            });
            return adaptObject<SummaryPayload>(res, EMPTY_SUMMARY) || EMPTY_SUMMARY;
          } catch {
            return null;
          }
        }),
      );
      if (requestId !== monthlyRequestIdRef.current) return;
      const buckets: MonthlyBucket[] = keys.map((key, index) => {
        const summary = batches[index];
        if (!summary) {
          return { key, label: monthLabelOf(key, locale), rev: null, exp: null, net: null };
        }
        const rev = safeNum(summary.totals.revenue);
        const exp = safeNum(summary.totals.expenses);
        return { key, label: monthLabelOf(key, locale), rev, exp, net: rev - exp };
      });
      const availableCount = batches.filter(Boolean).length;
      if (availableCount === 0) {
        setMonthly([]);
        setMonthlyLoaded(false);
        toast.error(t("finFeat.toast.monthsLoadFailed"));
        return;
      }
      setMonthly(buckets);
      setMonthlyLoaded(true);
    } catch {
      if (requestId !== monthlyRequestIdRef.current) return;
      setMonthly([]);
      setMonthlyLoaded(false);
      toast.error(t("finFeat.toast.monthsLoadFailed"));
    } finally {
      if (requestId === monthlyRequestIdRef.current) setMonthlyLoading(false);
    }
  }, [monthlyLoading, locale, t]);

  /* -------------------------- schedules --------------------------------- */
  const fetchSchedules = useCallback(async () => {
    setSchedLoading(true);
    try {
      setSchedules(adaptList<ReportSchedule>(await api.get("/report-schedules")));
    } catch {
      toast.error(t("finFeat.toast.schedLoadFailed"));
    } finally {
      setSchedLoading(false);
    }
  }, [t]);

  useEffect(() => {
    if (hasLoaded) void fetchSchedules();
  }, [hasLoaded, fetchSchedules]);

  const handleCreateSchedule = async () => {
    if (schedBusyId) return;
    setSchedBusyId("new");
    try {
      await api.post("/report-schedules", {
        frequency: schedFreq,
        channel: schedChannel,
        target_phone: schedPhone.trim() || null,
      });
      setSchedPhone("");
      toast.success(t("finFeat.toast.schedCreated"));
      await fetchSchedules();
    } catch {
      toast.error(t("finFeat.toast.schedCreateFailed"));
    } finally {
      setSchedBusyId(null);
    }
  };

  const handleToggleSchedule = async (s: ReportSchedule) => {
    setSchedBusyId(s.id);
    try {
      await api.put(`/report-schedules/${s.id}`, { is_active: !s.is_active });
      await fetchSchedules();
    } catch {
      toast.error(t("finFeat.toast.schedUpdateFailed"));
    } finally {
      setSchedBusyId(null);
    }
  };

  const handleDeleteSchedule = async (s: ReportSchedule) => {
    setSchedBusyId(s.id);
    try {
      await api.delete(`/report-schedules/${s.id}`);
      toast.success(t("finFeat.toast.schedDeleted"));
      await fetchSchedules();
    } catch {
      toast.error(t("finFeat.toast.schedDeleteFailed"));
    } finally {
      setSchedBusyId(null);
    }
  };

  const handleRunScheduleNow = async (s: ReportSchedule) => {
    setSchedBusyId(s.id);
    try {
      const res = await api.post(`/report-schedules/${s.id}/run-now`);
      const status = res?.data?.status;
      if (status === "ok") toast.success(t("finFeat.toast.schedRunSent"));
      else toast.error(res?.data?.errors?.join("؛ ") || t("finFeat.toast.reportSendFailed"));
      await fetchSchedules();
    } catch {
      toast.error(t("finFeat.toast.schedRunFailed"));
    } finally {
      setSchedBusyId(null);
    }
  };

  /* -------------------------- target ------------------------------------ */
  const monthStart = useMemo(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`;
  }, []);
  const isCurrentMonth = fromDate <= monthStart && toDate >= monthStart;

  // Current-month revenue comes from the server's daily series, not from a
  // second client-side sum over raw invoices.
  const currentMonthRevenue = useMemo(() => {
    if (!isCurrentMonth) return 0;
    const currentKey = monthKeyOfDate(toISODate(new Date()));
    return financials.dailyTrends.reduce(
      (sum, point) => sum + (point.date.startsWith(currentKey) ? safeNum(point.rev) : 0),
      0,
    );
  }, [isCurrentMonth, financials.dailyTrends]);

  const targetProgress = monthlyTarget > 0 ? Math.min(100, (currentMonthRevenue / monthlyTarget) * 100) : 0;

  const handleSaveTarget = async () => {
    const value = Number(targetDraft);
    if (!Number.isFinite(value) || value <= 0) {
      toast.error(t("finFeat.toast.targetInvalid"));
      return;
    }
    setSavingTarget(true);
    try {
      const updated = await businessSettingsService.update({ monthlyRevenueTarget: value });
      const updatedTarget =
        (updated as Record<string, unknown>)?.monthlyRevenueTarget ??
          (updated as Record<string, unknown>)?.monthly_revenue_target ??
          targetDraft;
      const next = safeNum(updatedTarget);
      const exactTarget = String(next > 0 ? updatedTarget : targetDraft);
      setMonthlyTarget(next > 0 ? next : value);
      setTargetDraft(exactTarget);
      setSavedTargetValue(exactTarget);
      setEditingTarget(false);
      toast.success(t("finFeat.toast.targetSaved"));
    } catch {
      toast.error(t("finFeat.toast.targetSaveFailed"));
    } finally {
      setSavingTarget(false);
    }
  };

  const handleCancelTarget = () => {
    setTargetDraft(savedTargetValue);
    setEditingTarget(false);
  };

  /* -------------------------- exports ----------------------------------- */
  const handleExport = async (endpoint: string, baseName: string, type: "pdf" | "excel") => {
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
  };

  const closeDrill = () => {
    setSelectedDay(null);
    setSelectedExpenseCategory(null);
    setSelectedPayment(null);
  };

  const handleInspectAnomalyDay = (date: string) => {
    const trend = financials.dailyTrends.find((d) => d.date === date);
    if (trend) {
      setSelectedExpenseCategory(null);
      setSelectedPayment(null);
      setSelectedDay(trend);
    }
  };

  const dayInvoices = useMemo(() => {
    if (!selectedDay) return [];
    const end = selectedDay.isBucket && selectedDay.rangeEnd ? selectedDay.rangeEnd : selectedDay.date;
    return drillRows.invoices.filter((inv) => {
      const d = dayKeyOf(inv.created_at);
      return d >= selectedDay.date && d <= end;
    });
  }, [selectedDay, drillRows.invoices]);

  const dayExpenses = useMemo(() => {
    if (!selectedDay) return [];
    const end = selectedDay.isBucket && selectedDay.rangeEnd ? selectedDay.rangeEnd : selectedDay.date;
    return drillRows.expenses.filter((e) => {
      const d = dayKeyOf(e.expense_date ?? e.created_at);
      return d >= selectedDay.date && d <= end;
    });
  }, [selectedDay, drillRows.expenses]);

  const paymentInvoices = useMemo(() => {
    if (!selectedPayment) return [];
    return drillRows.invoices.filter(
      (inv) => String(inv.payment_method || "cash") === selectedPayment.name,
    );
  }, [selectedPayment, drillRows.invoices]);

  const categoryMovements = useMemo(() => {
    if (!selectedExpenseCategory) return [];
    return drillRows.expenses
      .filter((e) => expenseCatLabelFor(String(e.category ?? "عام"), t) === selectedExpenseCategory.name)
      .sort((a, b) => String(b.expense_date ?? b.created_at ?? "").localeCompare(String(a.expense_date ?? a.created_at ?? "")));
  }, [selectedExpenseCategory, drillRows.expenses, t]);

  const handleExportDay = () => {
    if (!selectedDay) return;
    const rangeSuffix =
      selectedDay.isBucket && selectedDay.rangeEnd
        ? `${selectedDay.date}_to_${selectedDay.rangeEnd}`
        : selectedDay.date;
    const rows: Array<Array<string | number>> = [];
    dayInvoices.forEach((inv) => {
      rows.push([
        selectedDay.date,
        t("finFeat.row.invoice"),
        String(inv.id ?? ""),
        String(inv.client_name || inv.client_name_ar || ""),
        paymentLabel(String(inv.payment_method ?? ""), t),
        safeNum(inv.total_amount),
      ]);
    });
    dayExpenses.forEach((e) => {
      rows.push([
        selectedDay.date,
        t("finFeat.row.expense"),
        String(e.id ?? ""),
        String(e.title || e.description || ""),
        expenseCatLabelFor(String(e.category ?? "عام"), t),
        -Math.abs(safeNum(e.amount)),
      ]);
    });
    if (!rows.length) {
      toast.error(t("finFeat.toast.dayExportEmpty"));
      return;
    }
    downloadCsvFile(
      `day_detail_${rangeSuffix}`,
      [t("finFeat.cvs.date"), t("finFeat.cvs.type"), t("finFeat.cvs.id"), t("finFeat.cvs.label"), t("finFeat.cvs.categoryName"), t("finFeat.cvs.amount")],
      rows,
    );
    toast.success(t("finFeat.toast.dayExported"));
  };

  const handleExportCategory = () => {
    if (!selectedExpenseCategory || !categoryMovements.length) {
      toast.error(t("finFeat.toast.catExportEmpty"));
      return;
    }
    const rows = categoryMovements.map((e) => [
      dayKeyOf(e.expense_date ?? e.created_at),
      String(e.title || e.description || ""),
      expenseCatLabelFor(String(e.category ?? "عام"), t),
      safeNum(e.amount),
    ]);
    downloadCsvFile(
      `category_${selectedExpenseCategory.name}`,
      [t("finFeat.cvs.date"), t("finFeat.cvs.label"), t("finFeat.cvs.category"), t("finFeat.cvs.amount")],
      rows,
    );
    toast.success(t("finFeat.toast.catExported"));
  };

  const handleExportPayment = () => {
    if (!selectedPayment || !paymentInvoices.length) {
      toast.error(t("finFeat.toast.payExportEmpty"));
      return;
    }
    const rows = paymentInvoices.map((inv) => [
      dayKeyOf(inv.created_at),
      String(inv.id ?? ""),
      String(inv.client_name || inv.client_name_ar || ""),
      paymentLabel(String(inv.payment_method ?? ""), t),
      safeNum(inv.total_amount),
    ]);
    downloadCsvFile(
      `payment_${selectedPayment.name}_${fromDate}_${toDate}`,
      [t("finFeat.cvs.date"), t("finFeat.cvs.invoiceNo"), t("finFeat.cvs.customer"), t("finFeat.cvs.method"), t("finFeat.cvs.amount")],
      rows,
    );
    toast.success(t("finFeat.toast.payExported"));
  };

  /* -------------------------- derived UI values ------------------------- */
  const applyPreset = (id: PresetId) => {
    const range = presetRange(id);
    setPreset(id);
    setFromDate(range.from);
    setToDate(range.to);
  };

  const hasData =
    financials.revenue > 0 ||
    financials.expenses > 0 ||
    financials.invoiceCount > 0 ||
    financials.expenseCount > 0;

  const handleExportAll = useCallback(async () => {
    if (!hasData) return;
    const { REPORT_EXPORTS } = await import("@/features/financial-reports/constants");
    for (const item of REPORT_EXPORTS) {
      await handleExport(item.endpoint, item.file, item.type);
    }
  }, [hasData, handleExport]);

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
  const topDays = useMemo(
    () => [...financials.dailyTrends].sort((a, b) => b.net - a.net).slice(0, 5),
    [financials.dailyTrends],
  );
  const maxDayNet = topDays[0]?.net || 1;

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

  const forecast = useMemo(() => {
    const trends = financials.dailyTrends;
    if (!hasData || !trends.length) return null;
    const window = trends.slice(-14);
    const n = window.length || 1;
    const avgRev = window.reduce((sum, point) => sum + point.rev, 0) / n;
    const avgExp = window.reduce((sum, point) => sum + point.exp, 0) / n;
    const cumulative: Array<{ name: string; net: number }> = [];
    let acc = 0;
    for (let i = 1; i <= 30; i += 1) {
      acc += avgRev - avgExp;
      if (i % 3 === 0 || i === 30) cumulative.push({ name: t("finFeat.cumulativeDay", { n: i }), net: Math.round(acc) });
    }
    return {
      avgRev,
      avgExp,
      projRev: avgRev * 30,
      projExp: avgExp * 30,
      projNet: (avgRev - avgExp) * 30,
      basisDays: n,
      cumulative,
    };
  }, [hasData, financials.dailyTrends, t]);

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
    handleCancelTarget,
    handleExport,
    handleExportAll,
    handleExportDay,
    handleExportCategory,
    handleExportPayment,
    closeDrill,
    handleInspectAnomalyDay,
  };
}

function monthKeyOfDate(iso: string): string {
  return iso.slice(0, 7);
}

export default useFinancialReports;
