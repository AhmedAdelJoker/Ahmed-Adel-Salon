import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "react-hot-toast";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import api from "@/services/api";
import { normalizeListResponse } from "@/services/apiAdapter";
import { normalizeEmployeeRecord } from "@/features/hr/utils/helpers";
import type { EmployeeRecord } from "@/types/employee";
import type { ServiceRecord } from "@/types/catalog";
import type { HrStats, HrStatusFilter, HrViewMode } from "@/features/hr/types";
import { TABLE_DENSE_PAGE_SIZE } from "@/lib/ui/tablePagination";

const EMPTY_STATS: HrStats = {
  total: 0,
  active: 0,
  suspended: 0,
  resigned: 0,
  barbers: 0,
  assistants: 0,
};

// Stable empty fallbacks (same lesson as useAttendanceData): an inline
// `?? []` is a new array on every render while a query is pending, which
// defeats every memo downstream and can feed effect loops.
const EMPTY_EMPLOYEES: EmployeeRecord[] = [];
const EMPTY_SERVICES: ServiceRecord[] = [];

/**
 * One keystroke, one request is not a search on a roster — it is a denial of
 * service the owner writes against themselves. The board waits for the pause.
 */
const SEARCH_DEBOUNCE_MS = 350;

/** The two views are a reading preference, not a session setting. */
const VIEW_STORAGE_KEY = "hr.viewMode";

const readStoredView = (): HrViewMode => {
  try {
    const stored = localStorage.getItem(VIEW_STORAGE_KEY);
    return stored === "table" || stored === "cards" ? stored : "cards";
  } catch {
    // Private-mode Safari throws on localStorage access. Cards is a fine default.
    return "cards";
  }
};

/**
 * HR board listing data: fetch, search filter and derived stats.
 *
 * Search, filtering, counting and the stats row all run on the server. They
 * used to run on whatever 50 rows the current page happened to hold, which
 * produced two failures the owner could see: typing a name that was on page 2
 * answered "no employees found", and "total staff" changed when the page
 * changed.
 *
 * The employee list is the page. Services only feed the hire/edit wizard and
 * stats are a readout, so neither is allowed to take the list down with it:
 * a failed `/services` call used to blank a roster that had already loaded.
 *
 * React Query owns the three reads now. A filter change is a key change, so
 * the previous page's rows disappear with the key (no stale rows under a new
 * question) and returning to a visited filter hits the cache instead of the
 * network.
 */
export function useHrData() {
  const { t } = useTranslation("owner");

  const [searchTerm, setSearchTerm] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<HrStatusFilter>("all");
  const [activeView, setActiveViewState] = useState<HrViewMode>(readStoredView);
  const [page, setPage] = useState(1);
  const [size] = useState(TABLE_DENSE_PAGE_SIZE);
  const [isInitialLoading, setIsInitialLoading] = useState(true);

  // One toast per outage, not one per retry/page change.
  const errorNotified = useRef(false);

  useEffect(() => {
    const id = setTimeout(
      () => setDebouncedSearch(searchTerm.trim()),
      SEARCH_DEBOUNCE_MS,
    );
    return () => clearTimeout(id);
  }, [searchTerm]);

  // A new question is a new answer set: page 3 of the old search is not a page
  // of the new one, and staying there shows an empty list under a count.
  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, statusFilter]);

  const setActiveView = useCallback((view: HrViewMode) => {
    setActiveViewState(view);
    try {
      localStorage.setItem(VIEW_STORAGE_KEY, view);
    } catch {
      // The preference simply does not survive a reload in private mode.
    }
  }, []);

  const employeesQuery = useQuery({
    queryKey: ["hr", "employees", page, size, debouncedSearch, statusFilter],
    queryFn: async () => {
      const response = await api.get("/employees", {
        params: {
          page,
          page_size: size,
          ...(debouncedSearch ? { q: debouncedSearch } : {}),
          ...(statusFilter === "all"
            ? { excludeStatus: "resigned" }
            : { status: statusFilter }),
        },
      });
      const normalized = normalizeListResponse<any>(response);
      return {
        items: normalized.items.map(
          (row) => normalizeEmployeeRecord(row) as EmployeeRecord,
        ),
        total: normalized.total,
      };
    },
  });

  const statsQuery = useQuery({
    queryKey: ["hr", "stats"],
    queryFn: async () => {
      const response = await api.get("/employees/stats");
      return { ...EMPTY_STATS, ...(response.data || {}) } as HrStats;
    },
  });

  /**
   * Services are fetched once, not on every page/search change: the only
   * consumer is the form's skills step, and `/services?limit=1000` is the
   * heaviest request the board made.
   */
  const servicesQuery = useQuery({
    queryKey: ["hr", "services"],
    queryFn: async () => {
      const response = await api.get("/services", { params: { limit: 1000 } });
      return (response.data || []) as ServiceRecord[];
    },
    staleTime: 5 * 60_000,
  });

  useEffect(() => {
    if (employeesQuery.isError && !errorNotified.current) {
      errorNotified.current = true;
      toast.error(t("hr.loadFailed"));
    }
    if (employeesQuery.isSuccess) errorNotified.current = false;
  }, [employeesQuery.isError, employeesQuery.isSuccess, t]);

  useEffect(() => {
    if (employeesQuery.isSuccess || employeesQuery.isError) {
      setIsInitialLoading(false);
    }
  }, [employeesQuery.isSuccess, employeesQuery.isError]);

  const fetchEmployees = useCallback(async () => {
    // Independent: a slow stats endpoint must not hold the roster hostage.
    await Promise.allSettled([employeesQuery.refetch(), statsQuery.refetch()]);
  }, [employeesQuery, statsQuery]);

  const employees = employeesQuery.data?.items ?? EMPTY_EMPLOYEES;

  const filteredEmployees = useMemo(() => {
    // The server already excluded leavers; this is the same rule stated once
    // more, because a `resigned` row in the team list is the row an owner then
    // books a cut for.
    return employees.filter((emp) => emp.status !== "resigned");
  }, [employees]);

  // True while the typed question and the answered one differ, or while a
  // search request is in flight. Page changes are not searches.
  const searchPending =
    searchTerm.trim() !== debouncedSearch ||
    (employeesQuery.isFetching && debouncedSearch.length > 0);

  return {
    employees,
    allServices: servicesQuery.data ?? EMPTY_SERVICES,
    loading: employeesQuery.isFetching,
    isInitialLoading,
    loadError: employeesQuery.isError,
    searchPending,
    searchTerm,
    setSearchTerm,
    statusFilter,
    setStatusFilter,
    activeView,
    setActiveView,
    filteredEmployees,
    stats: statsQuery.data ?? EMPTY_STATS,
    fetchEmployees,
    page,
    setPage,
    size,
    totalCount: employeesQuery.data?.total ?? 0,
  };
}
