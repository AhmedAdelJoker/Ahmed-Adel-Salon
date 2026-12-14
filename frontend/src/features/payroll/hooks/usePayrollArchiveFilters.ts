import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { getToday } from "@/lib/format/date";

import {
  ARCHIVE_FILTER_PARAMS,
  parseArchiveFilters,
  serializeArchiveFilters,
  type ArchiveFilters,
} from "@/features/payroll/archiveFilters";

/**
 * Archive screen filter state, owned by the URL.
 *
 * Initialised once from the query string (a shared/refreshed link lands on
 * the same view) and written back on every change with `replace`, so the
 * back button is not flooded with one entry per keystroke. The search box
 * keeps its own draft and debounces into `filters.q` (400ms — the delay the
 * archive screen has always used), and every write skips no-op rewrites so
 * the effect cannot loop through its own setSearchParams.
 */
export function usePayrollArchiveFilters() {
  const [searchParams, setSearchParams] = useSearchParams();

  const [initialFilters] = useState<ArchiveFilters>(() =>
    parseArchiveFilters(searchParams, Number(getToday().slice(0, 4))),
  );
  const [filters, setFilters] = useState<ArchiveFilters>(initialFilters);
  const [qDraft, setQDraft] = useState(initialFilters.q);

  // Debounce the search draft into the applied filter.
  useEffect(() => {
    const timer = setTimeout(() => {
      setFilters((prev) => (prev.q === qDraft.trim() ? prev : { ...prev, q: qDraft.trim() }));
    }, 400);
    return () => clearTimeout(timer);
  }, [qDraft]);

  // Write the applied filters back to the URL (owned keys only — unrelated
  // params a deep link carries are preserved).
  useEffect(() => {
    const next = new URLSearchParams(searchParams);
    for (const key of ARCHIVE_FILTER_PARAMS) next.delete(key);
    serializeArchiveFilters(filters).forEach((value, key) => next.set(key, value));
    if (next.toString() !== searchParams.toString()) {
      setSearchParams(next, { replace: true });
    }
    // searchParams is deliberately not a dependency: including it would
    // re-run the effect on our own write.
  }, [filters, setSearchParams]);

  const hasActiveFilters = useMemo(
    () =>
      filters.start_year !== "all" ||
      filters.end_year !== "all" ||
      filters.period_month !== "all" ||
      filters.status !== "all" ||
      Boolean(filters.q),
    [filters],
  );

  return { filters, setFilters, qDraft, setQDraft, hasActiveFilters };
}
