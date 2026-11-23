import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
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
 * Month-by-month vault statement.
 *
 * The list is continuous and ends with the current salon month, so the
 * previous/next controls always land on a real calendar month even when the
 * salon had no movement that month. The report itself is fetched separately:
 * navigating months must not refetch the whole ledger.
 */
export function useCashboxMonthly() {
  const { t } = useTranslation("owner");
  const initial = useMemo(currentSalonMonth, []);
  const [months, setMonths] = useState<CashboxMonthSummary[]>([]);
  const [selected, setSelected] = useState<SelectedMonth>(initial);
  const [report, setReport] = useState<CashboxMonthReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [approving, setApproving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchMonths = useCallback(async () => {
    try {
      const data = await cashboxService.getMonths(36);
      setMonths(Array.isArray(data?.months) ? data.months : []);
    } catch {
      // The statement below still works without the strip; do not blank it.
      setMonths([]);
    }
  }, []);

  const fetchReport = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const data = await cashboxService.getMonthReport(selected.year, selected.month);
      setReport(data);
    } catch (err) {
      setError(getApiErrorMessage(err, t("cashbox.monthlyLoadError")));
      setReport(null);
    } finally {
      setLoading(false);
    }
  }, [selected.year, selected.month, t]);

  useEffect(() => {
    void fetchMonths();
  }, [fetchMonths]);

  useEffect(() => {
    void fetchReport();
  }, [fetchReport]);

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
    setSelected((previous) => (sameMonth(previous, next) ? previous : next));
  }, []);

  const goOlder = useCallback(() => {
    if (selectedIndex > 0) {
      const next = months[selectedIndex - 1];
      if (next) setSelected({ year: next.year, month: next.month });
      return;
    }
    if (selectedIndex === -1) {
      setSelected((previous) => shiftMonth(previous.year, previous.month, -1));
    }
  }, [months, selectedIndex]);

  const goNewer = useCallback(() => {
    if (selectedIndex >= 0 && selectedIndex < months.length - 1) {
      const next = months[selectedIndex + 1];
      if (next) setSelected({ year: next.year, month: next.month });
      return;
    }
    if (selectedIndex === -1) {
      setSelected((previous) => shiftMonth(previous.year, previous.month, 1));
    }
  }, [months, selectedIndex]);

  const refresh = useCallback(async () => {
    await Promise.all([fetchMonths(), fetchReport()]);
  }, [fetchMonths, fetchReport]);

  const approve = useCallback(
    async (notes?: string) => {
      try {
        setApproving(true);
        const data = await cashboxService.approveMonth(selected.year, selected.month, notes);
        setReport(data);
        await fetchMonths();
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
      } finally {
        setApproving(false);
      }
    },
    [selected.year, selected.month, fetchMonths, t],
  );

  return {
    months,
    selected,
    selectedKey: monthKey(selected.year, selected.month),
    report,
    loading,
    approving,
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
