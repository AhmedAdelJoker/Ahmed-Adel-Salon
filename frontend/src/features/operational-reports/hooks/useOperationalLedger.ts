import { useCallback, useEffect, useMemo, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { toast } from "react-hot-toast";
import { useTranslation } from "react-i18next";

import api from "@/services/api";
import { downloadCsvFile } from "@/lib/money/financialAnalytics";

import type { OperationalLedgerPayload } from "@/features/operational-reports/apiTypes";
import type { LedgerRow, OpRange, OpTabId } from "@/features/operational-reports/types";
import { mapLedgerRow, n } from "./operationalReportMappers";

export type LedgerDirection = "all" | "in" | "out";

/**
 * The ledger slice of the operational cockpit: the server-paginated
 * movements query with its filters, the debounce and page-reset effects,
 * and the filtered CSV export.
 *
 * Extracted verbatim from useOperationalReports (same behaviour). The caller
 * must invoke this after its URL-out effect so the debounce and page-reset
 * effects keep their original position in the effect order.
 */
export function useOperationalLedger({
  range,
  enabled,
  activeTab,
}: {
  range: OpRange;
  enabled: boolean;
  activeTab: OpTabId;
}) {
  const { t } = useTranslation("owner");
  // Ledger is server-paginated (`/reports/operational/ledger`): the tab
  // never pulls the whole window's movements into the browser again.
  const [ledgerPage, setLedgerPage] = useState(1);
  const [ledgerPageSize, setLedgerPageSize] = useState(15);
  const [ledgerQuery, setLedgerQueryState] = useState("");
  const [debouncedLedgerQuery, setDebouncedLedgerQuery] = useState("");
  const [ledgerDirection, setLedgerDirectionState] = useState<LedgerDirection>("all");

  const setLedgerQuery = useCallback((value: string) => {
    setLedgerQueryState(value);
    setLedgerPage(1);
  }, []);
  const setLedgerDirection = useCallback((value: LedgerDirection) => {
    setLedgerDirectionState(value);
    setLedgerPage(1);
  }, []);
  const setLedgerPageSizeAndReset = useCallback((size: number) => {
    setLedgerPageSize(size);
    setLedgerPage(1);
  }, []);

  useEffect(() => {
    const id = window.setTimeout(() => setDebouncedLedgerQuery(ledgerQuery), 350);
    return () => window.clearTimeout(id);
  }, [ledgerQuery]);

  // A range change restarts the ledger at page one.
  useEffect(() => {
    setLedgerPage(1);
  }, [range]);

  const ledgerQueryResult = useQuery({
    queryKey: [
      "operational-ledger",
      range.from,
      range.to,
      ledgerPage,
      ledgerPageSize,
      debouncedLedgerQuery,
      ledgerDirection,
    ],
    queryFn: async ({ signal }) => {
      const res = await api.get("/reports/operational/ledger", {
        params: {
          from_date: range.from,
          to_date: range.to,
          page: ledgerPage,
          page_size: ledgerPageSize,
          ...(debouncedLedgerQuery.trim() ? { q: debouncedLedgerQuery.trim() } : {}),
          ...(ledgerDirection !== "all" ? { direction: ledgerDirection } : {}),
        },
        signal,
      });
      return res?.data as OperationalLedgerPayload;
    },
    enabled: enabled && activeTab === "ledger",
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });

  const ledgerBody = ledgerQueryResult.data ?? null;
  const ledgerRows = useMemo(
    () => (ledgerBody?.items ?? []).map(mapLedgerRow),
    [ledgerBody],
  );
  const ledgerTotal = n(ledgerBody?.total);
  const ledgerVoidedCount = n(ledgerBody?.voided_count);
  const ledgerVoidedValue = n(ledgerBody?.voided_value);
  const ledgerLoading = ledgerQueryResult.isFetching;

  const exportLedgerCsv = useCallback(async () => {
    // Export the whole FILTERED set (all pages), not the visible page: the
    // rows argument the table used to pass is gone in server mode.
    const collected: LedgerRow[] = [];
    const exportPageSize = 200;
    let total = 0;
    let failed = false;
    for (let page = 1; page <= 100; page += 1) {
      try {
        const res = await api.get("/reports/operational/ledger", {
          params: {
            from_date: range.from,
            to_date: range.to,
            page,
            page_size: exportPageSize,
            ...(debouncedLedgerQuery.trim() ? { q: debouncedLedgerQuery.trim() } : {}),
            ...(ledgerDirection !== "all" ? { direction: ledgerDirection } : {}),
          },
        });
        const pageBody = res?.data as OperationalLedgerPayload;
        const items = (pageBody?.items ?? []).map(mapLedgerRow);
        collected.push(...items);
        total = n(pageBody?.total);
        if (!items.length || collected.length >= total) break;
      } catch {
        failed = true;
        break;
      }
    }
    if (!collected.length) {
      toast.error(t("opRepHook.exportEmpty"));
      return;
    }
    downloadCsvFile(
      `operational_ledger_${range.from}_${range.to}`,
      [
        t("opRepHook.cvs.date"),
        t("opRepHook.cvs.time"),
        t("opRepHook.cvs.label"),
        t("opRepHook.cvs.category"),
        t("opRepHook.cvs.type"),
        t("opRepHook.cvs.method"),
        t("opRepHook.cvs.value"),
        t("opRepHook.cvs.reference"),
        t("opRepHook.cvs.voided"),
      ],
      collected.map((row) => [
        row.date,
        row.time,
        row.note || t("opRepHook.noteFallback"),
        t(row.typeLabelKey),
        row.direction === "in" ? t("opRepHook.deposit") : t("opRepHook.expense"),
        t(row.methodLabelKey),
        row.amount,
        row.referenceNo,
        row.voided ? t("opRepHook.yes") : t("opRepHook.no"),
      ]),
    );
    // A file cut short by a failed page (or the 100-page cap) must never be
    // announced as a complete success.
    if (failed || collected.length < total) {
      toast(t("opRepHook.exportPartial", { count: collected.length, total }), { icon: "⚠️" });
    } else {
      toast.success(t("opRepHook.exportSuccess"));
    }
  }, [debouncedLedgerQuery, ledgerDirection, range.from, range.to, t]);

  const { refetch: refetchLedger } = ledgerQueryResult;
  // A failed ledger fetch used to render as a clean empty table; it is
  // surfaced to the panel now (cached rows stay when a refetch fails).
  const ledgerError = ledgerQueryResult.isError
    ? t("opRepHook.ledgerLoadError")
    : null;

  return {
    refetchLedger,
    ledgerError,
    ledgerRows,
    ledgerTotal,
    ledgerVoidedCount,
    ledgerVoidedValue,
    ledgerLoading,
    ledgerPage,
    setLedgerPage,
    ledgerPageSize,
    setLedgerPageSize: setLedgerPageSizeAndReset,
    ledgerQuery,
    setLedgerQuery,
    ledgerDirection,
    setLedgerDirection,
    exportLedgerCsv,
  };
}
