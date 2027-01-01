import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "react-hot-toast";
import api from "@/services/api";
import i18n from "@/i18n";
import { useAuth } from "@/context/AuthContext";
import {
  formatCurrency,
  getApiErrorMessage,
  safeNumber,
} from "@/lib/core/utils";
import { getCurrency } from "@/lib/core/currency";
import { getIntlLocale } from "@/lib/format/locale";
import {
  centsToMoney,
  invoiceId,
  moneyToCents,
} from "@/features/invoices";
import type {
  ArchiveComparison,
  ArchiveMonth,
  ArchiveSummary,
  MonthInvoice,
  MonthInvoicePage,
  MonthInvoiceFilterState,
} from "@/features/invoice-archive/types";
import { monthLabel } from "@/features/invoice-archive/monthLabel";

const MONTH_PAGE_SIZE = 200;

/**
 * F-09: default (inactive) invoice filter for one month. Frozen so identity
 * is stable — the refetch effect keys off object identity and the signature
 * below.
 */
export const EMPTY_MONTH_FILTERS: Readonly<MonthInvoiceFilterState> =
  Object.freeze({
    status: "all" as const,
    q: "",
    fromDate: "",
    toDate: "",
  });

/** Stable signature of a filter object, used to skip redundant refetches. */
function filtersSignature(filters: MonthInvoiceFilterState): string {
  return JSON.stringify([
    filters.status,
    filters.q,
    filters.fromDate,
    filters.toDate,
  ]);
}

function fmtLocalDate(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function daysInMonth(key: string) {
  const [year, month] = key.split("-").map(Number);
  return new Date(year, month, 0).getDate();
}

function escapeHtml(value: unknown) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function statusLabel(month: ArchiveMonth) {
  // i18n (IA-02): the hook is not a component, so use the global i18n instance
  // (same pattern as useInventoryData) rather than the useTranslation hook.
  if (month.status === "locked")
    return i18n.t("owner:invoiceArchive.monthLockedStatus");
  if (month.status === "partial")
    return i18n.t("owner:invoiceArchive.monthPartialStatus");
  return i18n.t("owner:invoiceArchive.monthOpenStatus");
}

function changeLabel(value: number | null) {
  if (value === null) return "—";
  return `${value > 0 ? "+" : ""}${value.toFixed(1)}%`;
}

/**
 * English-mode amount: neutral Latin digits + the salon currency CODE.
 * formatCurrency's label is language-independent (EGP always renders "ج.م"),
 * which would leak Arabic into the English PDF document; the ISO code is safe
 * in any language and still reflects the salon's configured currency.
 */
function formatAmountEn(value: unknown): string {
  const num = safeNumber(value, 0);
  const formatted = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(Math.abs(num));
  return `${num < 0 ? "-" : ""}${formatted} ${getCurrency().toUpperCase()}`;
}

export function useInvoiceArchive() {
  const { user } = useAuth();
  const canReopenMonth = ["OWNER", "ADMIN"].includes(
    String(user?.role ?? "").toUpperCase(),
  );
  // IA-03: the monthly archive is a React Query read. The previous hand-rolled
  // loadArchive + useEffect refired on every StrictMode remount; useQuery
  // dedupes/caches, and the mutations below simply refetch.
  const archiveQuery = useQuery({
    queryKey: ["invoices", "archive", "monthly"],
    queryFn: async () => {
      const response = await api.get("/invoices/archive/monthly");
      return (Array.isArray(response.data)
        ? response.data
        : []) as ArchiveMonth[];
    },
  });
  const months = archiveQuery.data ?? [];
  const loading = archiveQuery.isPending;
  const error = archiveQuery.isError
    ? getApiErrorMessage(
        archiveQuery.error,
        i18n.t("owner:invoiceArchive.loadError"),
      )
    : null;
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [monthInvoices, setMonthInvoices] = useState<
    Record<string, MonthInvoicePage>
  >({});
  // F-09: per-month invoice filters, keyed by month key so collapsing and
  // re-expanding a month keeps its filters. Unset months fall back to
  // EMPTY_MONTH_FILTERS.
  const [monthFilters, setMonthFiltersState] = useState<
    Record<string, MonthInvoiceFilterState>
  >({});
  // F-09: refetch guards. `lastFetchedFiltersSig` records the filter
  // signature each month's list was last fetched with; `monthRequestSeq`
  // drops stale responses when filters change mid-flight.
  const lastFetchedFiltersSig = useRef<Record<string, string>>({});
  const monthRequestSeq = useRef<Record<string, number>>({});
  const [invoicesLoading, setInvoicesLoading] = useState(false);
  const [loadingMoreKey, setLoadingMoreKey] = useState<string | null>(null);
  const [confirmClose, setConfirmClose] = useState<ArchiveMonth | null>(null);
  const [confirmReopen, setConfirmReopen] = useState<ArchiveMonth | null>(null);
  const [closingMonth, setClosingMonth] = useState<string | null>(null);
  const [reopeningMonth, setReopeningMonth] = useState<string | null>(null);
  const [selectedInvoice, setSelectedInvoice] = useState<MonthInvoice | null>(
    null,
  );
  const [monthDrafts, setMonthDrafts] = useState<Record<string, MonthInvoice[]>>(
    {},
  );
  const [draftsLoading, setDraftsLoading] = useState(false);
  const [busyDraftId, setBusyDraftId] = useState<string | number | null>(null);
  const [confirmDeleteDraft, setConfirmDeleteDraft] = useState<{
    monthKey: string;
    draft: MonthInvoice;
  } | null>(null);
  const [busyPdfId, setBusyPdfId] = useState<string | number | null>(null);

  const buildMonthRange = useCallback((key: string) => {
    const [year, month] = key.split("-").map(Number);
    return {
      from_date: fmtLocalDate(new Date(year, month - 1, 1)),
      to_date: fmtLocalDate(new Date(year, month, 0)),
    };
  }, []);

  // F-09: maps the UI filter state onto GET /invoices params. User dates are
  // clamped to the month boundaries (from = max(monthStart, fromDate),
  // to = min(monthEnd, toDate)) so results never spill into neighboring
  // months. `q` is only sent when non-empty. status "voided" maps to the
  // server's voided branch; "final" maps to any other non-empty value (the
  // server treats those as non-voided); "all" omits the parameter.
  const buildInvoiceFilterParams = useCallback(
    (
      key: string,
      filters: MonthInvoiceFilterState,
    ): Record<string, string> => {
      const range = buildMonthRange(key);
      const fromDate =
        filters.fromDate && filters.fromDate > range.from_date
          ? filters.fromDate
          : range.from_date;
      const toDate =
        filters.toDate && filters.toDate < range.to_date
          ? filters.toDate
          : range.to_date;
      const params: Record<string, string> = {
        from_date: fromDate,
        to_date: toDate,
      };
      const q = filters.q.trim();
      if (q) params.q = q;
      if (filters.status === "voided") params.status = "voided";
      else if (filters.status === "final") params.status = "final";
      return params;
    },
    [buildMonthRange],
  );

  // Refetch wrapper: the mutations call this (with a now-ignored `silent` flag)
  // to refresh the monthly archive after a close/reopen/finalize/delete.
  const loadArchive = useCallback(
    async (_silent = false) => {
      await archiveQuery.refetch();
    },
    [archiveQuery.refetch],
  );

  const fetchMonthInvoices = useCallback(
    async (
      key: string,
      skip = 0,
      filters: MonthInvoiceFilterState = EMPTY_MONTH_FILTERS,
    ): Promise<MonthInvoicePage> => {
      const response = await api.get("/invoices", {
        params: {
          ...buildInvoiceFilterParams(key, filters),
          skip,
          limit: MONTH_PAGE_SIZE,
          sort: "created_at",
          order: "desc",
        },
      });
      const raw = response.data;
      const items: MonthInvoice[] = Array.isArray(raw)
        ? raw
        : Array.isArray(raw?.items)
          ? raw.items
          : [];
      const total = Array.isArray(raw)
        ? items.length
        : Number(raw?.total ?? items.length);
      return { items, total };
    },
    [buildInvoiceFilterParams],
  );

  // F-09: refetches a month from page 0 with the given filters. Records the
  // filter signature (so the refetch effect does not fire twice for the same
  // filters) and bumps the per-month sequence so a slow stale response can
  // never overwrite a newer one.
  const runMonthFetch = useCallback(
    async (key: string, filters: MonthInvoiceFilterState) => {
      lastFetchedFiltersSig.current[key] = filtersSignature(filters);
      const seq = (monthRequestSeq.current[key] ?? 0) + 1;
      monthRequestSeq.current[key] = seq;
      try {
        setInvoicesLoading(true);
        const data = await fetchMonthInvoices(key, 0, filters);
        if (monthRequestSeq.current[key] !== seq) return;
        setMonthInvoices((previous) => ({ ...previous, [key]: data }));
      } catch (err) {
        if (monthRequestSeq.current[key] !== seq) return;
        toast.error(
          getApiErrorMessage(
            err,
            i18n.t("owner:invoiceArchive.loadMonthInvoicesFailed"),
          ),
        );
      } finally {
        if (monthRequestSeq.current[key] === seq) setInvoicesLoading(false);
      }
    },
    [fetchMonthInvoices],
  );

  const fetchMonthDrafts = useCallback(async (key: string) => {
    setDraftsLoading(true);
    try {
      const response = await api.get(`/invoices/archive/${key}/drafts`);
      const raw = response.data;
      return Array.isArray(raw) ? (raw as MonthInvoice[]) : [];
    } finally {
      setDraftsLoading(false);
    }
  }, []);

  const toggleExpand = useCallback(
    async (month: ArchiveMonth) => {
      if (expandedKey === month.key) {
        setExpandedKey(null);
        return;
      }
      setExpandedKey(month.key);
      // F-09: the month's persisted filters (the filter bar is keyed by
      // month, so collapsing/re-expanding keeps them). The list — fresh or
      // cached — must correspond to those filters.
      const filters = monthFilters[month.key] ?? EMPTY_MONTH_FILTERS;
      if (monthInvoices[month.key]) {
        // Cached list: refetch only if the persisted filters drifted from
        // what it was fetched with (e.g. a debounced search was interrupted
        // by collapsing the month).
        if (
          lastFetchedFiltersSig.current[month.key] !==
          filtersSignature(filters)
        ) {
          void runMonthFetch(month.key, filters);
        }
        return;
      }
      const seq = (monthRequestSeq.current[month.key] ?? 0) + 1;
      monthRequestSeq.current[month.key] = seq;
      lastFetchedFiltersSig.current[month.key] = filtersSignature(filters);
      try {
        setInvoicesLoading(true);
        const data = await fetchMonthInvoices(month.key, 0, filters);
        if (monthRequestSeq.current[month.key] !== seq) return;
        setMonthInvoices((previous) => ({ ...previous, [month.key]: data }));
        if (month.draft_count > 0 && !monthDrafts[month.key]) {
          const drafts = await fetchMonthDrafts(month.key);
          setMonthDrafts((previous) => ({ ...previous, [month.key]: drafts }));
        }
      } catch (err) {
        if (monthRequestSeq.current[month.key] !== seq) return;
        toast.error(
          getApiErrorMessage(err, i18n.t("owner:invoiceArchive.loadMonthInvoicesFailed")),
        );
        setExpandedKey(null);
      } finally {
        if (monthRequestSeq.current[month.key] === seq) {
          setInvoicesLoading(false);
        }
      }
    },
    [
      expandedKey,
      monthInvoices,
      monthFilters,
      monthDrafts,
      runMonthFetch,
      fetchMonthInvoices,
      fetchMonthDrafts,
    ],
  );

  const loadMoreInvoices = useCallback(
    async (month: ArchiveMonth) => {
      const existing = monthInvoices[month.key];
      if (!existing) return;
      // F-09: pagination must keep the month's active filters, otherwise
      // "load more" appends rows that the filter would have excluded.
      const filters = monthFilters[month.key] ?? EMPTY_MONTH_FILTERS;
      try {
        setLoadingMoreKey(month.key);
        const data = await fetchMonthInvoices(
          month.key,
          existing.items.length,
          filters,
        );
        setMonthInvoices((previous) => ({
          ...previous,
          [month.key]: {
            items: [...existing.items, ...data.items],
            total: data.total,
          },
        }));
      } catch (err) {
        toast.error(
          getApiErrorMessage(err, i18n.t("owner:invoiceArchive.loadMoreInvoicesFailed")),
        );
      } finally {
        setLoadingMoreKey(null);
      }
    },
    [monthInvoices, monthFilters, fetchMonthInvoices],
  );

  const refreshExpandedMonth = useCallback(
    async (key: string) => {
      if (expandedKey !== key) return;
      // F-09: post-mutation refreshes keep the month's active filters.
      const filters = monthFilters[key] ?? EMPTY_MONTH_FILTERS;
      lastFetchedFiltersSig.current[key] = filtersSignature(filters);
      const seq = (monthRequestSeq.current[key] ?? 0) + 1;
      monthRequestSeq.current[key] = seq;
      try {
        const data = await fetchMonthInvoices(key, 0, filters);
        if (monthRequestSeq.current[key] !== seq) return;
        setMonthInvoices((previous) => ({ ...previous, [key]: data }));
      } catch {
        if (monthRequestSeq.current[key] !== seq) return;
        setMonthInvoices((previous) => {
          const next = { ...previous };
          delete next[key];
          return next;
        });
      }
    },
    [expandedKey, monthFilters, fetchMonthInvoices],
  );

  // F-09: filter setters. `setMonthFilter` merges a patch (so the filter bar
  // can change one field at a time); `clearMonthFilters` resets the month to
  // the defaults — a no-op when nothing was set, so no refetch happens.
  const setMonthFilter = useCallback(
    (key: string, patch: Partial<MonthInvoiceFilterState>) => {
      setMonthFiltersState((previous) => ({
        ...previous,
        [key]: { ...(previous[key] ?? EMPTY_MONTH_FILTERS), ...patch },
      }));
    },
    [],
  );

  const clearMonthFilters = useCallback((key: string) => {
    setMonthFiltersState((previous) => {
      if (!(key in previous)) return previous;
      const next = { ...previous };
      delete next[key];
      return next;
    });
  }, []);

  // F-09: refetch the expanded month when its filters change. Status and
  // date changes fetch immediately; the free-text `q` is debounced by 400ms
  // (same pattern as CustomerArchive's debouncedSearch) so typing does not
  // fire a request per keystroke — except when `q` becomes empty (the user
  // cleared it), which applies immediately. The signature ref is the source
  // of truth for "already fetched": toggleExpand/runMonthFetch write it, and
  // this effect only fires on an actual change.
  const expandedFilters = expandedKey
    ? monthFilters[expandedKey] ?? EMPTY_MONTH_FILTERS
    : null;

  useEffect(() => {
    if (!expandedKey || !expandedFilters) return;
    const sig = filtersSignature(expandedFilters);
    if (lastFetchedFiltersSig.current[expandedKey] === sig) return;

    const previousSig = lastFetchedFiltersSig.current[expandedKey];
    const previous = previousSig
      ? (JSON.parse(previousSig) as string[])
      : null;
    const onlyQueryChanged =
      previous !== null &&
      previous[0] === expandedFilters.status &&
      previous[2] === expandedFilters.fromDate &&
      previous[3] === expandedFilters.toDate &&
      expandedFilters.q.trim() !== "";

    if (!onlyQueryChanged) {
      void runMonthFetch(expandedKey, expandedFilters);
      return;
    }
    const timer = window.setTimeout(() => {
      void runMonthFetch(expandedKey, expandedFilters);
    }, 400);
    return () => window.clearTimeout(timer);
  }, [expandedKey, expandedFilters, runMonthFetch]);

  const handleCloseMonth = useCallback(
    async (yearMonth: string) => {
      try {
        setClosingMonth(yearMonth);
        const response = await api.post(
          `/invoices/archive/monthly/${yearMonth}/close`,
        );
        toast.success(
          response.data?.message || i18n.t("owner:invoiceArchive.monthClosedSuccess"),
        );
        setConfirmClose(null);
        await loadArchive(true);
        await refreshExpandedMonth(yearMonth);
      } catch (err) {
        toast.error(
          getApiErrorMessage(err, i18n.t("owner:invoiceArchive.closeMonthFailed")),
        );
      } finally {
        setClosingMonth(null);
      }
    },
    [loadArchive, refreshExpandedMonth],
  );

  const handleReopenMonth = useCallback(
    async (yearMonth: string, reason: string) => {
      if (!canReopenMonth) {
        toast.error(i18n.t("owner:invoiceArchive.reopenOwnerOnly"));
        return;
      }
      const cleanReason = reason.trim();
      if (cleanReason.length < 3) {
        toast.error(i18n.t("owner:invoiceArchive.reopenReasonTooShort"));
        return;
      }
      if (cleanReason.length > 1000) {
        toast.error(i18n.t("owner:invoiceArchive.reopenReasonTooLong"));
        return;
      }
      try {
        setReopeningMonth(yearMonth);
        const response = await api.post(
          `/invoices/archive/monthly/${yearMonth}/reopen`,
          { reason: cleanReason },
        );
        toast.success(
          response.data?.message || i18n.t("owner:invoiceArchive.monthReopenedSuccess"),
        );
        setConfirmReopen(null);
        await loadArchive(true);
        await refreshExpandedMonth(yearMonth);
      } catch (err) {
        toast.error(
          getApiErrorMessage(err, i18n.t("owner:invoiceArchive.reopenMonthFailed")),
        );
      } finally {
        setReopeningMonth(null);
      }
    },
    [canReopenMonth, loadArchive, refreshExpandedMonth],
  );

  const refreshMonthDrafts = useCallback(
    async (key: string) => {
      try {
        const drafts = await fetchMonthDrafts(key);
        setMonthDrafts((previous) => ({ ...previous, [key]: drafts }));
      } catch {
        setMonthDrafts((previous) => {
          const next = { ...previous };
          delete next[key];
          return next;
        });
      }
    },
    [fetchMonthDrafts],
  );

  const handleFinalizeDraft = useCallback(
    async (monthKey: string, draft: MonthInvoice) => {
      const id = invoiceId(draft);
      if (!id) {
        toast.error(i18n.t("owner:invoiceArchive.draftIdMissing"));
        return;
      }
      try {
        setBusyDraftId(id);
        const response = await api.post(`/invoices/drafts/${id}/finalize`, {}, {
          headers: { "Idempotency-Key": crypto.randomUUID() },
        });
        toast.success(
          response.data?.invoice_no
            ? i18n.t("owner:invoiceArchive.draftFinalizedAs", { no: response.data.invoice_no })
            : i18n.t("owner:invoiceArchive.draftFinalized"),
        );
        await loadArchive(true);
        await refreshExpandedMonth(monthKey);
        await refreshMonthDrafts(monthKey);
      } catch (err) {
        toast.error(
          getApiErrorMessage(err, i18n.t("owner:invoiceArchive.finalizeFailed")),
        );
      } finally {
        setBusyDraftId(null);
      }
    },
    [loadArchive, refreshExpandedMonth, refreshMonthDrafts],
  );

  const handleDeleteDraft = useCallback(
    async (monthKey: string, draft: MonthInvoice) => {
      const id = invoiceId(draft);
      if (!id) {
        toast.error(i18n.t("owner:invoiceArchive.draftIdMissing"));
        return;
      }
      try {
        setBusyDraftId(id);
        await api.delete(`/invoices/drafts/${id}`);
        toast.success(i18n.t("owner:invoiceArchive.draftDeleted"));
        setConfirmDeleteDraft(null);
        await loadArchive(true);
        await refreshMonthDrafts(monthKey);
      } catch (err) {
        toast.error(
          getApiErrorMessage(err, i18n.t("owner:invoiceArchive.deleteDraftFailed")),
        );
      } finally {
        setBusyDraftId(null);
      }
    },
    [loadArchive, refreshMonthDrafts],
  );

  const summary = useMemo<ArchiveSummary | null>(() => {
    if (!months.length) return null;
    const totalRevenueCents = months.reduce(
      (sum, month) => sum + (moneyToCents(month.total_amount) ?? 0),
      0,
    );
    const totalInvoices = months.reduce(
      (sum, month) => sum + (month.invoice_count || 0),
      0,
    );
    const totalDrafts = months.reduce(
      (sum, month) => sum + (month.draft_count || 0),
      0,
    );
    const totalVoidedInvoices = months.reduce(
      (sum, month) => sum + (month.voided_count || 0),
      0,
    );
    const lockedMonths = months.filter(
      (month) => month.status === "locked",
    ).length;
    const partialMonths = months.filter(
      (month) => month.status === "partial",
    ).length;
    const best = [...months].sort(
      (a, b) => (moneyToCents(b.total_amount) ?? 0) - (moneyToCents(a.total_amount) ?? 0),
    )[0];
    return {
      totalRevenue: centsToMoney(totalRevenueCents),
      totalInvoices,
      totalDrafts,
      totalVoidedInvoices,
      lockedMonths,
      partialMonths,
      avg: centsToMoney(Math.round(totalRevenueCents / Math.max(1, months.length))),
      avgInvoice: centsToMoney(
        Math.round(totalRevenueCents / Math.max(1, totalInvoices)),
      ),
      voidRate: totalInvoices
        ? Math.round((totalVoidedInvoices / totalInvoices) * 100)
        : 0,
      best,
    };
  }, [months]);

  const maxRevenue = useMemo(
    () =>
      Math.max(
        ...months.map((month) => moneyToCents(month.total_amount) ?? 0),
        1,
      ),
    [months],
  );

  const comparison = useMemo<ArchiveComparison | null>(() => {
    if (months.length < 2) return null;
    const current = months[0];
    const previous = months[1];
    const currentCents = moneyToCents(current.total_amount) ?? 0;
    const previousCents = moneyToCents(previous.total_amount) ?? 0;
    const diffCents = currentCents - previousCents;
    const pct =
      previousCents > 0 ? (diffCents / previousCents) * 100 : null;
    return {
      current,
      previous,
      diff: centsToMoney(diffCents),
      pct,
      invDiff: (current.invoice_count || 0) - (previous.invoice_count || 0),
    };
  }, [months]);

  const filteredMonths = useMemo(() => {
    let list = months;
    if (statusFilter !== "all") {
      list = list.filter((month) => month.status === statusFilter);
    }
    const query = search.trim().toLowerCase();
    if (query) {
      list = list.filter(
        (month) =>
          `${month.label || ""} ${month.label_ar || ""}`
            .toLowerCase()
            .includes(query) ||
          (month.key || "").toLowerCase().includes(query),
      );
    }
    return list;
  }, [months, search, statusFilter]);

  const handleExportPDF = useCallback(() => {
    const rows = filteredMonths;
    if (!rows.length) {
      toast.error(i18n.t("owner:invoiceArchive.noMonthsToPrint"));
      return;
    }

    const totalRevenueCents = rows.reduce(
      (sum, month) => sum + (moneyToCents(month.total_amount) ?? 0),
      0,
    );
    const totalRevenue = centsToMoney(totalRevenueCents);
    const totalInvoices = rows.reduce(
      (sum, month) => sum + (month.invoice_count || 0),
      0,
    );
    const totalVoided = rows.reduce(
      (sum, month) => sum + (month.voided_count || 0),
      0,
    );
    const lockedCount = rows.filter((month) => month.is_locked).length;
    // Language follows the live UI, resolved exactly like monthLabel does:
    // Arabic keeps the historical RTL document verbatim, English renders an
    // LTR twin of the same report.
    const lng = (i18n.resolvedLanguage || i18n.language || "ar").toLowerCase();
    const isEnglish = lng.startsWith("en");
    // Deterministic per-language locale (ar-EG-u-nu-latn / en-US) rather than
    // getIntlLocale(lng): a region-tagged resolvedLanguage like "en-US" is not
    // in LOCALE_MAP and would silently fall back to the Arabic date format.
    const generatedAt = new Date().toLocaleString(
      getIntlLocale(isEnglish ? "en" : "ar"),
      { dateStyle: "long", timeStyle: "short" },
    );
    // Amounts: AR keeps formatCurrency's salon-currency label ("ج.م"); EN
    // uses neutral Latin digits + the currency code, because the currency
    // label is language-independent and would leak Arabic into the EN doc.
    const amount = (value: unknown) =>
      isEnglish ? formatAmountEn(value) : formatCurrency(value);
    const t = (key: string) => i18n.t(`owner:invoiceArchive.${key}`);
    // Interpolated strings go through i18n.t directly (same call shape as the
    // draftFinalizedAs toast above) so the placeholder types stay exact.
    // AR copy stays the hardcoded strings from before the i18n migration
    // (byte-identical output); EN resolves the same concepts through
    // invoiceArchive keys — new pdf* strings staged in
    // AUDIT_V3.1_HR_INVENTORY/i18n_staging/pdf.{ar,en}.json plus existing
    // keys whose values match the concept exactly (title, sales, voided,
    // voidedInvoicesLabel).
    const copy = isEnglish
      ? {
          docTitle: t("pdfTitle"),
          heading: t("title"),
          monthsNote: i18n.t("owner:invoiceArchive.pdfMonthsNote", {
            count: rows.length,
          }),
          generatedAt: i18n.t("owner:invoiceArchive.pdfGeneratedAt", {
            date: generatedAt,
          }),
          cardTotalSales: t("pdfCardTotalSales"),
          cardFinalInvoices: t("pdfCardFinalInvoices"),
          cardVoided: t("voidedInvoicesLabel"),
          cardLockedMonths: t("pdfCardLockedMonths"),
          colMonth: t("pdfColMonth"),
          colStatus: t("pdfColStatus"),
          colInvoices: t("pdfColInvoices"),
          colSales: t("sales"),
          colVoided: t("voided"),
          colDrafts: t("pdfColDrafts"),
          colChange: t("pdfColChange"),
          footer: t("pdfFooterNote"),
        }
      : {
          docTitle: "تقرير أرشيف الفواتير",
          heading: "أرشيف الفواتير",
          monthsNote: `${rows.length} شهر في التقرير — كل الأرقام تستثني المسودات`,
          generatedAt: `تم الإنشاء: ${generatedAt}`,
          cardTotalSales: "إجمالي المبيعات",
          cardFinalInvoices: "الفواتير النهائية",
          cardVoided: "الفواتير الملغاة",
          cardLockedMonths: "الأشهر المقفلة",
          colMonth: "الشهر",
          colStatus: "الحالة",
          colInvoices: "الفواتير",
          colSales: "المبيعات",
          colVoided: "ملغاة",
          colDrafts: "مسودات",
          colChange: "التغير",
          footer:
            "تقرير آلي من نظام إدارة الصالون. «مقفل» تعني قفل الشهر فلا تعديل على فواتيره، و«ملغاة» تعني فاتورة أُلغيت منفردة. استخدم خيار «حفظ كـ PDF» من نافذة الطباعة.",
        };
    const tableRows = rows
      .map(
        (month) => `
          <tr>
            <td><strong>${escapeHtml(monthLabel(month))}</strong><span class="muted">${escapeHtml(month.key)}</span></td>
            <td>${escapeHtml(statusLabel(month))}</td>
            <td class="num" dir="ltr">${month.invoice_count}</td>
            <td class="num" dir="ltr">${amount(month.total_amount)}</td>
            <td class="num" dir="ltr">${month.voided_count}</td>
            <td class="num" dir="ltr">${month.draft_count}</td>
            <td class="num" dir="ltr">${escapeHtml(changeLabel(month.change_percent))}</td>
          </tr>`,
      )
      .join("");

    const printWindow = window.open(
      "",
      "archive_report",
      "width=1180,height=820",
    );
    if (!printWindow) {
      toast.error(i18n.t("owner:invoiceArchive.allowPopups"));
      return;
    }

    printWindow.document.open();
    printWindow.document.write(`<!doctype html>
      <html dir="${isEnglish ? "ltr" : "rtl"}" lang="${isEnglish ? "en" : "ar"}">
        <head>
          <meta charset="utf-8" />
          <title>${escapeHtml(copy.docTitle)}</title>
          <style>
            * { box-sizing: border-box; }
            body { margin: 0; padding: 28px; color: rgb(28, 25, 23); font-family: "Segoe UI", Tahoma, Arial, sans-serif; background: white; }
            .header { display: flex; justify-content: space-between; gap: 24px; border-bottom: 3px solid rgb(212, 175, 55); padding-bottom: 18px; }
            h1 { margin: 0 0 6px; font-size: 26px; }
            .muted { display: block; margin-top: 4px; color: rgb(120, 113, 108); font-size: 11px; }
            .date { color: rgb(87, 83, 78); font-size: 12px; text-align: end; }
            .summary { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin: 20px 0; }
            .card { border: 1px solid rgb(231, 229, 228); border-radius: 12px; padding: 12px 14px; background: rgb(250, 250, 249); }
            .card span { display: block; color: rgb(120, 113, 108); font-size: 10px; font-weight: 700; }
            .card strong { display: block; margin-top: 6px; font-size: 18px; }
            table { width: 100%; border-collapse: collapse; font-size: 12px; }
            th { background: rgb(28, 25, 23); color: rgb(245, 215, 110); padding: 9px 8px; text-align: start; font-size: 11px; }
            td { border-bottom: 1px solid rgb(231, 229, 228); padding: 9px 8px; text-align: start; }
            tr:nth-child(even) td { background: rgb(250, 250, 249); }
            .num { text-align: end; font-variant-numeric: tabular-nums; }
            .footer { margin-top: 18px; color: rgb(120, 113, 108); font-size: 10px; }
            @media print { body { padding: 0; } .card { break-inside: avoid; } tr { break-inside: avoid; } }
            @page { size: A4 landscape; margin: 12mm; }
          </style>
        </head>
        <body>
          <div class="header">
            <div>
              <h1>${escapeHtml(copy.heading)}</h1>
              <div class="muted">${escapeHtml(copy.monthsNote)}</div>
            </div>
            <div class="date">${escapeHtml(copy.generatedAt)}</div>
          </div>
          <div class="summary">
            <div class="card"><span>${escapeHtml(copy.cardTotalSales)}</span><strong dir="ltr">${amount(totalRevenue)}</strong></div>
            <div class="card"><span>${escapeHtml(copy.cardFinalInvoices)}</span><strong dir="ltr">${totalInvoices}</strong></div>
            <div class="card"><span>${escapeHtml(copy.cardVoided)}</span><strong dir="ltr">${totalVoided}</strong></div>
            <div class="card"><span>${escapeHtml(copy.cardLockedMonths)}</span><strong dir="ltr">${lockedCount} / ${rows.length}</strong></div>
          </div>
          <table>
            <thead>
              <tr>
                <th>${escapeHtml(copy.colMonth)}</th><th>${escapeHtml(copy.colStatus)}</th><th>${escapeHtml(copy.colInvoices)}</th><th>${escapeHtml(copy.colSales)}</th>
                <th>${escapeHtml(copy.colVoided)}</th><th>${escapeHtml(copy.colDrafts)}</th><th>${escapeHtml(copy.colChange)}</th>
              </tr>
            </thead>
            <tbody>${tableRows}</tbody>
          </table>
          <div class="footer">${escapeHtml(copy.footer)}</div>
        </body>
      </html>`);
    printWindow.document.close();
    printWindow.focus();
    printWindow.onafterprint = () => printWindow.close();
    window.setTimeout(() => printWindow.print(), 350);
    toast.success(i18n.t("owner:invoiceArchive.chooseSavePdf"));
  }, [filteredMonths]);

  const openInvoicePdf = useCallback(async (invoice: MonthInvoice) => {
    const id = invoiceId(invoice);
    if (!id) {
      toast.error(i18n.t("owner:invoiceArchive.invoiceNoMissing"));
      return;
    }
    try {
      setBusyPdfId(id);
      const response = await api.get(`/invoices/${id}/pdf`, {
        params: { inline: true },
        responseType: "blob",
      });
      const file = new Blob([response.data], {
        type:
          (response?.headers?.["content-type"] as string | undefined) ||
          "application/pdf",
      });
      const fileUrl = URL.createObjectURL(file);
      // `window.open(blob, "_blank", "noopener,noreferrer")` opens a blank
      // tab: the blob belongs to the opener's registry, so the new context
      // cannot resolve it. Opening it normally and clearing `opener`
      // afterwards keeps the tabnabbing protection and shows the PDF.
      const viewer = window.open(fileUrl, "_blank");
      if (viewer) viewer.opener = null;
      window.setTimeout(() => URL.revokeObjectURL(fileUrl), 60000);
    } catch {
      toast.error(i18n.t("owner:invoiceArchive.pdfOpenFailed"));
    } finally {
      setBusyPdfId(null);
    }
  }, []);

  return {
    months,
    loading,
    error,
    refresh: loadArchive,
    search,
    setSearch,
    statusFilter,
    setStatusFilter,
    expandedKey,
    monthInvoices,
    monthFilters,
    setMonthFilter,
    clearMonthFilters,
    monthDrafts,
    draftsLoading,
    busyDraftId,
    confirmDeleteDraft,
    setConfirmDeleteDraft,
    invoicesLoading,
    loadingMoreKey,
    confirmClose,
    setConfirmClose,
    confirmReopen,
    setConfirmReopen,
    closingMonth,
    reopeningMonth,
    toggleExpand,
    loadMoreInvoices,
    handleReopenMonth,
    handleCloseMonth,
    handleFinalizeDraft,
    handleDeleteDraft,
    summary,
    maxRevenue,
    comparison,
    filteredMonths,
    handleExportPDF,
    daysInMonth,
    selectedInvoice,
    setSelectedInvoice,
    busyPdfId,
    openInvoicePdf,
  };
}
