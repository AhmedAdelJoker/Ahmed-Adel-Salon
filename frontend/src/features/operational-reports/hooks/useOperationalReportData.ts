import { useCallback, useEffect, useMemo } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { toast } from "react-hot-toast";
import { useTranslation } from "react-i18next";

import api from "@/services/api";
import { downloadCsvFile } from "@/lib/money/financialAnalytics";

import type { OperationalReportPayload } from "@/features/operational-reports/apiTypes";
import type { OpRange, SourceFailures } from "@/features/operational-reports/types";
import { pctChange } from "@/features/operational-reports/utils";
import {
  mapAppointments,
  mapCash,
  mapInvoices,
  mapTarget,
} from "./operationalReportMappers";

/**
 * The report-data slice of the operational cockpit: the main payload query,
 * its mapped sections, load flags, the failure toast, comparison deltas and
 * the staff CSV export.
 *
 * Extracted verbatim from useOperationalReports (same behaviour, same effect
 * order: the caller must invoke this before its own URL-out effect). The hook
 * stays router-free like its parent.
 */
export function useOperationalReportData({
  range,
  enabled,
  autoRefresh,
}: {
  range: OpRange;
  enabled: boolean;
  autoRefresh: boolean;
}) {
  const { t } = useTranslation("owner");

  const operationalQuery = useQuery({
    queryKey: ["operational-reports", range.from, range.to],
    queryFn: async ({ signal }) => {
      const res = await api.get("/reports/operational", {
        params: { from_date: range.from, to_date: range.to, compare: true },
        signal,
      });
      return res?.data as OperationalReportPayload;
    },
    enabled,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    // React Query pauses the interval while the window is unfocused
    // (`refetchIntervalInBackground` defaults to false) — the same guard the
    // old visibility check implemented by hand.
    refetchInterval: autoRefresh ? 60_000 : false,
  });

  const body = operationalQuery.data ?? null;

  const failures = useMemo<SourceFailures>(
    () => ({
      cash: !body?.cash || Boolean(body.failures?.cash),
      invoices: !body?.invoices || Boolean(body.failures?.invoices),
      appointments: !body?.appointments || Boolean(body.failures?.appointments),
    }),
    [body],
  );

  const previousFailures = useMemo(
    () => ({
      cash: !body || !body.previous?.cash || Boolean(body.failures?.previous_cash),
      invoices: !body || !body.previous?.invoices || Boolean(body.failures?.previous_invoices),
    }),
    [body],
  );

  const cash = useMemo(() => mapCash(body?.cash), [body]);
  const previousCash = useMemo(() => mapCash(body?.previous?.cash), [body]);
  const invoices = useMemo(() => mapInvoices(body?.invoices), [body]);
  const previousInvoices = useMemo(() => mapInvoices(body?.previous?.invoices), [body]);
  const appointments = useMemo(() => mapAppointments(body?.appointments), [body]);
  const target = useMemo(() => mapTarget(body?.target), [body]);

  const loading = enabled && operationalQuery.isLoading;
  const refreshing = enabled && operationalQuery.isFetching && !operationalQuery.isLoading;
  const hasLoaded = operationalQuery.data !== undefined;
  const allFailed = !body || (failures.cash && failures.invoices && failures.appointments);
  const loadError = allFailed && operationalQuery.isFetched ? t("opRepHook.loadError") : null;

  const lastUpdated = useMemo(
    () => new Date(operationalQuery.dataUpdatedAt || Date.now()),
    [operationalQuery.dataUpdatedAt],
  );

  useEffect(() => {
    if (!enabled) return;
    if (operationalQuery.isError && !operationalQuery.data) {
      toast.error(t("opRepHook.loadFailedToast"));
    }
  }, [enabled, operationalQuery.isError, operationalQuery.data, t]);

  /** Deltas against the immediately preceding window of the same length. */
  const deltas = useMemo(() => {
    const cashReady = !failures.cash && !previousFailures.cash;
    const invoiceReady = !failures.invoices && !previousFailures.invoices;
    const accrual = failures.cash || failures.invoices ? null : invoices.revenue - cash.expenses;
    const previousAccrual =
      previousFailures.cash || previousFailures.invoices
        ? null
        : previousInvoices.revenue - previousCash.expenses;
    return {
      income: cashReady ? pctChange(cash.income, previousCash.income) : null,
      expenses: cashReady ? pctChange(cash.expenses, previousCash.expenses) : null,
      net: cashReady ? pctChange(cash.net, previousCash.net) : null,
      revenue: invoiceReady ? pctChange(invoices.revenue, previousInvoices.revenue) : null,
      count: invoiceReady ? pctChange(invoices.count, previousInvoices.count) : null,
      avgTicket: invoiceReady ? pctChange(invoices.avgTicket, previousInvoices.avgTicket) : null,
      customers: invoiceReady ? pctChange(invoices.customers, previousInvoices.customers) : null,
      services: invoiceReady ? pctChange(invoices.services, previousInvoices.services) : null,
      accrualProfit:
        accrual !== null && previousAccrual !== null ? pctChange(accrual, previousAccrual) : null,
    };
  }, [cash, previousCash, invoices, previousInvoices, failures, previousFailures]);

  const accrualProfit =
    failures.cash || failures.invoices ? null : invoices.revenue - cash.expenses;

  const exportPerformanceCsv = useCallback(() => {
    if (!invoices.staffRanking.length) {
      toast.error(t("opRepHook.exportEmpty"));
      return;
    }
    downloadCsvFile(
      `operational_staff_${range.from}_${range.to}`,
      [
        t("opRep.performance.csv.employee"),
        t("opRep.performance.csv.services"),
        t("opRep.performance.csv.invoices"),
        t("opRep.performance.csv.revenue"),
        t("opRep.performance.csv.commission"),
        t("opRep.performance.csv.avgTicket"),
      ],
      invoices.staffRanking.map((staff) => [
        staff.name,
        staff.services,
        staff.invoices,
        staff.revenue,
        staff.commission,
        staff.avgTicket,
      ]),
    );
    toast.success(t("opRepHook.exportSuccess"));
  }, [invoices.staffRanking, range.from, range.to, t]);

  return {
    operationalQuery,
    body,
    failures,
    previousFailures,
    cash,
    previousCash,
    invoices,
    previousInvoices,
    appointments,
    target,
    loading,
    refreshing,
    hasLoaded,
    loadError,
    lastUpdated,
    deltas,
    accrualProfit,
    exportPerformanceCsv,
  };
}
