import { useCallback, useEffect, useMemo, useState } from "react";
import { insightsDaysFor, resolveScopeRange, type VaultPeriod } from "@/features/cashbox/utils/cashboxHelpers";
import { useCashboxActions } from "@/features/cashbox/hooks/useCashboxActions";
import { useCashboxOverview } from "@/features/cashbox/hooks/useCashboxOverview";
import { useCashboxLedger } from "@/features/cashbox/hooks/useCashboxLedger";

export type CashDirectionTab = "all" | "in" | "out" | "voided";

/** Ledger page size (rows per server page) - the journal's row cap (CBX-011). */
export const CASHBOX_PAGE_SIZE = 20;

interface UseCashboxOptions {
  pageSize?: number;
  /** Anchor month for the month/year scope presets. */
  ledgerMonth?: { year: number; month: number };
}

/**
 * Cashbox page data facade (TanStack Query, Phase 2).
 *
 * Composes three focused hooks - useCashboxOverview (scoped summary/trend/
 * drawer/insights), useCashboxLedger (paginated transactions) and
 * useCashboxActions (idempotent entry, void, receipts) - and owns the filter
 * state, the debounce/page-reset effects, the resolved scope range and the
 * refresh composite. The public 41-key return contract is unchanged, so the
 * page and the hook tests see exactly the same shape (CBX-005 split).
 *
 * Both queries stay keyed by the resolved scope range, so socket invalidations
 * on ["cashbox"] and filter changes share one cache instead of the old
 * hand-rolled fetch/effect web (which refetched every surface on every tab
 * switch and double-fired under StrictMode). Mutations invalidate the whole
 * cashbox namespace: a booked movement moves the summary, the ledger and
 * possibly the month statement at once.
 */
export function useCashbox(options: UseCashboxOptions = {}) {
  const pageSize = options.pageSize ?? CASHBOX_PAGE_SIZE;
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

  const overview = useCashboxOverview({ scopeRange, insightDays });
  const ledger = useCashboxLedger({
    scopeRange,
    debouncedSearch,
    direction,
    paymentMethod,
    typeFilter,
    currentPage,
    pageSize,
  });

  const refresh = useCallback(async () => {
    await Promise.all([overview.refetch(), ledger.refetch()]);
  }, [overview, ledger]);

  const { rotateCashCreateKey, createTransaction, voidTransaction, downloadReceipt } = useCashboxActions();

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

  return {
    summary: overview.summary,
    transactions: ledger.transactions,
    totalCount: ledger.totalCount,
    totalPages: ledger.totalPages,
    currentPage,
    setCurrentPage,
    pageSize,
    loading: ledger.loading,
    refreshing: overview.isRefetching || ledger.isRefetching,
    transactionsLoading: ledger.transactionsLoading,
    statsLoading: overview.statsLoading,
    error: overview.error,
    transactionsError: ledger.transactionsError,
    lastUpdatedAt: overview.lastUpdatedAt,
    insights: overview.insights,
    insightsLoading: overview.insightsLoading,
    trend: overview.trend,
    drawer: overview.drawer,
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