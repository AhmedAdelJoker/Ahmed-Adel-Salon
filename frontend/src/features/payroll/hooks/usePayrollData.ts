import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import toast from "react-hot-toast";
import { useTranslation } from "react-i18next";

import api from "@/services/api";
import payrollService from "@/services/payrollService";
import salaryAdvanceService from "@/features/payroll/services/salaryAdvanceService";
import { adaptList, adaptObject } from "@/services/apiAdapter";
import { getApiErrorMessage } from "@/lib/core/utils";
import { pctGrowth } from "@/lib/money/financialAnalytics";

import type {
  AdvanceRecord,
  PayrollInsights,
  PayrollRecord,
  PayrollSummary,
  Period,
} from "@/types/payroll";
import type { EmployeeRecord } from "@/types/employee";
import { PRINT_PAGE_SIZE, prevPeriodOf, toNumber } from "./payrollMath";

export function usePayrollData({
  period,
  employeeIdFilter,
  setDataPeriod,
  page,
  size,
  debouncedSearch,
  statusFilter,
  sortParam,
  setTotalCount,
}: {
  period: Period;
  employeeIdFilter: string | null;
  setDataPeriod: React.Dispatch<React.SetStateAction<Period | null>>;
  page: number;
  size: number;
  debouncedSearch: string;
  statusFilter: string;
  sortParam: string;
  setTotalCount: React.Dispatch<React.SetStateAction<number>>;
}) {
  const { t, i18n } = useTranslation("owner");
  const [employees, setEmployees] = useState<EmployeeRecord[]>([]);
  const [payrolls, setPayrolls] = useState<PayrollRecord[]>([]);
  /**
   * Every payslip of the period, not just the current page.
   *
   * The staff snapshot used to look the employee up in the paginated rows, so
   * everyone outside the first page was shown a 0.00 net although their
   * payslip exists. This list is the period-wide source for that lookup.
   */
  const [periodRows, setPeriodRows] = useState<PayrollRecord[]>([]);
  /** Bumped after every mutation so the period-wide list is re-read too. */
  const [periodRowsToken, setPeriodRowsToken] = useState(0);
  const [advances, setAdvances] = useState<AdvanceRecord[]>([]);
  const [summary, setSummary] = useState<PayrollSummary | null>(null);
  const [prevSummary, setPrevSummary] = useState<PayrollSummary | null>(null);
  const [insights, setInsights] = useState<PayrollInsights | null>(null);
  const [insightsLoading, setInsightsLoading] = useState(true);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** Counts the requests so a late answer cannot overwrite a newer one. */
  const requestToken = useRef(0);

  const fetchData = useCallback(
    async (isRefresh = false) => {
      // Every request takes a number. An answer that arrives after a newer
      // request was sent is stale: applying it would put the previous period's
      // figures back on the screen.
      const token = ++requestToken.current;
      try {
        if (isRefresh) setRefreshing(true);
        else setLoading(true);
        setError(null);
        setInsightsLoading(true);
        // A refresh means a mutation happened: the period-wide list has to be
        // read again, otherwise the staff snapshot keeps the pre-mutation nets.
        if (isRefresh) setPeriodRowsToken((token) => token + 1);

        const baseParams = {
          month: period.month,
          year: period.year,
          employee_id: employeeIdFilter || undefined,
        };
        const listParams = {
          ...baseParams,
          page,
          page_size: size,
          q: debouncedSearch || undefined,
          status: statusFilter === "all" ? undefined : statusFilter,
          sort: sortParam,
        };
        const prev = prevPeriodOf(period);

        const [listRes, summaryRes, prevSummaryRes, insightsRes, advancesRes, employeesRes] =
          await Promise.all([
            payrollService.list(listParams),
            payrollService.summary(baseParams),
            payrollService
              .summary({ ...prev, employee_id: employeeIdFilter || undefined })
              .catch(() => null),
            payrollService.insights(baseParams).catch(() => null),
            salaryAdvanceService.list({
              is_deducted: false,
              employee_id: employeeIdFilter || undefined,
            }),
            api.get("/employees"),
          ]);

        if (token !== requestToken.current) return;

        const rows = adaptList<PayrollRecord>(listRes);
        setPayrolls(rows);
        // `normalizeListResponse` already promoted X-Total-Count into `total`;
        // reading headers from the normalized object would always fall back to
        // the current page length.
        setTotalCount(Number(listRes.total) || rows.length);
        setSummary(
          adaptObject<PayrollSummary>(summaryRes, {
            total_payroll: 0,
            total_employees: 0,
          }) as PayrollSummary,
        );
        setPrevSummary(
          prevSummaryRes
            ? (adaptObject<PayrollSummary>(prevSummaryRes, null) as PayrollSummary | null)
            : null,
        );
        setInsights(
          insightsRes
            ? (adaptObject<PayrollInsights>(insightsRes, null) as PayrollInsights | null)
            : null,
        );
        const pendingAdvances = adaptList<AdvanceRecord>(advancesRes)
          .slice()
          .sort(
            (a, b) =>
              new Date(String(a.advance_date || 0)).getTime() -
              new Date(String(b.advance_date || 0)).getTime(),
          );
        setAdvances(pendingAdvances);
        setEmployees(adaptList<EmployeeRecord>(employeesRes));
      } catch (err) {
        if (token !== requestToken.current) return;
        const message = getApiErrorMessage(err) || t("payroll.loadFailed");
        setError(message);
        toast.error(message);
      } finally {
        if (token === requestToken.current) {
          setLoading(false);
          setRefreshing(false);
          setInsightsLoading(false);
          // The screen now belongs to the period that was asked for, even when
          // the answer failed: the error banner is what the owner has to read.
          setDataPeriod({ month: period.month, year: period.year });
        }
      }
    },
    [
      period.month,
      period.year,
      employeeIdFilter,
      page,
      size,
      debouncedSearch,
      statusFilter,
      sortParam,
      i18n.language,
      // `t` is intentionally not a dependency: react-i18next can hand back a
      // new function identity while keys stream in, which would re-run the
      // fetch on every translation load. `i18n.language` is the actual input.
    ],
  );

  useEffect(() => {
    void fetchData(false);
  }, [fetchData]);

  /**
   * The whole period in one request.
   *
   * It is deliberately independent of the table filters: the staff snapshot
   * has to know every employee's net for the period, not only the rows the
   * current filter happens to leave on the page.
   */
  useEffect(() => {
    let cancelled = false;

    void (async () => {
      try {
        const response = await payrollService.list({
          month: period.month,
          year: period.year,
          page: 1,
          page_size: PRINT_PAGE_SIZE,
        });
        if (!cancelled) setPeriodRows(adaptList<PayrollRecord>(response));
      } catch {
        if (!cancelled) setPeriodRows([]);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [period.month, period.year, periodRowsToken]);

  /** Employee → their payslip for the period (the snapshot's source of truth). */
  const recordsByEmployee = useMemo(() => {
    const map = new Map<string, PayrollRecord>();
    for (const row of periodRows) {
      const key = String(row.employee_id ?? "");
      if (key) map.set(key, row);
    }
    return map;
  }, [periodRows]);

  /**
   * Employee → their pending advances.
   *
   * The staff cards and the advance form each summed the advances on their
   * own; one map serves both, so the two cannot disagree.
   */
  const advancesByEmployee = useMemo(() => {
    const map = new Map<string, number>();
    for (const advance of advances) {
      const key = String(advance.employee_id ?? "");
      if (!key) continue;
      map.set(key, (map.get(key) || 0) + toNumber(advance.amount));
    }
    return map;
  }, [advances]);

  const rawRows = Array.isArray(payrolls) ? payrolls : [];

  const growth = useMemo(() => {
    const current = toNumber(summary?.total_net_salary);
    const previous = toNumber(prevSummary?.total_net_salary);
    return pctGrowth(current, previous);
  }, [summary, prevSummary]);

  const paidPct = useMemo(() => {
    const total = toNumber(summary?.total_net_salary);
    const paid = toNumber(summary?.paid_total);
    return total > 0 ? Math.min(100, Math.round((paid / total) * 100)) : 0;
  }, [summary]);

  /**
   * The pending advances total — one derivation for the whole screen.
   *
   * The insights panel used to show the server's figure and the advances
   * header its own sum of the same rows; two derivations of one number, and
   * the two could disagree. Both read this one now. The rows behind it are
   * the server's pending advances (`is_deducted = false`), so the figure is
   * the database's.
   */
  const pendingAdvancesTotal = useMemo(
    () => advances.reduce((sum, advance) => sum + toNumber(advance.amount), 0),
    [advances],
  );
  return {
    employees,
    payrolls,
    periodRows,
    advances,
    summary,
    prevSummary,
    insights,
    insightsLoading,
    loading,
    refreshing,
    error,
    fetchData,
    rawRows,
    recordsByEmployee,
    advancesByEmployee,
    growth,
    paidPct,
    pendingAdvancesTotal,
  };
}
