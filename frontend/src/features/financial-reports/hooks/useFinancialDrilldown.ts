/**
 * Drill-down, server-side.
 *
 * One call to /reports/financial-drilldown per open panel, filtered by
 * the same scopes as the headline summary so rows reconcile with the
 * totals they were opened from (the old fetch-all-then-filter-in-browser
 * included drafts and keyed expenses by write moment, not business day).
 *
 * The panel fetches one bounded page (500) plus the true total; CSV
 * exports page through the same endpoint until complete.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "react-hot-toast";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";

import api from "@/services/api";
import { adaptObject } from "@/services/apiAdapter";
import { expenseCatLabelFor, paymentLabel } from "@/features/financial-reports/utils";
import { safeNum } from "@/features/financial-reports/hooks/financialSummaryMapper";
import { downloadCsvFile } from "@/lib/money/financialAnalytics";
import { salonDayKey } from "@/lib/format/salonTime";
import { getApiErrorMessage } from "@/lib/core/utils";
import type { ExpenseSlice, RawRow, TrendPoint } from "@/types/reports";

export interface UseFinancialDrilldownArgs {
  fromDate: string;
  toDate: string;
  dailyTrends: TrendPoint[];
  /** Current-period slices used to resolve ?drill=cat:<rawName> links. */
  categories: ExpenseSlice[];
  /** Current-period payment slices used to resolve ?drill=pay:<method>. */
  payments: Array<{ name: string; value: number }>;
}

import { parseDrillSpec, type DrillSpec } from "@/features/financial-reports/hooks/financialRange";

interface DrillPage {
  items: RawRow[];
  total: number;
}

interface DrillResponse {
  kind: string;
  invoices?: DrillPage;
  expenses?: DrillPage;
}

const EMPTY_PAGE: DrillPage = { items: [], total: 0 };
const DISPLAY_PAGE_SIZE = 500;
const EXPORT_PAGE_SIZE = 1000;
const EXPORT_MAX_PAGES = 20;

function dayKeyOf(v: unknown): string {
  return salonDayKey(v);
}

export function useFinancialDrilldown({ fromDate, toDate, dailyTrends, categories, payments }: UseFinancialDrilldownArgs) {
  const { t } = useTranslation("owner");
  const [searchParams] = useSearchParams();
  // Deep-link spec captured once at mount; resolved against the first
  // loaded period (the writer in the page may transiently clear the
  // param before resolution — the ref already owns the intent).
  const pendingSpecRef = useRef<DrillSpec | null>(parseDrillSpec(searchParams.get("drill")));
  const specConsumedRef = useRef(false);

  const [selectedDay, setSelectedDay] = useState<TrendPoint | null>(null);
  const [selectedExpenseCategory, setSelectedExpenseCategory] = useState<ExpenseSlice | null>(null);
  const [selectedPayment, setSelectedPayment] = useState<{ name: string; value: number } | null>(null);

  const [drill, setDrill] = useState<DrillResponse>({ kind: "", invoices: EMPTY_PAGE, expenses: EMPTY_PAGE });
  const [drillLoading, setDrillLoading] = useState(false);
  const [drillLoadingMore, setDrillLoadingMore] = useState(false);
  const [drillError, setDrillError] = useState<string | null>(null);
  const [drillReloadKey, setDrillReloadKey] = useState(0);
  const retryDrill = useCallback(() => setDrillReloadKey((value) => value + 1), []);

  // Resolve a ?drill= deep link once the period's data has landed.
  // Unresolvable links (another period's day/category/method) are
  // dropped silently — the page writer then removes the stale param.
  useEffect(() => {
    const spec = pendingSpecRef.current;
    if (!spec || specConsumedRef.current) return;
    if (!dailyTrends.length) return;
    specConsumedRef.current = true;
    pendingSpecRef.current = null;

    if (spec.kind === "day") {
      if (spec.rangeEnd && spec.rangeEnd > spec.date) {
        const points = dailyTrends.filter((p) => p.date >= spec.date && p.date <= spec.rangeEnd!);
        if (points.length) {
          setSelectedDay({
            name: points[0].label,
            date: spec.date,
            label: points[0].label,
            rev: points.reduce((s, p) => s + p.rev, 0),
            exp: points.reduce((s, p) => s + p.exp, 0),
            net: points.reduce((s, p) => s + p.net, 0),
            isBucket: true,
            rangeEnd: spec.rangeEnd,
          });
        }
      } else {
        const point = dailyTrends.find((p) => p.date === spec.date);
        if (point) setSelectedDay(point);
      }
      return;
    }
    if (spec.kind === "payment") {
      const slice = payments.find((p) => p.name === spec.method);
      if (slice) setSelectedPayment({ name: slice.name, value: slice.value });
      return;
    }
    const slice = categories.find((c) => (c.rawName ?? c.name) === spec.rawName);
    if (slice) setSelectedExpenseCategory(slice);
  }, [dailyTrends, categories, payments]);

  const drillKey = selectedDay
    ? `day:${selectedDay.date}${selectedDay.rangeEnd ? `:${selectedDay.rangeEnd}` : ""}`
    : selectedPayment
      ? `pay:${selectedPayment.name}`
      : selectedExpenseCategory
        ? `cat:${selectedExpenseCategory.rawName ?? selectedExpenseCategory.name}`
        : "";

  const drillParams = useCallback((): Record<string, string> | null => {
    if (selectedDay) {
      return {
        kind: "day",
        day: selectedDay.date,
        ...(selectedDay.isBucket && selectedDay.rangeEnd ? { range_end: selectedDay.rangeEnd } : {}),
      };
    }
    if (selectedPayment) {
      return { kind: "payment", from_date: fromDate, to_date: toDate, method: selectedPayment.name };
    }
    if (selectedExpenseCategory) {
      return {
        kind: "category",
        from_date: fromDate,
        to_date: toDate,
        category: selectedExpenseCategory.rawName ?? selectedExpenseCategory.name,
      };
    }
    return null;
  }, [selectedDay, selectedPayment, selectedExpenseCategory, fromDate, toDate]);

  const fetchDrill = useCallback(
    async (params: Record<string, string>, skip: number, limit: number): Promise<DrillResponse> => {
      const res = await api.get("/reports/financial-drilldown", {
        params: { ...params, skip, limit },
      });
      return (
        adaptObject<DrillResponse>(res, { kind: params.kind }) || { kind: params.kind }
      );
    },
    [],
  );

  useEffect(() => {
    const params = drillParams();
    if (!params) {
      setDrill({ kind: "", invoices: EMPTY_PAGE, expenses: EMPTY_PAGE });
      setDrillLoading(false);
      setDrillError(null);
      return;
    }
    let cancelled = false;
    const load = async () => {
      setDrillLoading(true);
      setDrillError(null);
      try {
        const data = await fetchDrill(params, 0, DISPLAY_PAGE_SIZE);
        if (!cancelled) setDrill(data);
      } catch (err) {
        if (!cancelled) {
          setDrill({ kind: params.kind, invoices: EMPTY_PAGE, expenses: EMPTY_PAGE });
          setDrillError(getApiErrorMessage(err, t("finFeat.drill.drillError")));
        }
      } finally {
        if (!cancelled) setDrillLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
    // drillKey captures the selection identity; params derive from it.
  }, [drillKey, drillReloadKey, fetchDrill, t]);

  /** Page through the endpoint until the full matching set is collected (CSV exports). */
  const fetchAll = useCallback(
    async (params: Record<string, string>): Promise<DrillResponse> => {
      const first = await fetchDrill(params, 0, EXPORT_PAGE_SIZE);
      // Both sections share one skip/limit ladder; loop the whole response.
      const invoices = [...(first.invoices?.items ?? [])];
      const expenses = [...(first.expenses?.items ?? [])];
      let skip = EXPORT_PAGE_SIZE;
      let pages = 1;
      const invTotal = first.invoices?.total ?? invoices.length;
      const expTotal = first.expenses?.total ?? expenses.length;
      while ((invoices.length < invTotal || expenses.length < expTotal) && pages < EXPORT_MAX_PAGES) {
        const next = await fetchDrill(params, skip, EXPORT_PAGE_SIZE);
        invoices.push(...(next.invoices?.items ?? []));
        expenses.push(...(next.expenses?.items ?? []));
        skip += EXPORT_PAGE_SIZE;
        pages += 1;
      }
      return {
        kind: first.kind,
        invoices: { items: invoices, total: invTotal },
        expenses: { items: expenses, total: expTotal },
      };
    },
    [fetchDrill],
  );

  const closeDrill = useCallback(() => {
    setSelectedDay(null);
    setSelectedExpenseCategory(null);
    setSelectedPayment(null);
  }, []);

  const handleInspectAnomalyDay = useCallback(
    (date: string) => {
      const trend = dailyTrends.find((d) => d.date === date);
      if (trend) {
        setSelectedExpenseCategory(null);
        setSelectedPayment(null);
        setSelectedDay(trend);
      }
    },
    [dailyTrends],
  );

  const dayInvoices = selectedDay ? (drill.invoices?.items ?? []) : [];
  const dayExpenses = selectedDay ? (drill.expenses?.items ?? []) : [];
  const paymentInvoices = selectedPayment ? (drill.invoices?.items ?? []) : [];
  const categoryMovements = selectedExpenseCategory ? (drill.expenses?.items ?? []) : [];

  /**
   * Append the next display page. Both sections share one skip ladder
   * (each starts at 0 with the same limit), so max(loaded) is the next
   * skip for either section; a completed section just returns empty.
   */
  const hasMoreDrill =
    (drill.invoices?.total ?? 0) > (drill.invoices?.items.length ?? 0) ||
    (drill.expenses?.total ?? 0) > (drill.expenses?.items.length ?? 0);

  const loadMoreDrill = useCallback(async () => {
    const params = drillParams();
    if (!params || drillLoadingMore) return;
    setDrillLoadingMore(true);
    try {
      const skip = Math.max(drill.invoices?.items.length ?? 0, drill.expenses?.items.length ?? 0);
      const next = await fetchDrill(params, skip, DISPLAY_PAGE_SIZE);
      setDrill((prev) => ({
        kind: prev.kind,
        invoices: {
          items: [...(prev.invoices?.items ?? []), ...(next.invoices?.items ?? [])],
          total: next.invoices?.total ?? prev.invoices?.total ?? 0,
        },
        expenses: {
          items: [...(prev.expenses?.items ?? []), ...(next.expenses?.items ?? [])],
          total: next.expenses?.total ?? prev.expenses?.total ?? 0,
        },
      }));
    } catch (err) {
      toast.error(getApiErrorMessage(err, t("finFeat.drill.drillError")));
    } finally {
      setDrillLoadingMore(false);
    }
  }, [drillParams, drill, drillLoadingMore, fetchDrill, t]);

  const dayInvoicesTotal = drill.invoices?.total ?? dayInvoices.length;
  const dayExpensesTotal = drill.expenses?.total ?? dayExpenses.length;
  const paymentTotal = drill.invoices?.total ?? paymentInvoices.length;
  const categoryTotal = drill.expenses?.total ?? categoryMovements.length;

  const handleExportDay = useCallback(async () => {
    if (!selectedDay) return;
    const params = drillParams();
    if (!params) return;
    const rangeSuffix =
      selectedDay.isBucket && selectedDay.rangeEnd
        ? `${selectedDay.date}_to_${selectedDay.rangeEnd}`
        : selectedDay.date;
    try {
      const all = await fetchAll(params);
      const rows: Array<Array<string | number>> = [];
      (all.invoices?.items ?? []).forEach((inv) => {
        rows.push([
          selectedDay.date,
          t("finFeat.row.invoice"),
          String(inv.id ?? ""),
          String(inv.client_name || inv.client_name_ar || ""),
          paymentLabel(String(inv.payment_method ?? ""), t),
          safeNum(inv.total_amount),
        ]);
      });
      (all.expenses?.items ?? []).forEach((e) => {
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
    } catch (err) {
      toast.error(getApiErrorMessage(err, t("finFeat.drill.drillError")));
    }
  }, [selectedDay, drillParams, fetchAll, t]);

  const handleExportCategory = useCallback(async () => {
    if (!selectedExpenseCategory) return;
    const params = drillParams();
    if (!params) return;
    try {
      const all = await fetchAll(params);
      const movements = all.expenses?.items ?? [];
      if (!movements.length) {
        toast.error(t("finFeat.toast.catExportEmpty"));
        return;
      }
      const rows = movements.map((e) => [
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
    } catch (err) {
      toast.error(getApiErrorMessage(err, t("finFeat.drill.drillError")));
    }
  }, [selectedExpenseCategory, drillParams, fetchAll, t]);

  const handleExportPayment = useCallback(async () => {
    if (!selectedPayment) return;
    const params = drillParams();
    if (!params) return;
    try {
      const all = await fetchAll(params);
      const invoices = all.invoices?.items ?? [];
      if (!invoices.length) {
        toast.error(t("finFeat.toast.payExportEmpty"));
        return;
      }
      const rows = invoices.map((inv) => [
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
    } catch (err) {
      toast.error(getApiErrorMessage(err, t("finFeat.drill.drillError")));
    }
  }, [selectedPayment, drillParams, fetchAll, fromDate, toDate, t]);

  return {
    selectedDay,
    setSelectedDay,
    selectedExpenseCategory,
    setSelectedExpenseCategory,
    selectedPayment,
    setSelectedPayment,
    dayInvoices,
    dayExpenses,
    dayInvoicesTotal,
    dayExpensesTotal,
    paymentInvoices,
    paymentTotal,
    categoryMovements,
    categoryTotal,
    drillLoading,
    drillLoadingMore,
    hasMoreDrill,
    loadMoreDrill,
    drillError,
    retryDrill,
    closeDrill,
    handleInspectAnomalyDay,
    handleExportDay,
    handleExportCategory,
    handleExportPayment,
  };
}
