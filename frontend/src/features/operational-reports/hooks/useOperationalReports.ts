import { useCallback, useEffect, useMemo, useRef, useState } from "react";






import type {
  OpPresetId,
  OpRange,
  OpTabId,
  OperationalUrlState,
} from "@/features/operational-reports/types";
import {
  longDayLabel,
} from "@/features/operational-reports/utils";
import { presetRange, previousRangeOf } from "@/features/operational-reports/presets";
import { useOperationalReportData } from "./useOperationalReportData";
import { useOperationalLedger } from "./useOperationalLedger";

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

export type { LedgerDirection } from "./useOperationalLedger";

export interface UseOperationalReportsOptions {
  enabled?: boolean;
  /** Range/tab/preset read from the URL on first render. */
  initialState?: Partial<OperationalUrlState>;
  /** Called on every user change so the page can sync the URL. */
  onStateChange?: (state: OperationalUrlState) => void;
}

export function useOperationalReports(options: UseOperationalReportsOptions = {}) {
  const enabled = options.enabled !== false;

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

  // H1: the URL is the source of truth for the whole visit, not just the
  // first render. The page hands in the state it reads from the URL on every
  // render, so Back presses, command-palette navigations and pasted links
  // re-apply here. The ref records what was applied last, which also stops
  // the echo of our own URL writes from bouncing back into state.
  const lastAppliedRef = useRef<OperationalUrlState>(initialRef.current);
  useEffect(() => {
    const incoming = options.initialState;
    if (!incoming) return;
    const previous = lastAppliedRef.current;
    const next: OperationalUrlState = { ...previous, ...incoming };
    lastAppliedRef.current = next;
    if (next.tab !== previous.tab) setActiveTab(next.tab);
    if (next.preset !== previous.preset) setPreset(next.preset);
    if (next.range.from !== previous.range.from || next.range.to !== previous.range.to) {
      setRange(next.range);
    }
  }, [options.initialState]);

  // The report-data slice (payload query, mapped sections, load flags,
  // failure toast, deltas, staff CSV). Called before the URL-out effect so
  // effect order stays: URL-in → report data → URL-out.
  const {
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
  } = useOperationalReportData({ range, enabled, autoRefresh });

  const compareRange = useMemo(() => previousRangeOf(range), [range]);

  // The page syncs this into the URL; a ref keeps a new callback identity
  // from re-running the effect (and from looping through setSearchParams).
  const onStateChangeRef = useRef(options.onStateChange);
  onStateChangeRef.current = options.onStateChange;
  useEffect(() => {
    onStateChangeRef.current?.({ range, preset, tab: activeTab });
  }, [range, preset, activeTab]);

  // The ledger slice (query, filters, debounce, page reset, CSV) lives in its
  // own hook, called after the URL-out effect to keep the original effect
  // order: URL-in → report data → URL-out → ledger effects.
  const {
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
  } = useOperationalLedger({ range, enabled, activeTab });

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

  const { refetch: refetchOperational } = operationalQuery;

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
    ledgerError,
    ledgerPage,
    setLedgerPage,
    ledgerPageSize,
    setLedgerPageSize: setLedgerPageSizeAndReset,
    ledgerQuery,
    setLedgerQuery,
    ledgerDirection,
    setLedgerDirection,
    // The label follows the LOADED payload, not the pending range state:
    // while a new range is still fetching, the header must describe the
    // numbers actually on screen (placeholder data keeps the old ones).
    rangeLabel: `${longDayLabel(body?.range?.from ?? range.from)} — ${longDayLabel(body?.range?.to ?? range.to)}`,
  };
}
