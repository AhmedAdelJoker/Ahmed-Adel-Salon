import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { toast } from "react-hot-toast";
import { useTranslation } from "react-i18next";

import api from "@/services/api";
import { downloadCsvFile } from "@/lib/money/financialAnalytics";

import {
  EMPTY_APPOINTMENTS,
  EMPTY_CASH,
  EMPTY_INVOICES,
} from "@/features/operational-reports/types";
import type {
  OperationalAppointmentsSectionDto,
  OperationalCashSectionDto,
  OperationalInvoicesSectionDto,
  OperationalLedgerPayload,
  OperationalLedgerRowDto,
  OperationalNamedAmountDto,
  OperationalReportPayload,
  OperationalTargetDto,
} from "@/features/operational-reports/apiTypes";
import type {
  AppointmentSummary,
  CashSummary,
  InvoiceSummary,
  LedgerRow,
  NamedAmount,
  OpPresetId,
  OpRange,
  OpTabId,
  OperationalUrlState,
  SourceFailures,
} from "@/features/operational-reports/types";
import {
  longDayLabel,
  pctChange,
  shortDayLabel,
} from "@/features/operational-reports/utils";
import { presetRange, previousRangeOf } from "@/features/operational-reports/presets";

/**
 * `/owner/reports` — the operational cockpit data layer.
 *
 * Phase 1 (Dec 2026): the numbers used to be reduced in the browser from
 * up to ~5,000 invoices + 6,000 cash movements + 6,000 appointments per
 * window, re-pulled every 60 seconds. They are now computed by
 * `GET /reports/operational` (app/services/operational_report.py) with the
 * exact same definitions — one request for current + previous windows.
 *
 * Phase A (Dec 2026): the hand-rolled fetch layer (seq/abort refs, manual
 * loading flags) was replaced by React Query, matching every other hot page
 * in the project. The hook stays router-free: the page owns the URL and
 * receives state through `onStateChange`, so the same hook is testable with
 * a plain QueryClient.
 *
 * Phase B (Dec 2026): the payload is typed end-to-end (apiTypes.ts mirrors
 * the Pydantic response models). The old snake/camel `pick()` fallbacks are
 * gone: a backend rename is a compile error, not a confident zero.
 *
 * `enabled: false` lets the reports hub mount this view lazily (the tab is
 * not on screen), so switching to الموظفين/اليومي costs no requests.
 */

/** A number the server may omit/null on a degraded section: never NaN. */
function n(value: number | null | undefined): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function mapNamedAmounts(rows: OperationalNamedAmountDto[] | undefined): NamedAmount[] {
  return (rows ?? []).map((row) => {
    const labelKey = row.label_key || row.key || "";
    return { key: labelKey, labelKey, value: n(row.value) };
  });
}

export type LedgerDirection = "all" | "in" | "out";

export interface OperationalTarget {
  monthlyTarget: number;
  rangeRevenue: number;
  pct: number | null;
  expectedPct: number | null;
  paceDeltaPct: number | null;
  inSingleMonth: boolean;
}

function mapTarget(row: OperationalTargetDto | null | undefined): OperationalTarget | null {
  if (!row) return null;
  const monthlyTarget = n(row.monthly_target);
  if (monthlyTarget <= 0) return null;
  return {
    monthlyTarget,
    rangeRevenue: n(row.range_revenue),
    pct: row.pct === null || row.pct === undefined ? null : Number(row.pct),
    expectedPct: row.expected_pct === null || row.expected_pct === undefined ? null : Number(row.expected_pct),
    paceDeltaPct:
      row.pace_delta_pct === null || row.pace_delta_pct === undefined ? null : Number(row.pace_delta_pct),
    inSingleMonth: Boolean(row.in_single_month),
  };
}

function mapLedgerRow(entry: OperationalLedgerRowDto): LedgerRow {
  return {
    id: entry.id,
    date: entry.date,
    time: entry.time,
    note: entry.note,
    category: entry.category,
    type: entry.type,
    typeLabelKey: entry.type_label_key || entry.category,
    direction: entry.direction === "in" ? "in" : "out",
    amount: n(entry.amount),
    method: entry.method,
    methodLabelKey: entry.method_label_key,
    referenceNo: entry.reference_no,
    voided: Boolean(entry.voided),
  };
}

function mapCash(row: OperationalCashSectionDto | null | undefined): CashSummary {
  if (!row) return { ...EMPTY_CASH };
  return {
    income: n(row.income),
    expenses: n(row.expenses),
    net: n(row.net),
    marginPct: n(row.margin_pct),
    ownerDeposits: n(row.owner_deposits),
    ownerWithdrawals: n(row.owner_withdrawals),
    internalNet: n(row.internal_net),
    voidedCount: n(row.voided_count),
    voidedValue: n(row.voided_value),
    timeline: (row.timeline ?? []).map((day) => ({
      date: day.date,
      label: day.label || shortDayLabel(day.date),
      income: n(day.income),
      expenses: n(day.expenses),
      net: n(day.net),
    })),
    categories: mapNamedAmounts(row.categories),
    methods: mapNamedAmounts(row.methods),
    rows: (row.rows ?? []).map(mapLedgerRow),
    truncated: Boolean(row.truncated),
    fetched: n(row.fetched),
    total: n(row.total),
  };
}

function mapInvoices(row: OperationalInvoicesSectionDto | null | undefined): InvoiceSummary {
  if (!row) return { ...EMPTY_INVOICES };
  return {
    count: n(row.count),
    revenue: n(row.revenue),
    grossRevenue: n(row.gross_revenue),
    discount: n(row.discount),
    tax: n(row.tax),
    productCount: n(row.product_count),
    productRevenue: n(row.product_revenue),
    unattributedRevenue: n(row.unattributed_revenue),
    bridgeDifference: n(row.bridge_difference),
    avgTicket: n(row.avg_ticket),
    customers: n(row.customers),
    services: n(row.services),
    voided: n(row.voided),
    voidedValue: n(row.voided_value),
    timeline: (row.timeline ?? []).map((day) => ({
      date: day.date,
      label: day.label || shortDayLabel(day.date),
      revenue: n(day.revenue),
      count: n(day.count),
    })),
    serviceRanking: (row.service_ranking ?? []).map((item) => ({
      id: item.id,
      name: item.name,
      count: n(item.count),
      revenue: n(item.revenue),
    })),
    staffRanking: (row.staff_ranking ?? []).map((item) => ({
      id: item.id,
      name: item.name,
      revenue: n(item.revenue),
      services: n(item.services),
      invoices: n(item.invoices),
      commission: n(item.commission),
      avgTicket: n(item.avg_ticket),
    })),
    paymentMethods: mapNamedAmounts(row.payment_methods),
    truncated: Boolean(row.truncated),
    fetched: n(row.fetched),
    total: n(row.total),
  };
}

function mapAppointments(
  row: OperationalAppointmentsSectionDto | null | undefined,
): AppointmentSummary {
  if (!row) return { ...EMPTY_APPOINTMENTS };
  return {
    booked: n(row.booked),
    completed: n(row.completed),
    cancelled: n(row.cancelled),
    noShow: n(row.no_show),
    scheduled: n(row.scheduled),
    completionPct: n(row.completion_pct),
    attendancePct: n(row.attendance_pct),
    cancelledPct: n(row.cancelled_pct),
    noShowPct: n(row.no_show_pct),
    byHour: (row.by_hour ?? []).map((item) => ({ hour: item.hour, count: n(item.count) })),
    byStatus: (row.by_status ?? []).map((item) => ({ status: item.status, count: n(item.count) })),
    truncated: Boolean(row.truncated),
  };
}

export interface UseOperationalReportsOptions {
  enabled?: boolean;
  /** Range/tab/preset read from the URL on first render. */
  initialState?: Partial<OperationalUrlState>;
  /** Called on every user change so the page can sync the URL. */
  onStateChange?: (state: OperationalUrlState) => void;
}

export function useOperationalReports(options: UseOperationalReportsOptions = {}) {
  const enabled = options.enabled !== false;
  const { t } = useTranslation("owner");

  const initialRef = useRef<OperationalUrlState>({
    range: presetRange("week"),
    preset: "week",
    tab: "overview",
    ...options.initialState,
  });
  const [activeTab, setActiveTab] = useState<OpTabId>(initialRef.current.tab);
  const [preset, setPreset] = useState<OpPresetId>(initialRef.current.preset);
  const [range, setRange] = useState<OpRange>(initialRef.current.range);
  const [autoRefresh, setAutoRefresh] = useState(true);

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

  const compareRange = useMemo(() => previousRangeOf(range), [range]);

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

  // The page syncs this into the URL; a ref keeps a new callback identity
  // from re-running the effect (and from looping through setSearchParams).
  const onStateChangeRef = useRef(options.onStateChange);
  onStateChangeRef.current = options.onStateChange;
  useEffect(() => {
    onStateChangeRef.current?.({ range, preset, tab: activeTab });
  }, [range, preset, activeTab]);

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

  const applyPreset = useCallback((id: OpPresetId) => {
    setPreset(id);
    setRange(presetRange(id));
  }, []);

  // Clamp the range instead of letting `from > to` produce an empty chart with
  // no explanation. The date inputs also carry min/max as a second guard.
  const setFrom = useCallback((from: string) => {
    if (!from) return;
    setPreset("custom");
    setRange((current) => ({ from, to: from > current.to ? from : current.to }));
  }, []);

  const setTo = useCallback((to: string) => {
    if (!to) return;
    setPreset("custom");
    setRange((current) => ({ from: current.from > to ? to : current.from, to }));
  }, []);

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

  const exportLedgerCsv = useCallback(async () => {
    // Export the whole FILTERED set (all pages), not the visible page: the
    // rows argument the table used to pass is gone in server mode.
    const collected: LedgerRow[] = [];
    const exportPageSize = 200;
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
        if (!items.length || collected.length >= n(pageBody?.total)) break;
      } catch {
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
    toast.success(t("opRepHook.exportSuccess"));
  }, [debouncedLedgerQuery, ledgerDirection, range.from, range.to, t]);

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

  const { refetch: refetchOperational } = operationalQuery;
  const { refetch: refetchLedger } = ledgerQueryResult;
  const refresh = useCallback(() => {
    void refetchOperational();
    if (activeTab === "ledger") void refetchLedger();
  }, [activeTab, refetchLedger, refetchOperational]);

  return {
    activeTab,
    setActiveTab,
    preset,
    applyPreset,
    range,
    setFrom,
    setTo,
    compareRange,
    loading,
    refreshing,
    hasLoaded,
    loadError,
    autoRefresh,
    setAutoRefresh,
    lastUpdated,
    cash,
    previousCash,
    invoices,
    previousInvoices,
    appointments,
    target,
    failures,
    previousFailures,
    deltas,
    accrualProfit,
    refresh,
    exportLedgerCsv,
    exportPerformanceCsv,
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
    rangeLabel: `${longDayLabel(range.from)} — ${longDayLabel(range.to)}`,
  };
}
