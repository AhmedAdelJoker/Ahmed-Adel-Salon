import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "react-hot-toast";
import { useQuery } from "@tanstack/react-query";
import api, { baseURL } from "@/services/api";
import i18n from "@/i18n";
import { normalizeListResponse } from "@/services/apiAdapter";
import { exportService } from "@/services/exportService";
import { salonDayKey } from "@/lib/format/salonTime";
import type { CategoryAggregate } from "@/features/inventory";
import type { InventoryProduct } from "@/features/inventory/types";
import { TABLE_DENSE_PAGE_SIZE } from "@/lib/ui/tablePagination";

export interface InventoryStats {
  total: number;
  active: number;
  lowStock: number;
  cost: number;
  value: number;
  archived: number;
  uniqueCats: number;
}

/**
 * Safety stop for the on-demand print walk — aligned with the server export
 * guard (50,000). Beyond this the caller must say so explicitly; the walk
 * reports `truncated` instead of silently dropping rows.
 */
const MAX_ROWS = 50000;
const PRINT_PAGE_SIZE = 1000;

export interface AllFilteredResult {
  rows: InventoryProduct[];
  total: number;
  truncated: boolean;
}
const SEARCH_DEBOUNCE_MS = 300;

const EMPTY_STATS: InventoryStats = {
  total: 0,
  active: 0,
  lowStock: 0,
  cost: 0,
  value: 0,
  archived: 0,
  uniqueCats: 0,
};

// Stable empty fallbacks (same lesson as useAttendanceData): an inline
// `?? []` is a new array on every render while a query is pending.
const EMPTY_PRODUCTS: InventoryProduct[] = [];
const EMPTY_CATEGORIES: CategoryAggregate[] = [];

/**
 * Inventory listing data — server-paginated, React Query cached.
 *
 * Two scopes live side by side on this screen and they are kept apart on
 * purpose:
 *
 *  - the SUMMARY (`/products/summary`) and the INSIGHTS (`/products/insights`)
 *    describe the WHOLE catalogue — they are the shelf ledger, and neither
 *    endpoint can be narrowed by the search box (`/products/insights` has no
 *    `q` at all). The screen says so out loud (the "catalogue" scope pill).
 *  - the LIST is one server page of the filtered view: search, category,
 *    low-stock, archived tab and sort all travel to `/products`, and the
 *    category census comes from `/products/facets` over the same filters
 *    (minus the category itself, so the chips stay stable while one is
 *    picked). Every counter that belongs to the list — the results count,
 *    the "needs supply" count, the chips — is counted by the server over
 *    exactly the set the table pages through.
 *
 * The whole filtered set is fetched only on demand (`fetchAllFiltered`,
 * for Print) — never on page load.
 */
export function useInventoryData(
  searchTerm: string,
  activeTab: "active" | "archived",
  lowStockOnly = false,
  sort = "",
  category = "",
) {
  const [page, setPage] = useState(1);
  const [pageSize] = useState(TABLE_DENSE_PAGE_SIZE);
  const [debouncedSearch, setDebouncedSearch] = useState(searchTerm.trim());
  const errorNotified = useRef(false);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchTerm.trim()), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  useEffect(() => {
    setPage(1);
  }, [searchTerm, activeTab, lowStockOnly, sort, category]);

  const staticBaseUrl = baseURL.replace("/api/v1", "");
  const isArchivedScope = activeTab === "archived";

  const listQuery = useQuery({
    queryKey: [
      "inventory",
      "list",
      debouncedSearch,
      activeTab,
      lowStockOnly,
      sort,
      category,
      page,
      pageSize,
    ],
    queryFn: async () => {
      const res = await api.get("/products", {
        params: {
          q: debouncedSearch || undefined,
          is_archived: isArchivedScope,
          low_stock: lowStockOnly || undefined,
          sort: sort || undefined,
          category: category || undefined,
          page,
          page_size: pageSize,
        },
      });
      return normalizeListResponse<InventoryProduct>(res);
    },
  });

  const facetsQuery = useQuery({
    queryKey: ["inventory", "facets", debouncedSearch, activeTab, lowStockOnly],
    queryFn: async () => {
      const res = await api.get("/products/facets", {
        params: {
          q: debouncedSearch || undefined,
          is_archived: isArchivedScope,
          low_stock: lowStockOnly || undefined,
        },
      });
      const cats = (res.data?.categories ?? []) as Array<{ category: string; count: number }>;
      return {
        categories: cats.map((c) => ({
          category: c.category,
          count: c.count,
          value: 0,
          cost: 0,
        })) as CategoryAggregate[],
        total: Number(
          res.data?.total ?? cats.reduce((sum, c) => sum + Number(c.count || 0), 0),
        ),
      };
    },
  });

  const supplyQuery = useQuery({
    queryKey: ["inventory", "supply", debouncedSearch, activeTab, category],
    queryFn: async () => {
      const res = await api.get("/products", {
        params: {
          q: debouncedSearch || undefined,
          is_archived: isArchivedScope,
          low_stock: true,
          category: category || undefined,
          page: 1,
          page_size: 1,
        },
      });
      return normalizeListResponse(res).total;
    },
  });

  /**
   * The shelf ledger, over the whole catalogue. No `q` on purpose: the
   * summary is the money on the shelf and the insights panel next to it
   * reads the same catalogue (the insights endpoint has no search filter at
   * all). Filtering only one of the two made the hero and the panel
   * describe two different catalogues at the same time.
   */
  const summaryQuery = useQuery({
    queryKey: ["inventory", "summary"],
    queryFn: async () => {
      const res = await api.get("/products/summary");
      const d = res.data || {};
      return {
        total: Number(d.total || 0),
        active: Number(d.active || 0),
        lowStock: Number(d.low_stock || 0),
        cost: Number(d.total_cost || 0),
        value: Number(d.total_value || 0),
        archived: Number(d.archived || 0),
        uniqueCats: Number(d.categories || 0),
      } satisfies InventoryStats;
    },
  });

  // One toast per outage, not one per retry/page change.
  useEffect(() => {
    if (listQuery.isError && !errorNotified.current) {
      errorNotified.current = true;
      toast.error(
        i18n.t("owner:inventory.loadError", {
          defaultValue: "تعذر تحميل بيانات المخزون",
        }),
      );
    }
    if (listQuery.isSuccess) errorNotified.current = false;
  }, [listQuery.isError, listQuery.isSuccess]);

  // Filters shrank the set under the current page: step back to the last
  // page that exists instead of showing an empty shelf.
  useEffect(() => {
    const data = listQuery.data;
    if (data && data.items.length === 0 && data.total > 0) {
      const lastPage = Math.max(1, Math.ceil(data.total / pageSize));
      if (page > lastPage) setPage(lastPage);
    }
  }, [listQuery.data, page, pageSize]);

  const listParams = useCallback(
    (overrides: Record<string, unknown> = {}) => ({
      q: debouncedSearch || undefined,
      is_archived: isArchivedScope,
      low_stock: lowStockOnly || undefined,
      sort: sort || undefined,
      category: category || undefined,
      ...overrides,
    }),
    [debouncedSearch, isArchivedScope, lowStockOnly, sort, category],
  );

  /**
   * Every row the current filters match — fetched on demand (Print), never
   * on page load. Walks the API's 1000-row pages up to a hard cap.
   */
  const fetchAllFilteredMeta = useCallback(async (): Promise<AllFilteredResult> => {
    const collected: InventoryProduct[] = [];
    let nextPage = 1;
    let serverTotal = 0;
    for (;;) {
      const res = await api.get("/products", {
        params: listParams({ page: nextPage, page_size: PRINT_PAGE_SIZE }),
      });
      const { items, total } = normalizeListResponse<InventoryProduct>(res);
      serverTotal = total;
      if (!items.length) break;
      collected.push(...items);
      if (collected.length >= serverTotal || collected.length >= MAX_ROWS) break;
      nextPage += 1;
    }
    return {
      rows: collected,
      total: serverTotal,
      truncated: collected.length < serverTotal,
    };
  }, [listParams]);

  const fetchAllFiltered = useCallback(async (): Promise<InventoryProduct[]> => {
    return (await fetchAllFilteredMeta()).rows;
  }, [fetchAllFilteredMeta]);

  const refresh = useCallback(async () => {
    await Promise.allSettled([
      listQuery.refetch(),
      facetsQuery.refetch(),
      supplyQuery.refetch(),
      summaryQuery.refetch(),
    ]);
  }, [listQuery, facetsQuery, supplyQuery, summaryQuery]);

  /**
   * The file the owner gets must be the file the screen shows: the search
   * term, the category, the tab and the low-stock filter all travel with it.
   */
  const handleExport = useCallback(
    (_format?: string) => {
      void exportService.downloadExcel(
        "/exports/products/excel",
        `products_${salonDayKey(new Date())}`,
        {
          q: searchTerm || undefined,
          // The tab decides what is on screen, so it decides what is in the
          // file: exporting from the active tab used to hand over the archived
          // rows as well.
          is_archived: activeTab === "archived" ? "true" : "false",
          category: category || undefined,
          low_stock: lowStockOnly ? "true" : undefined,
        },
      );
    },
    [searchTerm, activeTab, category, lowStockOnly],
  );

  const pageItems = listQuery.data?.items ?? EMPTY_PRODUCTS;
  const total = listQuery.data?.total ?? 0;
  const categoryAggregates = facetsQuery.data?.categories ?? EMPTY_CATEGORIES;

  return {
    /** The current page of the filtered set (server-paginated). */
    products: pageItems,
    /** Alias kept for callers that read the visible rows as one list. */
    listRows: pageItems,
    /** How many rows the search matched before the category chip (facets). */
    searchedTotal: facetsQuery.data?.total ?? 0,
    loading: listQuery.isFetching,
    loadError: listQuery.isError,
    stats: summaryQuery.data ?? EMPTY_STATS,
    summaryReady: summaryQuery.isFetched,
    uniqueCategories: categoryAggregates.map((agg) => agg.category),
    /** The rows the table lists: the current server page. */
    filteredProducts: pageItems,
    /** Category counts from /products/facets over the searched set. */
    categoryAggregates,
    /** Short rows inside the current category scope (server count). */
    needsSupplyCount: supplyQuery.data ?? 0,
    handleExport,
    /** Whole filtered set, fetched on demand (Print). */
    fetchAllFiltered,
    fetchAllFilteredMeta,
    fetchData: refresh,
    fetchSummary: useCallback(async () => {
      await summaryQuery.refetch();
    }, [summaryQuery]),
    staticBaseUrl,
    page,
    setPage,
    pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}
