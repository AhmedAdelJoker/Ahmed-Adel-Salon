import { useCallback, useEffect, useMemo, useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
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

interface PayrollBundle {
  periodApplied: Period;
  rows: PayrollRecord[];
  total: number;
  summary: PayrollSummary;
  prevSummary: PayrollSummary | null;
  insights: PayrollInsights | null;
  advances: AdvanceRecord[];
  employees: EmployeeRecord[];
}

const EMPTY_PAYROLLS: PayrollRecord[] = [];
const EMPTY_ADVANCES: AdvanceRecord[] = [];
const EMPTY_EMPLOYEES: EmployeeRecord[] = [];
const EMPTY_PERIOD_ROWS: PayrollRecord[] = [];

/**
 * Payroll screen data on React Query (Phase 5 migration).
 *
 * The hand-rolled fetch kept a request-token race guard, manual loading
 * flags and a period-sync gate. Query keys now own the staleness (a key
 * change fetches the new period while placeholder data keeps the screen
 * stable), invalidation replaces the refetch-after-mutation dance, and
 * `periodSynced` derives from the applied bundle + error state. The
 * public return contract is unchanged from the manual version.
 */
export function usePayrollData({
  period,
  employeeIdFilter,
  page,
  size,
  debouncedSearch,
  statusFilter,
  sortParam,
  setTotalCount,
}: {
  period: Period;
  employeeIdFilter: string | null;
  page: number;
  size: number;
  debouncedSearch: string;
  statusFilter: string;
  sortParam: string;
  setTotalCount: React.Dispatch<React.SetStateAction<number>>;
}) {
  const { t, i18n } = useTranslation("owner");
  const queryClient = useQueryClient();
  /** Bumped after every mutation so the period-wide list is re-read too. */
  const [periodRowsToken, setPeriodRowsToken] = useState(0);

  const query = useQuery({
    // i18n.language belongs to the key (as it belonged to the old fetch
    // deps): adapting payloads is language-aware, and `t` identity churn
    // must not refetch on every translation load.
    queryKey: [
      "payroll",
      period.month,
      period.year,
      employeeIdFilter,
      page,
      size,
      debouncedSearch,
      statusFilter,
      sortParam,
      i18n.language,
    ],
    placeholderData: keepPreviousData,
    queryFn: async (): Promise<PayrollBundle> => {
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

      const rows = adaptList<PayrollRecord>(listRes);
      const pendingAdvances = adaptList<AdvanceRecord>(advancesRes)
        .slice()
        .sort(
          (a, b) =>
            new Date(String(a.advance_date || 0)).getTime() -
            new Date(String(b.advance_date || 0)).getTime(),
        );
      return {
        periodApplied: { month: period.month, year: period.year },
        rows,
        // `normalizeListResponse` already promoted X-Total-Count into `total`;
        // reading headers from the normalized object would always fall back to
        // the current page length.
        total: Number(listRes.total) || rows.length,
        summary: adaptObject<PayrollSummary>(summaryRes, {
          total_payroll: 0,
          total_employees: 0,
        }) as PayrollSummary,
        prevSummary: prevSummaryRes
          ? (adaptObject<PayrollSummary>(prevSummaryRes, null) as PayrollSummary | null)
          : null,
        insights: insightsRes
          ? (adaptObject<PayrollInsights>(insightsRes, null) as PayrollInsights | null)
          : null,
        advances: pendingAdvances,
        employees: adaptList<EmployeeRecord>(employeesRes),
      };
    },
  });

  const bundle = query.data;

  // Pagination total lives with the filters state; keep it in sync.
  useEffect(() => {
    if (bundle) setTotalCount(bundle.total);
  }, [bundle, setTotalCount]);

  const errorMessage = query.error
    ? getApiErrorMessage(query.error) || t("payroll.loadFailed")
    : null;
  const { errorUpdatedAt } = query;
  useEffect(() => {
    if (errorUpdatedAt > 0 && query.error) {
      toast.error(getApiErrorMessage(query.error) || t("payroll.loadFailed"));
    }
  }, [errorUpdatedAt]);

  /**
   * The whole period in one request.
   *
   * It is deliberately independent of the table filters: the staff snapshot
   * has to know every employee's net for the period, not only the rows the
   * current filter happens to leave on the page.
   */
  const periodRowsQuery = useQuery({
    queryKey: ["payroll-period-rows", period.month, period.year, periodRowsToken],
    placeholderData: keepPreviousData,
    queryFn: async (): Promise<PayrollRecord[]> => {
      try {
        const response = await payrollService.list({
          month: period.month,
          year: period.year,
          page: 1,
          page_size: PRINT_PAGE_SIZE,
        });
        return adaptList<PayrollRecord>(response);
      } catch {
        return [];
      }
    },
  });
  const periodRows = periodRowsQuery.data ?? EMPTY_PERIOD_ROWS;

  const employees = bundle?.employees ?? EMPTY_EMPLOYEES;
  const payrolls = bundle?.rows ?? EMPTY_PAYROLLS;
  const advances = bundle?.advances ?? EMPTY_ADVANCES;
  const summary = bundle?.summary ?? null;
  const prevSummary = bundle?.prevSummary ?? null;
  const insights = bundle?.insights ?? null;

  const fetchData = useCallback(
    async (_isRefresh = false) => {
      // A refresh means a mutation happened: the period-wide list has to be
      // read again, otherwise the staff snapshot keeps pre-mutation nets.
      setPeriodRowsToken((token) => token + 1);
      await queryClient.invalidateQueries({ queryKey: ["payroll"] });
    },
    [queryClient],
  );

  /**
   * True when the figures on screen belong to the selected period.
   *
   * With placeholder data the applied bundle still carries the previous
   * period until the new key resolves; on error the screen belongs to the
   * error banner, so it counts as synced (no permanent skeleton).
   */
  const periodSynced =
    query.isError ||
    (bundle?.periodApplied.month === period.month &&
      bundle?.periodApplied.year === period.year);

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
    insightsLoading: query.isFetching,
    loading: query.isLoading,
    refreshing: query.isFetching && bundle !== undefined,
    error: errorMessage,
    fetchData,
    periodSynced,
    rawRows,
    recordsByEmployee,
    advancesByEmployee,
    growth,
    paidPct,
    pendingAdvancesTotal,
  };
}
