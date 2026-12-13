import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQuery, useQueryClient, keepPreviousData } from "@tanstack/react-query";
import { toast } from "react-hot-toast";
import cashboxService from "@/services/cashboxService";
import { adaptList, adaptObject } from "@/services/apiAdapter";
import { getApiErrorMessage } from "@/lib/core/utils";
import type {
  CashboxSummary,
  Transaction,
  CashboxTrendPoint,
  CashboxListParams,
  CreateCashTransactionPayload,
  CashboxInsights,
} from "@/types/cashbox";
import { emptySummary, insightsDaysFor, resolveScopeRange, type VaultPeriod } from "@/features/cashbox/utils/cashboxHelpers";

export type CashDirectionTab = "all" | "in" | "out" | "voided";

interface UseCashboxOptions {
  pageSize?: number;
  /** Anchor month for the month/year scope presets. */
  ledgerMonth?: { year: number; month: number };
}

function normalizeSummary(raw: unknown): CashboxSummary {
  const base = adaptObject<CashboxSummary>(raw, emptySummary()) ?? emptySummary();
  const empty = emptySummary();
  const num = (value: unknown, fallback: number) => {
    const n = Number(value ?? fallback);
    return Number.isFinite(n) ? n : fallback;
  };
  return {
    total_in: num(base.total_in, 0),
    total_out: num(base.total_out, 0),
    cash_balance: num(base.cash_balance, 0),
    today_sales: num(base.today_sales, 0),
    today_expenses: num(base.today_expenses, 0),
    today_net: num(base.today_net, 0),
    cash_in: num(base.cash_in, empty.cash_in),
    cash_out: num(base.cash_out, empty.cash_out),
    cash_balance_detail: num(base.cash_balance_detail, empty.cash_balance_detail),
    non_cash_in: num(base.non_cash_in, empty.non_cash_in),
    non_cash_out: num(base.non_cash_out, empty.non_cash_out),
    non_cash_balance: num(base.non_cash_balance, empty.non_cash_balance),
    cash_today_sales: num(base.cash_today_sales, empty.cash_today_sales),
    cash_today_expenses: num(base.cash_today_expenses, empty.cash_today_expenses),
    cash_today_net: num(base.cash_today_net, empty.cash_today_net),
    non_cash_today_sales: num(base.non_cash_today_sales, empty.non_cash_today_sales),
    non_cash_today_expenses: num(base.non_cash_today_expenses, empty.non_cash_today_expenses),
    non_cash_today_net: num(base.non_cash_today_net, empty.non_cash_today_net),
    drawer_balance: num(base.drawer_balance, empty.drawer_balance),
    drawer_open_shifts: num(base.drawer_open_shifts, 0),
    by_payment_method: base.by_payment_method ?? {},
    period_label: String(base.period_label ?? empty.period_label),
    period_start: base.period_start ?? null,
    period_end: base.period_end ?? null,
    period_in: num(base.period_in, 0),
    period_out: num(base.period_out, 0),
    period_net: num(base.period_net, 0),
    period_cash_in: num(base.period_cash_in, 0),
    period_cash_out: num(base.period_cash_out, 0),
    period_cash_net: num(base.period_cash_net, 0),
    period_non_cash_in: num(base.period_non_cash_in, 0),
    period_non_cash_out: num(base.period_non_cash_out, 0),
    period_non_cash_net: num(base.period_non_cash_net, 0),
  };
}

function normalizeTrend(raw: unknown): CashboxTrendPoint[] {
  if (!Array.isArray(raw)) return [];
  return (raw as unknown[]).map((p) => {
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
}

/**
 * Cashbox page data (TanStack Query, Phase 2).
 *
 * Two queries — the scoped overview (summary + trend + drawer + insights in
 * one call) and the paginated ledger — keyed by the resolved scope range,
 * so socket invalidations on ["cashbox"] and filter changes share one cache
 * instead of the old hand-rolled fetch/effect web (which refetched every
 * surface on every tab switch and double-fired under StrictMode).
 * Mutations invalidate the whole cashbox namespace: a booked movement moves
 * the summary, the ledger and possibly the month statement at once.
 */
export function useCashbox(options: UseCashboxOptions = {}) {
  const { t } = useTranslation("owner");
  const queryClient = useQueryClient();
  const pageSize = options.pageSize ?? 20;
  const ledgerMonth = options.ledgerMonth ?? { year: new Date().getFullYear(), month: new Date().getMonth() + 1 };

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
    const timer = setTimeout(() => {
      setDebouncedSearch(searchTerm.trim());
      setCurrentPage(1);
    }, 400);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  useEffect(() => {
    setCurrentPage(1);
  }, [direction, paymentMethod, typeFilter, startDate, endDate, period]);

  const insightDays = useMemo(
    () => insightsDaysFor(period, startDate, endDate),
    [period, startDate, endDate],
  );

  // Unified page scope: preset + anchor month resolve to ONE explicit range
  // consumed by the summary, the ledger and the CSV export alike.
  const scopeRange = useMemo(
    () =>
      resolveScopeRange(
        period,
        { year: ledgerMonth.year, month: ledgerMonth.month },
        startDate,
        endDate,
      ),
    [period, ledgerMonth.year, ledgerMonth.month, startDate, endDate],
  );

  const overviewQuery = useQuery({
    queryKey: ["cashbox", "overview", scopeRange.from ?? "", scopeRange.to ?? "", insightDays],
    queryFn: async () => {
      const pd = { from_date: scopeRange.from, to_date: scopeRange.to };
      // One overview call carries summary + stats + insights; the summary
      // fallback only fires when the payload truly lacks it.
      const overview = await cashboxService.getOverview({ ...pd, insights_days: insightDays });
      const sumRaw = overview?.summary ?? (await cashboxService.getSummary(pd));
      return { overview, sumRaw };
    },
    staleTime: 30_000,
  });

  const summary = useMemo(
    () => normalizeSummary(overviewQuery.data?.sumRaw),
    [overviewQuery.data],
  );
  const trend = useMemo(
    () => normalizeTrend(overviewQuery.data?.overview?.trend),
    [overviewQuery.data],
  );
  const insights = (overviewQuery.data?.overview?.insights as CashboxInsights | undefined) ?? null;
  const drawer = useMemo(() => {
    const d = overviewQuery.data?.overview?.drawer as Record<string, unknown> | undefined;
    if (d) {
      return {
        balance: Number(d.balance ?? 0),
        open_shifts: Number(d.open_shifts ?? 0),
        expected_cash: d.expected_cash != null ? Number(d.expected_cash) : null,
        opening_cash: d.opening_cash != null ? Number(d.opening_cash) : null,
      };
    }
    const sumRaw = overviewQuery.data?.sumRaw as Record<string, unknown> | undefined;
    return {
      balance: Number(sumRaw?.drawer_balance ?? 0),
      open_shifts: Number(sumRaw?.drawer_open_shifts ?? 0),
      expected_cash: null,
      opening_cash: null,
    };
  }, [overviewQuery.data]);

  const transactionsQuery = useQuery({
    queryKey: [
      "cashbox", "transactions",
      scopeRange.from ?? "", scopeRange.to ?? "",
      debouncedSearch, direction, paymentMethod, typeFilter, currentPage, pageSize,
    ],
    queryFn: async () => {
      const params: CashboxListParams = {
        limit: pageSize,
        page: currentPage,
        from_date: scopeRange.from,
        to_date: scopeRange.to,
      };
      if (debouncedSearch) params.q = debouncedSearch;
      // Every total on this screen excludes voided movements, so the ledger
      // excludes them too — otherwise a voided payout still shows up under
      // the in/out tabs while the KPIs say it never happened.
      if (direction === "voided") {
        params.is_voided = true;
      } else {
        params.is_voided = false;
        if (direction === "in" || direction === "out") params.direction = direction;
      }
      if (paymentMethod !== "all") params.payment_method = paymentMethod;
      if (typeFilter !== "all") params.type = typeFilter;
      return cashboxService.listTransactions(params);
    },
    placeholderData: keepPreviousData,
    staleTime: 15_000,
  });

  const transactions = adaptList<Transaction>(transactionsQuery.data?.items ?? []);
  const totalCount = transactionsQuery.data?.total ?? 0;

  const refresh = useCallback(async () => {
    await Promise.all([overviewQuery.refetch(), transactionsQuery.refetch()]);
  }, [overviewQuery, transactionsQuery]);

  // Phase 0 idempotency: one key per manual-entry intent. A failed submit
  // keeps the key (retry replays the same intent); success or opening the
  // modal for a fresh entry rotates it (new intent).
  const cashCreateKeyRef = useRef<string>("");
  const rotateCashCreateKey = useCallback(() => {
    cashCreateKeyRef.current =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `cash-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }, []);

  const createMutation = useMutation({
    mutationFn: (payload: CreateCashTransactionPayload) =>
      cashboxService.createTransaction({
        ...payload,
        idempotency_key: payload.idempotency_key ?? cashCreateKeyRef.current,
      }),
    onSuccess: () => {
      rotateCashCreateKey();
      toast.success(t("cashbox.txCreateSuccess"));
      void queryClient.invalidateQueries({ queryKey: ["cashbox"] });
    },
  });

  const createTransaction = useCallback(
    async (payload: CreateCashTransactionPayload) => {
      try {
        if (!cashCreateKeyRef.current) rotateCashCreateKey();
        await createMutation.mutateAsync(payload);
        return true;
      } catch (err) {
        toast.error(getApiErrorMessage(err, t("cashbox.txCreateError")));
        return false;
      }
    },
    [createMutation, rotateCashCreateKey, t],
  );

  const voidMutation = useMutation({
    mutationFn: ({ id, reason }: { id: number | string; reason: string }) =>
      cashboxService.voidTransaction(id, reason),
    onSuccess: () => {
      toast.success(t("cashbox.voidSuccess"));
      void queryClient.invalidateQueries({ queryKey: ["cashbox"] });
    },
  });

  const voidTransaction = useCallback(
    async (id: number | string, reason: string) => {
      try {
        await voidMutation.mutateAsync({ id, reason });
        return true;
      } catch (err) {
        toast.error(getApiErrorMessage(err, t("cashbox.voidError")));
        return false;
      }
    },
    [voidMutation, t],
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
    setCurrentPage(1);
  }, []);

  const hasActiveFilters = Boolean(
    debouncedSearch || direction !== "all" || paymentMethod !== "all" || typeFilter !== "all",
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
    loading: transactionsQuery.isLoading,
    refreshing: overviewQuery.isRefetching || transactionsQuery.isRefetching,
    transactionsLoading: transactionsQuery.isFetching,
    statsLoading: overviewQuery.isLoading,
    error: overviewQuery.error ? getApiErrorMessage(overviewQuery.error, t("cashbox.loadError")) : null,
    transactionsError: transactionsQuery.error
      ? getApiErrorMessage(transactionsQuery.error, t("cashbox.txLoadError"))
      : null,
    lastUpdatedAt: overviewQuery.dataUpdatedAt ? new Date(overviewQuery.dataUpdatedAt).toISOString() : null,
    insights,
    insightsLoading: overviewQuery.isLoading,
    trend,
    drawer,
    scopeRange,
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
    rotateCashCreateKey,
    voidTransaction,
    downloadReceipt,
  };
}
