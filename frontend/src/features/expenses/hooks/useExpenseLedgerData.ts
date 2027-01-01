import { useState, useEffect, useRef, useCallback } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "react-hot-toast";
import api from "@/services/api";
import type { ExpenseCreatorOption, ExpenseRecord, ExpenseSummary } from "@/types/expenses";

const PAGE_SIZE = 20;

/**
 * The ledger-data slice of the expenses page: the list + summary fetch, the
 * race guard and skeleton gate, the header-derived pagination and the
 * accumulating category catalogue (seeded by three independent reads).
 *
 * Extracted verbatim as ONE indivisible unit from useExpensesData —
 * `fetchData`, its `fetchRequestIdRef`/`hasLoadedOnceRef` guards, the seeding
 * effect and `mergeCategories` share state and must never be split apart.
 * The filter values arrive as props from the facade (EXP-005 Stage B).
 */
export function useExpenseLedgerData({
  buildFilterParams,
  currentPage,
  dateFrom,
  dateTo,
  dateRangeInvalid,
  categoryFilter,
  paymentFilter,
  statusFilter,
  createdByFilter,
  debouncedSearch,
  setSelectedExpenseIds,
}: {
  buildFilterParams: (base?: Record<string, unknown>) => Record<string, unknown>;
  currentPage: number;
  dateFrom: string;
  dateTo: string;
  dateRangeInvalid: boolean;
  categoryFilter: string;
  paymentFilter: string;
  statusFilter: string;
  createdByFilter: string;
  debouncedSearch: string;
  setSelectedExpenseIds: React.Dispatch<React.SetStateAction<string[]>>;
}) {
  const { t } = useTranslation("owner");
  const fetchRequestIdRef = useRef(0);
  // Distinguishes the first load (skeleton) from background refreshes.
  const hasLoadedOnceRef = useRef(false);
  const [expenses, setExpenses] = useState<ExpenseRecord[]>([]);
  const [summary, setSummary] = useState<ExpenseSummary | null>(null);
  const [creators, setCreators] = useState<ExpenseCreatorOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [totalCount, setTotalCount] = useState(0);
  // The page size the API actually served (X-Page-Size) — the pager follows it.
  const [pageSize, setPageSize] = useState(PAGE_SIZE);
  const [loadError, setLoadError] = useState(false);
  // Every category the database holds, learned from the summary slices.
  // The summary is filtered, so it only reports the categories of the rows it
  // matched — the catalog accumulates them across requests instead of
  // collapsing to the one category that is currently selected.
  const [categoryCatalog, setCategoryCatalog] = useState<Record<string, string>>({});

  /** Learns the categories the API knows about (raw value -> canonical label). */
  const mergeCategories = useCallback((slices: unknown) => {
    if (!Array.isArray(slices) || !slices.length) return;
    setCategoryCatalog((prev) => {
      const next = { ...prev };
      let changed = false;
      for (const slice of slices as Array<{ name?: string; label_ar?: string | null }>) {
        const name = String(slice?.name ?? "").trim();
        if (!name) continue;
        const labelAr = String(slice?.label_ar ?? "").trim();
        if (next[name] !== labelAr) { next[name] = labelAr; changed = true; }
      }
      return changed ? next : prev;
    });
  }, []);

  // One unfiltered read so the category filter can offer every category the
  // database actually holds — the filtered summary only reports the
  // categories of the rows it matched.
  useEffect(() => {
    let cancelled = false;
    Promise.all([
      api.get("/expenses/summary"),
      api.get("/expenses/creators"),
    ])
      .then(([summaryRes, creatorsRes]) => {
        if (cancelled) return;
        mergeCategories(summaryRes.data?.categories);
        setCreators(Array.isArray(creatorsRes.data) ? creatorsRes.data : []);
      })
      .catch(() => { /* filters still offer built-in categories */ });
    // The category catalog (codes -> Arabic labels) seeds the filter/form
    // options even before a summary has described any rows. Independent
    // chain: its failure must not blank the creators/summary merge above.
    api
      .get("/expenses/categories")
      .then((res) => {
        if (cancelled || !Array.isArray(res.data)) return;
        mergeCategories(
          res.data.map((row: { code?: string; label_ar?: string | null }) => ({
            name: row?.code,
            label_ar: row?.label_ar,
          })),
        );
      })
      .catch(() => { /* built-in category codes remain the fallback */ });
    return () => { cancelled = true; };
  }, [mergeCategories]);

  const fetchData = useCallback(async () => {
    const requestId = ++fetchRequestIdRef.current;
    if (dateRangeInvalid) {
      // A reversed range is a validation state, not a failed request: the
      // toolbar already explains it inline, so `loadError` must stay false
      // (it used to render the generic "load failed + refresh" dead end).
      setLoading(false);
      setLoadError(false);
      setExpenses([]);
      setSelectedExpenseIds([]);
      setSummary(null);
      setTotalCount(0);
      return;
    }
    try {
      // Only the very first load shows the ledger skeleton: a background
      // refresh (after approving one row, a filter change, a page turn) keeps
      // the previous rows and summary on screen until the new ones land.
      setLoading(!hasLoadedOnceRef.current);
      setLoadError(false);
      if (!hasLoadedOnceRef.current) setSummary(null);
      // The skip follows the page size the API actually served (X-Page-Size),
      // not the client constant - otherwise page 2 could skip rows the user
      // never saw.
      const skip = (currentPage - 1) * pageSize;
      const params = buildFilterParams({ limit: PAGE_SIZE, skip });
      // Charts must aggregate the same rows the table shows, not the current
      // page — otherwise every page flip redraws them differently. The summary
      // endpoint takes the same vocabulary as the list endpoint (q, category,
      // payment_method, status) plus its own window bounds (from_date /
      // to_date), so the KPI cards can never contradict the ledger beside
      // them.
      const summaryParams: Record<string, unknown> = {};
      if (dateFrom) summaryParams.from_date = dateFrom;
      if (dateTo) summaryParams.to_date = dateTo;
      if (categoryFilter !== "all") summaryParams.category = categoryFilter;
      if (paymentFilter !== "all") summaryParams.payment_method = paymentFilter;
      if (statusFilter !== "all") summaryParams.status = statusFilter;
      if (createdByFilter !== "all") summaryParams.created_by = Number(createdByFilter);
      if (debouncedSearch) summaryParams.q = debouncedSearch;
      const [listRes, summaryRes] = await Promise.all([
        api.get("/expenses", { params }),
        api.get("/expenses/summary", { params: summaryParams }),
      ]);
      if (requestId !== fetchRequestIdRef.current) return;
      const data = listRes.data;
      const items: ExpenseRecord[] = Array.isArray(data) ? data : data.items || data.data || [];
      setExpenses(items);
      setSelectedExpenseIds([]);

      // Phase 2: prefer X-Total-Count header (set by /expenses endpoint)
      const headers = (listRes as { headers?: Record<string, unknown> }).headers ?? {};
      const headerTotal = headers["x-total-count"] ?? headers["X-Total-Count"];
      const headerNum = Number(headerTotal);
      if (Number.isFinite(headerNum) && headerNum >= 0) {
        setTotalCount(headerNum);
      } else {
        // Fallback for old responses: best-effort estimate
        setTotalCount(Array.isArray(data)
          ? (items.length < PAGE_SIZE && currentPage === 1 ? items.length : items.length + (currentPage - 1) * PAGE_SIZE)
          : (data as { total?: number })?.total ?? items.length);
      }
      // X-Page-Size is the page size the API really served. The client asks for
      // PAGE_SIZE, but if the server ever answers with a different one, the
      // page count has to follow the server or the pager disagrees with the
      // rows on screen.
      const headerPageSize = Number(headers["x-page-size"] ?? headers["X-Page-Size"]);
      if (Number.isFinite(headerPageSize) && headerPageSize > 0) {
        setPageSize(headerPageSize);
      }
      setSummary(summaryRes.data || null);
      mergeCategories(summaryRes.data?.categories);
      // Only a SUCCESSFUL load ends the skeleton phase: a retry after a
      // failed first load must show the skeleton again, not flash the
      // empty state while the request is in flight.
      hasLoadedOnceRef.current = true;
    } catch (_err) {
      if (requestId !== fetchRequestIdRef.current) return;
      setExpenses([]);
      setSelectedExpenseIds([]);
      setTotalCount(0);
      setSummary(null);
      toast.error(t("expenses.loadFailed"));
      setLoadError(true);
    } finally {
      if (requestId === fetchRequestIdRef.current) {
        setLoading(false);
      }
    }
  }, [currentPage, pageSize, buildFilterParams, dateFrom, dateTo, dateRangeInvalid, categoryFilter, paymentFilter, statusFilter, createdByFilter, debouncedSearch, mergeCategories, setSelectedExpenseIds, t]);

  useEffect(() => { fetchData(); }, [fetchData]);

  return {
    expenses, summary, loading, loadError, totalCount, pageSize, categoryCatalog, creators, fetchData,
  };
}