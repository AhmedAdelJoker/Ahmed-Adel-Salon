import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "react-hot-toast";
import { useTranslation } from "react-i18next";
import { expenseService } from "@/features/expenses";
import exportService from "@/services/exportService";
import { createPaginationState } from "@/components/shared/Pagination";
import { getIntlLocale } from "@/lib/format/locale";
import { salonDayKey } from "@/lib/format/salonTime";
import { expenseCatLabelFor } from "@/features/financial-reports/utils";
import type { ExpenseCreatorOption } from "@/types/expenses";
import { CATEGORY_CODES } from "@/features/expenses/constants";
import {
  ARCHIVE_FILTER_PARAMS,
  buildCleanParams,
  buildExportParams,
  DEFAULT_FILTERS,
  filtersFromSearchParams,
  filtersToSearchParams,
  formatDayKey,
  type ArchiveFilters,
  type ArchiveRow,
  type ArchiveView,
} from "@/features/expenses/components/archive/archiveHelpers";

/**
 * All archive state: filters (URL-backed), the settled-money fetch, labels,
 * export and the month-grid navigation. The page component only composes
 * the header, tabs and panels — it owns no data logic of its own.
 */
export function useExpensesArchive() {
  const { t, i18n } = useTranslation("owner");
  const locale = getIntlLocale(i18n.resolvedLanguage || i18n.language || "ar");
  const lang: "ar" | "en" = (
    i18n.resolvedLanguage ||
    i18n.language ||
    "ar"
  ).startsWith("en")
    ? "en"
    : "ar";

  const [searchParams, setSearchParams] = useSearchParams();
  const initialParams = useRef(searchParams);
  const requestIdRef = useRef(0);

  const [items, setItems] = useState<ArchiveRow[]>([]);
  const [total, setTotal] = useState(0);
  const [totalAmount, setTotalAmount] = useState(0);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [exporting, setExporting] = useState<"csv" | "excel" | null>(null);
  const [creators, setCreators] = useState<ExpenseCreatorOption[]>([]);
  // Category codes for the filter dropdown: the backend catalog when it
  // loads (includes legacy custom texts), canonical codes until then.
  const [categoryValues, setCategoryValues] = useState<readonly string[]>(
    CATEGORY_CODES,
  );
  // Filters start from the URL so a shared/refreshed link restores the exact
  // filtered ledger; every later change is written back (see the sync
  // effect below). `view`/`year` stay tab state, owned by the location
  // helper — the two never clobber each other.
  const [filters, setFilters] = useState<ArchiveFilters>(() =>
    filtersFromSearchParams(initialParams.current),
  );
  const [qDraft, setQDraft] = useState(filters.q);
  const [detailItem, setDetailItem] = useState<ArchiveRow | null>(null);
  const [openDetail, setOpenDetail] = useState(false);

  const salonYear =
    Number(salonDayKey(new Date()).slice(0, 4)) || new Date().getFullYear();
  const requestedYear = Number(searchParams.get("year"));
  const gridYear =
    Number.isInteger(requestedYear) &&
    requestedYear >= 2000 &&
    requestedYear <= salonYear + 5
      ? requestedYear
      : salonYear;
  const viewMode: ArchiveView =
    searchParams.get("view") === "details" ? "details" : "months";
  const invalidDateRange = Boolean(
    filters.start_date &&
      filters.end_date &&
      filters.start_date > filters.end_date,
  );
  const selectedCreator =
    creators.find((creator) => String(creator.id) === filters.created_by) ||
    null;

  /** Merge a filter patch; page resets unless the patch sets it explicitly. */
  const patchFilters = useCallback((patch: Partial<ArchiveFilters>) => {
    setFilters((previous) => ({
      ...previous,
      ...patch,
      page: patch.page ?? 1,
    }));
  }, []);

  const updateArchiveLocation = useCallback(
    (changes: Record<string, string | number | null>) => {
      setSearchParams(
        (previous) => {
          const next = new URLSearchParams(previous);
          Object.entries(changes).forEach(([key, value]) => {
            if (value === null || value === "") next.delete(key);
            else next.set(key, String(value));
          });
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  // Filters are URL state: write every change back (preserving view/year)
  // so the archive link is shareable and survives reloads/back-navigation
  // to the URL level. Only non-default values are serialized.
  useEffect(() => {
    const serialized = filtersToSearchParams(filters);
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        ARCHIVE_FILTER_PARAMS.forEach((key) => next.delete(key));
        Object.entries(serialized).forEach(([key, value]) =>
          next.set(key, value),
        );
        return next.toString() === previous.toString() ? previous : next;
      },
      { replace: true },
    );
  }, [filters, setSearchParams]);

  useEffect(() => {
    let cancelled = false;
    expenseService
      .creators()
      .then((response) => {
        if (!cancelled)
          setCreators(Array.isArray(response?.items) ? response.items : []);
      })
      .catch(() => {});
    expenseService
      .categories()
      .then((response) => {
        if (cancelled || !Array.isArray(response?.items)) return;
        const codes = response.items
          .map((row) => String(row?.code ?? "").trim())
          .filter(Boolean);
        if (codes.length) setCategoryValues(codes);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const methodLabel = useCallback(
    (value: unknown): string => {
      const key = String(value || "")
        .trim()
        .toLowerCase();
      if (key === "cash") return t("expensesArch.methodCash");
      if (key === "card") return t("expensesArch.methodCard");
      if (key === "bank_transfer") return t("expensesArch.methodBankTransfer");
      if (key === "wallet") return t("expensesArch.methodWallet");
      return key || "—";
    },
    [t],
  );

  const statusLabel = useCallback(
    (value: unknown): string => {
      const status = String(value || "").toLowerCase();
      if (status === "approved") return t("expensesArch.statusApproved");
      if (status === "recorded") return t("expensesArch.statusRecorded");
      if (status === "cancelled" || status === "canceled")
        return t("expensesArch.statusCancelled");
      return status || t("expensesArch.statusUnspecified");
    },
    [t],
  );

  const categoryLabel = useCallback(
    (value: unknown): string => {
      const raw = String(value ?? "").trim();
      return raw
        ? expenseCatLabelFor(raw, t)
        : t("expensesArch.categoryFallback");
    },
    [t],
  );

  // Debounced search: the input owns the draft, the applied query (and URL)
  // trails it by 400ms so typing does not refetch per keystroke.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setFilters((previous) =>
        previous.q === qDraft.trim()
          ? previous
          : { ...previous, q: qDraft.trim(), page: 1 },
      );
    }, 400);
    return () => window.clearTimeout(timer);
  }, [qDraft]);

  const fetchArchive = useCallback(
    async (activeFilters: ArchiveFilters) => {
      const requestId = ++requestIdRef.current;
      if (
        activeFilters.start_date &&
        activeFilters.end_date &&
        activeFilters.start_date > activeFilters.end_date
      ) {
        setItems([]);
        setTotal(0);
        setTotalAmount(0);
        setHasLoaded(false);
        setLoading(false);
        setLoadError(false);
        return;
      }

      setLoading(true);
      setLoadError(false);
      try {
        const response = (await expenseService.archive(
          buildCleanParams(activeFilters),
        )) as unknown as {
          items?: ArchiveRow[];
          total?: number;
          total_amount?: number;
        };
        if (requestId !== requestIdRef.current) return;
        setItems(Array.isArray(response.items) ? response.items : []);
        setTotal(Number(response.total ?? 0));
        setTotalAmount(Number(response.total_amount ?? 0));
        setHasLoaded(true);
      } catch {
        if (requestId !== requestIdRef.current) return;
        setItems([]);
        setTotal(0);
        setTotalAmount(0);
        setHasLoaded(false);
        setLoadError(true);
        toast.error(t("expensesArch.loadFailed"));
      } finally {
        if (requestId === requestIdRef.current) setLoading(false);
      }
    },
    [t],
  );

  useEffect(() => {
    if (viewMode === "details") void fetchArchive(filters);
  }, [fetchArchive, filters, viewMode]);

  const totalPages = useMemo(
    () => Math.max(1, Math.ceil(total / filters.limit)),
    [total, filters.limit],
  );
  const average = total > 0 ? totalAmount / total : 0;
  const hasActiveFilters = Boolean(
    filters.start_date ||
      filters.end_date ||
      filters.q ||
      filters.category !== "all" ||
      filters.payment_method !== "all" ||
      filters.created_by !== "all",
  );
  const periodLabel =
    filters.start_date && filters.end_date
      ? `${formatDayKey(filters.start_date, locale)} — ${formatDayKey(filters.end_date, locale)}`
      : t("expensesArch.allPeriods");

  const categoryBreakdown = useMemo(() => {
    const amounts = new Map<string, number>();
    items.forEach((row) => {
      const key = categoryLabel(row.category);
      amounts.set(key, (amounts.get(key) || 0) + Number(row.amount || 0));
    });
    return [...amounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  }, [items, categoryLabel]);

  const paginator = useMemo(
    () =>
      createPaginationState({
        page: filters.page,
        size: filters.limit,
        total,
      }),
    [filters.page, filters.limit, total],
  );

  const handleReset = useCallback(() => {
    setQDraft("");
    setFilters({ ...DEFAULT_FILTERS });
  }, []);

  const selectMonth = useCallback(
    (year: number, month: number) => {
      const last = new Date(year, month, 0).getDate();
      setFilters((previous) => ({
        ...previous,
        start_date: `${year}-${String(month).padStart(2, "0")}-01`,
        end_date: `${year}-${String(month).padStart(2, "0")}-${String(last).padStart(2, "0")}`,
        page: 1,
      }));
      updateArchiveLocation({ view: "details", year });
    },
    [updateArchiveLocation],
  );

  const selectYear = useCallback(
    (year: number) => {
      setFilters((previous) => ({
        ...previous,
        start_date: `${year}-01-01`,
        end_date: `${year}-12-31`,
        page: 1,
      }));
      updateArchiveLocation({ view: "details", year });
    },
    [updateArchiveLocation],
  );

  const toggleSort = useCallback((key: "date" | "amount") => {
    setFilters((previous) => ({
      ...previous,
      sortBy: key,
      sortDir:
        previous.sortBy === key && previous.sortDir === "desc" ? "asc" : "desc",
      page: 1,
    }));
  }, []);

  const handleExport = useCallback(
    async (format: "csv" | "excel") => {
      if (invalidDateRange || exporting) return;
      setExporting(format);
      try {
        const params = buildExportParams(filters);
        if (format === "csv") {
          await exportService.downloadCsv(
            "/exports/expenses/archive/csv",
            "expenses_archive",
            params,
          );
        } else {
          await exportService.downloadExcel(
            "/exports/expenses/archive/excel",
            "expenses_archive",
            params,
          );
        }
      } finally {
        setExporting(null);
      }
    },
    [filters, invalidDateRange, exporting],
  );

  const openDetailFor = useCallback((row: ArchiveRow) => {
    setDetailItem(row);
    setOpenDetail(true);
  }, []);

  return {
    // location / view
    viewMode,
    gridYear,
    updateArchiveLocation,
    // filters
    filters,
    setFilters,
    patchFilters,
    qDraft,
    setQDraft,
    invalidDateRange,
    hasActiveFilters,
    periodLabel,
    handleReset,
    // data
    items,
    total,
    totalAmount,
    totalPages,
    average,
    hasLoaded,
    loading,
    loadError,
    creators,
    categoryValues,
    selectedCreator,
    categoryBreakdown,
    paginator,
    fetchArchive,
    // handlers
    selectMonth,
    selectYear,
    toggleSort,
    handleExport,
    exporting,
    // detail dialog
    detailItem,
    openDetail,
    setOpenDetail,
    openDetailFor,
    // labels / locale
    methodLabel,
    statusLabel,
    categoryLabel,
    lang,
  };
}
