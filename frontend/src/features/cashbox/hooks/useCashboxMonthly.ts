import { useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "react-hot-toast";
import cashboxService from "@/services/cashboxService";
import { getApiErrorMessage } from "@/lib/core/utils";
import { salonDayKey } from "@/lib/format/salonTime";
import { monthKey, shiftMonth } from "@/features/cashbox/utils/cashboxHelpers";
import type { CashboxMonthReport, CashboxMonthSummary } from "@/types/cashbox";

interface SelectedMonth {
  year: number;
  month: number;
}

interface UseCashboxMonthlyOptions {
  /** Controlled month. When provided, the hook no longer owns the selection. */
  selected?: SelectedMonth;
  /** Called whenever the user navigates months while controlled. */
  onSelect?: (month: SelectedMonth) => void;
  /** Gate the (heavier) month-report fetch until its surface is visible.
   * The month list stays unfenced: the ledger rail reads it on other tabs. */
  enabled?: boolean;
}

function currentSalonMonth(): SelectedMonth {
  const [year, month] = salonDayKey(new Date()).split("-").map(Number);
  const now = new Date();
  return {
    year: Number.isFinite(year) ? year : now.getFullYear(),
    month: Number.isFinite(month) ? month : now.getMonth() + 1,
  };
}

function sameMonth(a: SelectedMonth, b: SelectedMonth): boolean {
  return a.year === b.year && a.month === b.month;
}

function isAfter(a: SelectedMonth, b: SelectedMonth): boolean {
  return a.year > b.year || (a.year === b.year && a.month > b.month);
}

/**
 * Month-by-month vault statement (TanStack Query, Phase 2).
 *
 * The list is continuous and ends with the current salon month, so the
 * previous/next controls always land on a real calendar month even when the
 * salon had no movement that month. The report itself is a per-month query:
 * navigating months hits the cache for visited months, and approval
 * invalidates the month list instead of hand-refetching both endpoints.
 */
export function useCashboxMonthly(options: UseCashboxMonthlyOptions = {}) {
  const { t } = useTranslation("owner");
  const queryClient = useQueryClient();
  const initial = useMemo(currentSalonMonth, []);
  const [ownedSelected, setOwnedSelected] = useState<SelectedMonth>(initial);
  const selected = options.selected ?? ownedSelected;
  const setSelected = options.onSelect ?? setOwnedSelected;
  const reportEnabled = options.enabled ?? true;

  const monthsQuery = useQuery({
    queryKey: ["cashbox", "months"],
    queryFn: () => cashboxService.getMonths(),
    staleTime: 60_000,
  });
  const months: CashboxMonthSummary[] = monthsQuery.data?.months ?? [];
  const currentYear = monthsQuery.data?.current_year || initial.year;
  const firstDataDate = monthsQuery.data?.first_data_date ?? null;
  // A failed months fetch used to be silent: the rail then showed only the
  // selected month, looking like an empty archive. Surfaced for the caller.
  const monthsError = monthsQuery.error
    ? getApiErrorMessage(monthsQuery.error, t("cashbox.monthlyLoadError"))
    : null;
  const refetchMonths = useCallback(() => {
    void monthsQuery.refetch();
  }, [monthsQuery]);
  const availableYears = useMemo(
    () => (monthsQuery.data?.available_years ?? []).map(Number),
    [monthsQuery.data],
  );

  const reportQuery = useQuery<CashboxMonthReport>({
    queryKey: ["cashbox", "month-report", selected.year, selected.month],
    queryFn: () => cashboxService.getMonthReport(selected.year, selected.month),
    enabled: reportEnabled,
  });
  const report = reportQuery.data ?? null;
  const loading = reportEnabled ? reportQuery.isLoading : false;
  const error = reportQuery.error ? getApiErrorMessage(reportQuery.error, t("cashbox.monthlyLoadError")) : null;

  const approveMutation = useMutation({
    mutationFn: (notes?: string) => cashboxService.approveMonth(selected.year, selected.month, notes),
    onSuccess: (data) => {
      queryClient.setQueryData(["cashbox", "month-report", selected.year, selected.month], data);
      void queryClient.invalidateQueries({ queryKey: ["cashbox", "months"] });
    },
  });

  const selectedIndex = months.findIndex((row) => sameMonth(row, selected));
  const current = currentSalonMonth();
  // `months` arrives oldest → newest. Older is the previous entry, newer is
  // the next one; treating the array as newest-first made "previous month"
  // disabled on the current month and "next month" walk backwards.
  const canGoOlder = selectedIndex === -1
    ? months.length > 0 && isAfter(selected, months[0])
    : selectedIndex > 0;
  const canGoNewer = selectedIndex === -1
    ? isAfter(current, selected)
    : selectedIndex < months.length - 1;

  const selectMonth = useCallback((next: SelectedMonth) => {
    if (!sameMonth(selected, next)) setSelected(next);
  }, [selected, setSelected]);

  const goOlder = useCallback(() => {
    if (selectedIndex > 0) {
      const next = months[selectedIndex - 1];
      if (next) setSelected({ year: next.year, month: next.month });
      return;
    }
    if (selectedIndex === -1) {
      // Outside the loaded list: step one month back but never walk past the
      // oldest archived month (the backend rejects years before 2000).
      const candidate = shiftMonth(selected.year, selected.month, -1);
      const oldest = months[0];
      setSelected(
        oldest && !isAfter(candidate, oldest)
          ? { year: oldest.year, month: oldest.month }
          : candidate,
      );
    }
  }, [months, selectedIndex, selected.year, selected.month, setSelected]);

  const goNewer = useCallback(() => {
    if (selectedIndex >= 0 && selectedIndex < months.length - 1) {
      const next = months[selectedIndex + 1];
      if (next) setSelected({ year: next.year, month: next.month });
      return;
    }
    if (selectedIndex === -1) {
      // Same clamp on the newest side.
      const candidate = shiftMonth(selected.year, selected.month, 1);
      const newest = months[months.length - 1];
      setSelected(
        newest && isAfter(candidate, newest)
          ? { year: newest.year, month: newest.month }
          : candidate,
      );
    }
  }, [months, selectedIndex, selected.year, selected.month, setSelected]);

  const refresh = useCallback(async () => {
    await Promise.all([
      monthsQuery.refetch(),
      ...(reportEnabled ? [reportQuery.refetch()] : []),
    ]);
  }, [monthsQuery, reportQuery, reportEnabled]);

  const approve = useCallback(
    async (notes?: string) => {
      try {
        await approveMutation.mutateAsync(notes);
        toast.success(t("cashbox.monthlyApproveSuccess"));
        return true;
      } catch (err) {
        const status = (err as { response?: { status?: number } })?.response?.status;
        const message =
          status === 409
            ? t("cashbox.monthlyApproveAlready")
            : status === 403
              ? t("cashbox.monthlyApproveForbidden")
              : status === 400
                ? t("cashbox.monthlyApproveNotReady")
                : getApiErrorMessage(err, t("cashbox.monthlyApproveError"));
        toast.error(message);
        return false;
      }
    },
    [approveMutation, t],
  );

  return {
    months,
    currentYear,
    firstDataDate,
    availableYears,
    monthsError,
    refetchMonths,
    selected,
    selectedKey: monthKey(selected.year, selected.month),
    report,
    loading,
    approving: approveMutation.isPending,
    error,
    canGoOlder,
    canGoNewer,
    selectMonth,
    goOlder,
    goNewer,
    refresh,
    approve,
  };
}

export type { SelectedMonth };

