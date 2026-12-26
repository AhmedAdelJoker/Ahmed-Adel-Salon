import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";

import type { PayrollSortKey } from "@/types/payroll";
import { SORT_PARAM } from "./payrollMath";

const PAYROLL_STATUS_PARAMS = ["draft", "calculated", "audited", "paid", "cancelled"] as const;

/** Parses `?status=` (the payroll URL state); unknown values fall back to all. */
export function parsePayrollStatusParam(raw: string | null): string {
  return raw && (PAYROLL_STATUS_PARAMS as readonly string[]).includes(raw) ? raw : "all";
}

export function usePayrollFilters({
  period,
  employeeIdFilter,
}: {
  period: { month: number; year: number };
  employeeIdFilter: string | null;
}) {
  const [searchParams] = useSearchParams();
  const initialQuery = searchParams.get("q") ?? "";
  const [searchTerm, setSearchTerm] = useState(initialQuery);
  const [debouncedSearch, setDebouncedSearch] = useState(initialQuery);
  const [statusFilter, setStatusFilter] = useState(() =>
    parsePayrollStatusParam(searchParams.get("status")),
  );
  const [viewMode, setViewMode] = useState<"table" | "grid">(() => {
    const fromUrl = searchParams.get("view");
    if (fromUrl === "grid" || fromUrl === "table") return fromUrl;
    return typeof window !== "undefined" && window.innerWidth < 1024 ? "grid" : "table";
  });
  const [sortKey, setSortKey] = useState<PayrollSortKey>("net");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [showAllStaff, setShowAllStaff] = useState(false);

  // Server-side pagination. The old hook sent `size` to an endpoint that only
  // read `page_size` and omitted both from its fetch dependencies, so paging
  // was decorative: every request returned page 1.
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(25);
  const [totalCount, setTotalCount] = useState(0);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // Typing is debounced; every filter change returns to page 1 so a search
  // never lands on an out-of-range page and shows a misleading empty sheet.
  useEffect(() => {
    const timeout = setTimeout(() => setDebouncedSearch(searchTerm.trim()), 350);
    return () => clearTimeout(timeout);
  }, [searchTerm]);

  useEffect(() => {
    setPage(1);
    setSelectedIds(new Set());
  }, [
    period.month,
    period.year,
    employeeIdFilter,
    statusFilter,
    size,
    sortKey,
    sortDir,
    debouncedSearch,
  ]);

  const sortParam = useMemo(
    () => `${sortDir === "desc" ? "-" : ""}${SORT_PARAM[sortKey]}`,
    [sortDir, sortKey],
  );
  return {
    searchTerm,
    setSearchTerm,
    debouncedSearch,
    statusFilter,
    setStatusFilter,
    viewMode,
    setViewMode,
    sortKey,
    setSortKey,
    sortDir,
    setSortDir,
    showAllStaff,
    setShowAllStaff,
    page,
    setPage,
    size,
    setSize,
    totalCount,
    setTotalCount,
    selectedIds,
    setSelectedIds,
    sortParam,
  };
}
