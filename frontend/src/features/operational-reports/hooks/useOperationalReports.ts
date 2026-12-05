import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "react-hot-toast";
import { useTranslation } from "react-i18next";

import api from "@/services/api";
import { downloadCsvFile } from "@/lib/money/financialAnalytics";

import {
  EMPTY_APPOINTMENTS,
  EMPTY_CASH,
  EMPTY_INVOICES,
} from "@/features/operational-reports/aggregate";
import type {
  AppointmentSummary,
  CashSummary,
  InvoiceSummary,
  LedgerRow,
  NamedAmount,
  OpPresetId,
  OpRange,
  OpTabId,
  SourceFailures,
} from "@/features/operational-reports/types";
import {
  dayKeys,
  longDayLabel,
  pctChange,
  salonDayKey,
  shortDayLabel,
  shiftDayKey,
} from "@/features/operational-reports/utils";

/**
 * `/owner/reports` — the operational cockpit data layer.
 *
 * Phase 1 (Dec 2026): the numbers used to be reduced in the browser from
 * up to ~5,000 invoices + 6,000 cash movements + 6,000 appointments per
 * window, re-pulled every 60 seconds. They are now computed by
 * `GET /reports/operational` (app/services/operational_report.py) with the
 * exact same definitions — one request for current + previous windows.
 * This hook only maps the payload onto the view types the panels render,
 * and keeps the per-section degradation: a failed section shows its own
 * unavailable panels instead of blanking the page.
 *
 * `enabled: false` lets the reports hub mount this view lazily (the tab is
 * not on screen), so switching to الموظفين/اليومي costs no requests.
 */

type AnyRecord = Record<string, unknown>;

function pick(row: AnyRecord | null | undefined, ...keys: string[]): unknown {
  if (!row) return undefined;
  for (const key of keys) {
    if (row[key] !== undefined && row[key] !== null) return row[key];
  }
  return undefined;
}

function num(row: AnyRecord | null | undefined, ...keys: string[]): number {
  const value = Number(pick(row, ...keys));
  return Number.isFinite(value) ? value : 0;
}

function asRecord(value: unknown): AnyRecord | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as AnyRecord) : null;
}

function asArray(value: unknown): AnyRecord[] {
  return Array.isArray(value) ? (value as AnyRecord[]) : [];
}

function mapNamedAmounts(rows: unknown): NamedAmount[] {
  return asArray(rows).map((row) => {
    const labelKey = String(pick(row, "label_key", "labelKey", "key") ?? "");
    return { key: labelKey, labelKey, value: num(row, "value") };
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

function mapTarget(raw: unknown): OperationalTarget | null {
  const row = asRecord(raw);
  if (!row) return null;
  const monthlyTarget = num(row, "monthly_target", "monthlyTarget");
  if (monthlyTarget <= 0) return null;
  const nullable = (...keys: string[]) => {
    const value = pick(row, ...keys);
    return value === null || value === undefined ? null : Number(value);
  };
  return {
    monthlyTarget,
    rangeRevenue: num(row, "range_revenue", "rangeRevenue"),
    pct: nullable("pct"),
    expectedPct: nullable("expected_pct", "expectedPct"),
    paceDeltaPct: nullable("pace_delta_pct", "paceDeltaPct"),
    inSingleMonth: Boolean(pick(row, "in_single_month", "inSingleMonth")),
  };
}

function mapLedgerRow(entry: AnyRecord): LedgerRow {
  return {
    id: (pick(entry, "id") as string | number) ?? "",
    date: String(pick(entry, "date") ?? ""),
    time: String(pick(entry, "time") ?? ""),
    note: String(pick(entry, "note") ?? ""),
    category: String(pick(entry, "category") ?? ""),
    type: String(pick(entry, "type") ?? ""),
    typeLabelKey: String(pick(entry, "type_label_key", "typeLabelKey", "category") ?? ""),
    direction: pick(entry, "direction") === "in" ? "in" : "out",
    amount: num(entry, "amount"),
    method: String(pick(entry, "method") ?? ""),
    methodLabelKey: String(pick(entry, "method_label_key", "methodLabelKey") ?? ""),
    referenceNo: String(pick(entry, "reference_no", "referenceNo") ?? ""),
    voided: Boolean(pick(entry, "voided")),
  };
}

function mapCash(raw: unknown): CashSummary {
  const row = asRecord(raw);
  if (!row) return { ...EMPTY_CASH };
  return {
    income: num(row, "income"),
    expenses: num(row, "expenses"),
    net: num(row, "net"),
    marginPct: num(row, "margin_pct", "marginPct"),
    ownerDeposits: num(row, "owner_deposits", "ownerDeposits"),
    ownerWithdrawals: num(row, "owner_withdrawals", "ownerWithdrawals"),
    internalNet: num(row, "internal_net", "internalNet"),
    voidedCount: num(row, "voided_count", "voidedCount"),
    voidedValue: num(row, "voided_value", "voidedValue"),
    timeline: asArray(pick(row, "timeline")).map((day) => ({
      date: String(pick(day, "date") ?? ""),
      label: String(pick(day, "label") ?? shortDayLabel(String(pick(day, "date") ?? ""))),
      income: num(day, "income"),
      expenses: num(day, "expenses"),
      net: num(day, "net"),
    })),
    categories: mapNamedAmounts(pick(row, "categories")),
    methods: mapNamedAmounts(pick(row, "methods")),
    rows: asArray(pick(row, "rows")).map(mapLedgerRow),
    truncated: Boolean(pick(row, "truncated")),
    fetched: num(row, "fetched"),
    total: num(row, "total"),
  };
}

function mapInvoices(raw: unknown): InvoiceSummary {
  const row = asRecord(raw);
  if (!row) return { ...EMPTY_INVOICES };
  return {
    count: num(row, "count"),
    revenue: num(row, "revenue"),
    grossRevenue: num(row, "gross_revenue", "grossRevenue"),
    discount: num(row, "discount"),
    tax: num(row, "tax"),
    productCount: num(row, "product_count", "productCount"),
    productRevenue: num(row, "product_revenue", "productRevenue"),
    unattributedRevenue: num(row, "unattributed_revenue", "unattributedRevenue"),
    bridgeDifference: num(row, "bridge_difference", "bridgeDifference"),
    avgTicket: num(row, "avg_ticket", "avgTicket"),
    customers: num(row, "customers"),
    services: num(row, "services"),
    voided: num(row, "voided"),
    voidedValue: num(row, "voided_value", "voidedValue"),
    timeline: asArray(pick(row, "timeline")).map((day) => ({
      date: String(pick(day, "date") ?? ""),
      label: String(pick(day, "label") ?? shortDayLabel(String(pick(day, "date") ?? ""))),
      revenue: num(day, "revenue"),
      count: num(day, "count"),
    })),
    serviceRanking: asArray(pick(row, "service_ranking", "serviceRanking")).map((item) => ({
      id: (pick(item, "id") as number | null) ?? null,
      name: String(pick(item, "name") ?? ""),
      count: num(item, "count"),
      revenue: num(item, "revenue"),
    })),
    staffRanking: asArray(pick(row, "staff_ranking", "staffRanking")).map((item) => ({
      id: (pick(item, "id") as number | null) ?? null,
      name: String(pick(item, "name") ?? ""),
      revenue: num(item, "revenue"),
      services: num(item, "services"),
      invoices: num(item, "invoices"),
      commission: num(item, "commission"),
      avgTicket: num(item, "avg_ticket", "avgTicket"),
    })),
    paymentMethods: mapNamedAmounts(pick(row, "payment_methods", "paymentMethods")),
    truncated: Boolean(pick(row, "truncated")),
    fetched: num(row, "fetched"),
    total: num(row, "total"),
  };
}

function mapAppointments(raw: unknown): AppointmentSummary {
  const row = asRecord(raw);
  if (!row) return { ...EMPTY_APPOINTMENTS };
  return {
    booked: num(row, "booked"),
    completed: num(row, "completed"),
    cancelled: num(row, "cancelled"),
    noShow: num(row, "no_show", "noShow"),
    scheduled: num(row, "scheduled"),
    completionPct: num(row, "completion_pct", "completionPct"),
    attendancePct: num(row, "attendance_pct", "attendancePct"),
    cancelledPct: num(row, "cancelled_pct", "cancelledPct"),
    noShowPct: num(row, "no_show_pct", "noShowPct"),
    byHour: asArray(pick(row, "by_hour", "byHour")).map((item) => ({
      hour: String(pick(item, "hour") ?? ""),
      count: num(item, "count"),
    })),
    byStatus: asArray(pick(row, "by_status", "byStatus")).map((item) => ({
      status: String(pick(item, "status") ?? ""),
      count: num(item, "count"),
    })),
    truncated: Boolean(pick(row, "truncated")),
  };
}

export const OP_PRESETS: Array<{ id: OpPresetId; label: string }> = [
  { id: "today", label: "opRep.preset.today" },
  { id: "week", label: "opRep.preset.week" },
  { id: "month", label: "opRep.preset.month" },
  { id: "quarter", label: "opRep.preset.quarter" },
];

/**
 * Presets follow the salon calendar, not the browser's.
 *
 * The old code called `toDayKey(new Date())`, so an owner travelling outside
 * Africa/Cairo got a "Today" that disagreed with every figure on the page.
 */
export function presetRange(id: OpPresetId): OpRange {
  const to = salonDayKey(new Date()) || toFallback();
  if (id === "today") return { from: to, to };
  if (id === "week") return { from: shiftDayKey(to, -6), to };
  if (id === "quarter") return { from: shiftDayKey(to, -89), to };
  return { from: `${to.slice(0, 7)}-01`, to };
}

function toFallback(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(
    now.getDate(),
  ).padStart(2, "0")}`;
}

/**
 * The window immediately before the current one, of the same length.
 */
export function previousRangeOf(range: OpRange): OpRange {
  const length = dayKeys(range.from, range.to).length;
  if (!length) return { from: range.from, to: range.to };
  const prevEnd = shiftDayKey(range.from, -1);
  return { from: shiftDayKey(prevEnd, -(length - 1)), to: prevEnd };
}

export function useOperationalReports(options?: { enabled?: boolean }) {
  const enabled = options?.enabled !== false;
  const { t } = useTranslation("owner");

  const initial = useMemo(() => presetRange("week"), []);
  const [activeTab, setActiveTab] = useState<OpTabId>("overview");
  const [preset, setPreset] = useState<OpPresetId>("week");
  const [range, setRange] = useState<OpRange>(initial);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [lastUpdated, setLastUpdated] = useState(new Date());

  const [cash, setCash] = useState<CashSummary>(EMPTY_CASH);
  const [previousCash, setPreviousCash] = useState<CashSummary>(EMPTY_CASH);
  const [invoices, setInvoices] = useState<InvoiceSummary>(EMPTY_INVOICES);
  const [previousInvoices, setPreviousInvoices] = useState<InvoiceSummary>(EMPTY_INVOICES);
  const [appointments, setAppointments] = useState<AppointmentSummary>(EMPTY_APPOINTMENTS);
  const [target, setTarget] = useState<OperationalTarget | null>(null);

  // Ledger is server-paginated (`/reports/operational/ledger`): the tab
  // never pulls the whole window's movements into the browser again.
  const [ledgerRows, setLedgerRows] = useState<LedgerRow[]>([]);
  const [ledgerTotal, setLedgerTotal] = useState(0);
  const [ledgerVoidedCount, setLedgerVoidedCount] = useState(0);
  const [ledgerVoidedValue, setLedgerVoidedValue] = useState(0);
  const [ledgerLoading, setLedgerLoading] = useState(false);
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
  const [failures, setFailures] = useState<SourceFailures>({
    cash: false,
    invoices: false,
    appointments: false,
  });
  const [previousFailures, setPreviousFailures] = useState<Omit<SourceFailures, "appointments">>({
    cash: false,
    invoices: false,
  });

  const hasLoadedRef = useRef(false);
  const seqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const compareRange = useMemo(() => previousRangeOf(range), [range]);

  const fetchData = useCallback(async () => {
    if (!enabled) {
      setLoading(false);
      setRefreshing(false);
      return;
    }
    // A new request wins. Aborting also cancels the in-flight XHR instead of
    // letting it finish and overwrite the newer range.
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = (seqRef.current += 1);
    const { signal } = controller;

    if (hasLoadedRef.current) setRefreshing(true);
    else setLoading(true);
    setLoadError(null);

    let body: AnyRecord | null = null;
    try {
      const res = await api.get("/reports/operational", {
        params: { from_date: range.from, to_date: range.to, compare: true },
        signal,
      });
      body = asRecord(res?.data);
    } catch {
      body = null;
    }

    if (seq !== seqRef.current || signal.aborted) return;

    const failureFlags = asRecord(pick(body, "failures"));
    const flag = (...keys: string[]) => Boolean(pick(failureFlags, ...keys));

    const cashFailed = !body || !asRecord(pick(body, "cash")) || flag("cash");
    const invoiceFailed = !body || !asRecord(pick(body, "invoices")) || flag("invoices");
    const appointmentFailed = !body || !asRecord(pick(body, "appointments")) || flag("appointments");

    if (cashFailed && invoiceFailed && appointmentFailed) {
      setLoadError(t("opRepHook.loadError"));
      if (!hasLoadedRef.current) toast.error(t("opRepHook.loadFailedToast"));
    }

    setCash(mapCash(pick(body, "cash")));
    setTarget(mapTarget(pick(body, "target")));
    setInvoices(mapInvoices(pick(body, "invoices")));
    setAppointments(mapAppointments(pick(body, "appointments")));
    setFailures({ cash: cashFailed, invoices: invoiceFailed, appointments: appointmentFailed });

    const previous = asRecord(pick(body, "previous"));
    const previousBody = previous ?? {};
    const prevCashFailed = !body || !asRecord(pick(previousBody, "cash")) || flag("previous_cash", "previousCash");
    const prevInvoicesFailed =
      !body || !asRecord(pick(previousBody, "invoices")) || flag("previous_invoices", "previousInvoices");
    setPreviousCash(mapCash(pick(previousBody, "cash")));
    setPreviousInvoices(mapInvoices(pick(previousBody, "invoices")));
    setPreviousFailures({ cash: prevCashFailed, invoices: prevInvoicesFailed });

    setLastUpdated(new Date());
    setLoading(false);
    setRefreshing(false);
    setHasLoaded(true);
    hasLoadedRef.current = true;
  }, [enabled, range, t]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  useEffect(() => {
    if (!autoRefresh || !enabled) return;
    const id = window.setInterval(() => {
      // Refreshing a hidden tab burns requests and can race with the user's
      // own refresh when they come back.
      if (document.visibilityState === "visible") void fetchData();
    }, 60_000);
    return () => window.clearInterval(id);
  }, [autoRefresh, enabled, fetchData]);

  useEffect(
    () => () => {
      seqRef.current += 1;
      abortRef.current?.abort();
    },
    [],
  );

  useEffect(() => {
    const id = window.setTimeout(() => setDebouncedLedgerQuery(ledgerQuery), 350);
    return () => window.clearTimeout(id);
  }, [ledgerQuery]);

  // A range change restarts the ledger at page one.
  useEffect(() => {
    setLedgerPage(1);
  }, [range]);

  useEffect(() => {
    if (!enabled || activeTab !== "ledger") return;
    const controller = new AbortController();
    let cancelled = false;
    setLedgerLoading(true);
    api
      .get("/reports/operational/ledger", {
        params: {
          from_date: range.from,
          to_date: range.to,
          page: ledgerPage,
          page_size: ledgerPageSize,
          ...(debouncedLedgerQuery.trim() ? { q: debouncedLedgerQuery.trim() } : {}),
          ...(ledgerDirection !== "all" ? { direction: ledgerDirection } : {}),
        },
        signal: controller.signal,
      })
      .then((res) => {
        if (cancelled) return;
        const body = asRecord(res?.data) ?? {};
        setLedgerRows(asArray(pick(body, "items")).map(mapLedgerRow));
        setLedgerTotal(num(body, "total"));
        setLedgerVoidedCount(num(body, "voided_count", "voidedCount"));
        setLedgerVoidedValue(num(body, "voided_value", "voidedValue"));
      })
      .catch(() => {
        if (!cancelled) {
          setLedgerRows([]);
          setLedgerTotal(0);
        }
      })
      .finally(() => {
        if (!cancelled) setLedgerLoading(false);
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [activeTab, debouncedLedgerQuery, enabled, ledgerDirection, ledgerPage, ledgerPageSize, range]);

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
        const body = asRecord(res?.data) ?? {};
        const items = asArray(pick(body, "items")).map(mapLedgerRow);
        collected.push(...items);
        const total = num(body, "total");
        if (!items.length || collected.length >= total) break;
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
    refresh: fetchData,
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
