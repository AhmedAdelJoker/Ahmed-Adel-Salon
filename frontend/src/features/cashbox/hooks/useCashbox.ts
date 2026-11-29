import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "react-hot-toast";
import api from "@/services/api";
import cashboxService from "@/services/cashboxService";
import { adaptList, adaptObject } from "@/services/apiAdapter";
import { getApiErrorMessage } from "@/lib/core/utils";
import type {
  CashboxSummary,
  Transaction,
  CashboxTrendPoint,
  CashboxTypeBreakdown,
  PaymentMethodBreakdown,
  CashboxListParams,
  CreateCashTransactionPayload,
  CashboxInsights,
} from "@/types/cashbox";
import { emptySummary, insightsDaysFor, type VaultPeriod } from "@/features/cashbox/utils/cashboxHelpers";

export type CashDirectionTab = "all" | "in" | "out" | "voided";

interface UseCashboxOptions {
  pageSize?: number;
}

function normalizeSummary(raw: unknown): CashboxSummary {
  const base = adaptObject<CashboxSummary>(raw, emptySummary()) ?? emptySummary();
  const empty = emptySummary();
  const rec = base as unknown as Record<string, unknown>;
  return {
    total_in: Number(base.total_in ?? 0),
    total_out: Number(base.total_out ?? 0),
    cash_balance: Number(base.cash_balance ?? 0),
    today_sales: Number(base.today_sales ?? 0),
    today_expenses: Number(base.today_expenses ?? 0),
    today_net: Number(base.today_net ?? 0),
    cash_in: Number(rec.cash_in ?? empty.cash_in),
    cash_out: Number(rec.cash_out ?? empty.cash_out),
    cash_balance_detail: Number(rec.cash_balance_detail ?? empty.cash_balance_detail),
    non_cash_in: Number(rec.non_cash_in ?? empty.non_cash_in),
    non_cash_out: Number(rec.non_cash_out ?? empty.non_cash_out),
    non_cash_balance: Number(rec.non_cash_balance ?? empty.non_cash_balance),
    cash_today_sales: Number(rec.cash_today_sales ?? empty.cash_today_sales),
    cash_today_expenses: Number(rec.cash_today_expenses ?? empty.cash_today_expenses),
    cash_today_net: Number(rec.cash_today_net ?? empty.cash_today_net),
    non_cash_today_sales: Number(rec.non_cash_today_sales ?? empty.non_cash_today_sales),
    non_cash_today_expenses: Number(rec.non_cash_today_expenses ?? empty.non_cash_today_expenses),
    non_cash_today_net: Number(rec.non_cash_today_net ?? empty.non_cash_today_net),
    drawer_balance: Number(rec.drawer_balance ?? empty.drawer_balance),
    drawer_open_shifts: Number(rec.drawer_open_shifts ?? 0),
    by_payment_method: (rec.by_payment_method as Record<string, number>) ?? {},
    period_label: String(rec.period_label ?? empty.period_label),
    period_start: (rec.period_start as string | null) ?? null,
    period_end: (rec.period_end as string | null) ?? null,
    period_in: Number(rec.period_in ?? 0),
    period_out: Number(rec.period_out ?? 0),
    period_net: Number(rec.period_net ?? 0),
    period_cash_in: Number(rec.period_cash_in ?? 0),
    period_cash_out: Number(rec.period_cash_out ?? 0),
    period_cash_net: Number(rec.period_cash_net ?? 0),
    period_non_cash_in: Number(rec.period_non_cash_in ?? 0),
    period_non_cash_out: Number(rec.period_non_cash_out ?? 0),
    period_non_cash_net: Number(rec.period_non_cash_net ?? 0),
  };
}

function resolvePeriodDates(period: VaultPeriod, from: string, to: string): { from: string | null; to: string | null } {
  if (period === "all") return { from: null, to: null };
  if (period === "custom") return { from: from || null, to: to || null };
  // للباقي الباك يحسب المدة، لكن للجدول نحسب محلياً لنفس المدة لضمان التطابق
  const today = new Date();
  const fmt = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  if (period === "day") {
    const s = fmt(today);
    return { from: s, to: s };
  }
  if (period === "week") {
    const wd = today.getDay() === 0 ? 6 : today.getDay() - 1; // الاثنين بداية
    const start = new Date(today);
    start.setDate(today.getDate() - wd);
    return { from: fmt(start), to: fmt(today) };
  }
  if (period === "month") {
    const start = new Date(today.getFullYear(), today.getMonth(), 1);
    return { from: fmt(start), to: fmt(today) };
  }
  if (period === "year") {
    const start = new Date(today.getFullYear(), 0, 1);
    return { from: fmt(start), to: fmt(today) };
  }
  return { from: null, to: null };
}

export function useCashbox(options: UseCashboxOptions = {}) {
  const { t } = useTranslation("owner");
  const pageSize = options.pageSize ?? 20;

  const [summary, setSummary] = useState<CashboxSummary>(emptySummary());
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [statsLoading, setStatsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [trend, setTrend] = useState<CashboxTrendPoint[]>([]);
  const [breakdown, setBreakdown] = useState<CashboxTypeBreakdown[]>([]);
  const [breakdownOut, setBreakdownOut] = useState<CashboxTypeBreakdown[]>([]);
  const [byMethod, setByMethod] = useState<PaymentMethodBreakdown[]>([]);
  const [drawer, setDrawer] = useState<{ balance: number; open_shifts: number }>({ balance: 0, open_shifts: 0 });
  const [insights, setInsights] = useState<CashboxInsights | null>(null);
  const [insightsLoading, setInsightsLoading] = useState(true);

  const [searchTerm, setSearchTerm] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [direction, setDirection] = useState<CashDirectionTab>("all");
  const [paymentMethod, setPaymentMethod] = useState<string>("all");
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [period, setPeriod] = useState<VaultPeriod>("all");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [currentPage, setCurrentPage] = useState(1);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(searchTerm.trim());
      setCurrentPage(1);
    }, 400);
    return () => clearTimeout(t);
  }, [searchTerm]);

  useEffect(() => {
    setCurrentPage(1);
  }, [direction, paymentMethod, typeFilter, startDate, endDate, period]);

  const fetchSummaryAndStats = useCallback(async () => {
    try {
      setStatsLoading(true);
      setError(null);
      const pd = period === "custom" ? { from_date: startDate || undefined, to_date: endDate || undefined } : {};
      const stats = await cashboxService.getStats({ period, ...pd });
      const sumRaw = stats?.summary ?? (await cashboxService.getSummary({ period, ...pd }));
      setSummary(normalizeSummary(sumRaw));
      // The endpoint always returns the 7 trend points and the type split, so
      // there is no local fallback any more: the screen used to rebuild the
      // chart from one page of transactions, which drew a "week" out of the
      // last 20 rows. A failed request now shows the empty/error state.
      if (Array.isArray(stats?.trend) && stats.trend.length) {
        const normalized: CashboxTrendPoint[] = (stats.trend as unknown[]).map((p) => {
          const obj = p as Record<string, unknown>;
          return {
            date: String(obj.date ?? obj.name ?? ""),
            label: String(obj.label ?? obj.name ?? ""),
            in: Number(obj.in ?? 0),
            out: Number(obj.out ?? 0),
            net: Number(obj.net ?? 0),
            cash_in: Number(obj.cash_in ?? 0),
            non_cash_in: Number(obj.non_cash_in ?? 0),
          };
        });
        setTrend(normalized);
      } else {
        setTrend([]);
      }
      // The endpoint splits the type breakdown by direction: `breakdown_in`
      // answers "where the money comes in", `breakdown_out` answers "where it
      // went". Mixing them in one total made an expense look like a sale.
      const rawStats = stats as unknown as Record<string, unknown>;
      const breakdownIn = Array.isArray(rawStats.breakdown_in)
        ? (rawStats.breakdown_in as CashboxTypeBreakdown[])
        : Array.isArray(stats?.breakdown)
          ? (stats.breakdown as CashboxTypeBreakdown[])
          : [];
      const breakdownOut = Array.isArray(rawStats.breakdown_out)
        ? (rawStats.breakdown_out as CashboxTypeBreakdown[])
        : [];
      setBreakdown(breakdownIn);
      setBreakdownOut(breakdownOut);
      if (Array.isArray((stats as unknown as Record<string, unknown>)?.by_method)) {
        setByMethod((stats as unknown as Record<string, unknown>).by_method as PaymentMethodBreakdown[]);
      } else {
        setByMethod([]);
      }
      const d = (stats as unknown as Record<string, unknown>)?.drawer as Record<string, unknown> | undefined;
      if (d) {
        setDrawer({ balance: Number(d.balance ?? 0), open_shifts: Number(d.open_shifts ?? 0) });
      } else {
        setDrawer({ balance: Number((sumRaw as unknown as Record<string, unknown>)?.drawer_balance ?? 0), open_shifts: Number((sumRaw as unknown as Record<string, unknown>)?.drawer_open_shifts ?? 0) });
      }
    } catch (err) {
      // A broken vault screen is better than a plausible set of zeros; the
      // caller shows the retry card instead of fake empty KPIs.
      setError(getApiErrorMessage(err, t("cashbox.loadError")));
      toast.error(getApiErrorMessage(err, t("cashbox.loadError")));
    } finally {
      setStatsLoading(false);
    }
  }, [period, startDate, endDate, t]);

  const fetchTransactions = useCallback(
    async (opts: { silent?: boolean } = {}) => {
      try {
        if (opts.silent) setRefreshing(true);
        else setLoading(true);

        const pd = resolvePeriodDates(period, startDate, endDate);
        const params: CashboxListParams = {
          limit: pageSize,
          page: currentPage,
        };
        if (debouncedSearch) params.q = debouncedSearch;
        // Every total on this screen excludes voided movements, so the ledger
        // has to exclude them too — otherwise a voided payout still shows up
        // under the in/out tabs while the KPIs say it never happened.
        if (direction === "voided") {
          params.is_voided = true;
        } else {
          params.is_voided = false;
          if (direction === "in" || direction === "out") params.direction = direction;
        }
        if (paymentMethod !== "all") params.payment_method = paymentMethod;
        if (typeFilter !== "all") params.type = typeFilter;
        // فلترة المدة ديناميكية — لو period محدد نستخدم تواريخه، وإلا custom dates
        const from = pd.from ?? (startDate || undefined);
        const to = pd.to ?? (endDate || undefined);
        if (from) params.from_date = from;
        if (to) params.to_date = to;

        const { items, total } = await cashboxService.listTransactions(params);
        setTransactions(adaptList<Transaction>(items));
        // The endpoint sends X-Total-Count; the heuristic below stays as a
        // safety net for older proxies that strip headers.
        if (Number.isFinite(total) && total > 0) setTotalCount(total);
        else if (items.length < pageSize) setTotalCount((currentPage - 1) * pageSize + items.length);
        else setTotalCount((prev) => Math.max(prev, currentPage * pageSize + 1));
      } catch (err) {
        toast.error(getApiErrorMessage(err, t("cashbox.txLoadError")));
        setTransactions([]);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [pageSize, currentPage, debouncedSearch, direction, paymentMethod, typeFilter, startDate, endDate, period, t],
  );

  useEffect(() => {
    fetchTransactions();
  }, [fetchTransactions]);

  useEffect(() => {
    fetchSummaryAndStats();
  }, [fetchSummaryAndStats]);

  // The ledger pulse used to look back 30 days whatever the page was showing,
  // so the screen carried three different windows at once. Deriving the window
  // from the selected period keeps every figure on the page about the same
  // slice of the vault.
  const insightDays = useMemo(
    () => insightsDaysFor(period, startDate, endDate),
    [period, startDate, endDate],
  );

  const fetchInsights = useCallback(async () => {
    try {
      setInsightsLoading(true);
      const res = await api.get("/cashbox/insights", { params: { days: insightDays } });
      setInsights(res.data as CashboxInsights);
    } catch {
      setInsights(null);
    } finally {
      setInsightsLoading(false);
    }
  }, [insightDays]);

  useEffect(() => {
    void fetchInsights();
  }, [fetchInsights]);

  const refresh = useCallback(async () => {
    await Promise.all([fetchTransactions({ silent: true }), fetchSummaryAndStats(), fetchInsights()]);
  }, [fetchTransactions, fetchSummaryAndStats, fetchInsights]);

  const createTransaction = useCallback(
    async (payload: CreateCashTransactionPayload) => {
      try {
        await cashboxService.createTransaction(payload);
        toast.success(t("cashbox.txCreateSuccess"));
        await refresh();
        return true;
      } catch (err) {
        toast.error(getApiErrorMessage(err, t("cashbox.txCreateError")));
        return false;
      }
    },
    [refresh, t],
  );

  const downloadReceipt = useCallback(
    async (id: number | string) => {
      const toastId = "cash-receipt";
      try {
        toast.loading(t("cashbox.receiptLoading"), { id: toastId });
        const blob = await cashboxService.downloadReceiptPdf(id);
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `receipt_TX_${id}.pdf`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.URL.revokeObjectURL(url);
        toast.success(t("cashbox.receiptSuccess"), { id: toastId });
      } catch (err) {
        toast.error(getApiErrorMessage(err, t("cashbox.receiptError")), { id: toastId });
      }
    },
    [t],
  );

  const clearFilters = useCallback(() => {
    setSearchTerm("");
    setDebouncedSearch("");
    setDirection("all");
    setPaymentMethod("all");
    setTypeFilter("all");
    setPeriod("all");
    setStartDate("");
    setEndDate("");
    setCurrentPage(1);
  }, []);

  const hasActiveFilters = Boolean(
    debouncedSearch || startDate || endDate || direction !== "all" || paymentMethod !== "all" || typeFilter !== "all" || period !== "all",
  );

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  return {
    summary,
    transactions,
    totalCount,
    totalPages,
    currentPage,
    setCurrentPage,
    pageSize,
    loading,
    refreshing,
    statsLoading,
    error,
    insights,
    insightsLoading,
    trend,
    breakdown,
    breakdownOut,
    byMethod,
    drawer,
    searchTerm,
    setSearchTerm,
    debouncedSearch,
    direction,
    setDirection,
    paymentMethod,
    setPaymentMethod,
    typeFilter,
    setTypeFilter,
    period,
    setPeriod,
    startDate,
    setStartDate,
    endDate,
    setEndDate,
    hasActiveFilters,
    clearFilters,
    refresh,
    createTransaction,
    downloadReceipt,
  };
}
