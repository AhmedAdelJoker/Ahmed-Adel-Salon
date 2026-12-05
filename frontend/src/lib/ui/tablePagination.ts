import { useEffect, useMemo, useState } from "react";

/**
 * Table pagination policy.
 *
 * The screen never shows more than 30 records in one table, whatever a
 * backend endpoint or a `page_size` query allows. Printing and exporting are
 * deliberately outside this policy: a printed payroll sheet or an Excel file
 * must stay complete, so the cap belongs to the on-screen table only.
 */
export const TABLE_MAX_ROWS = 30;
export const TABLE_PAGE_SIZE = 20;
export const TABLE_DENSE_PAGE_SIZE = 25;
export const TABLE_PAGE_SIZE_OPTIONS = [10, 20, 25, 30] as const;

/** Keeps a caller-supplied size inside the policy instead of trusting it. */
export function clampTablePageSize(size: number): number {
  if (!Number.isFinite(size) || size < 1) return TABLE_PAGE_SIZE;
  return Math.min(Math.floor(size), TABLE_MAX_ROWS);
}

export interface PagedRows<T> {
  page: number;
  setPage: (page: number) => void;
  size: number;
  total: number;
  totalPages: number;
  pageRows: T[];
}

/**
 * Client-side pagination for tables whose endpoint returns the whole filtered
 * set (catalog, discounts, penalties, ...). Server-paginated tables keep their
 * own page state; this exists for the ones that do not.
 */
export function usePagedRows<T>(
  rows: readonly T[],
  requestedSize: number = TABLE_PAGE_SIZE,
): PagedRows<T> {
  const size = clampTablePageSize(requestedSize);
  const [page, setPage] = useState(1);
  const total = rows.length;
  const totalPages = Math.max(1, Math.ceil(total / size));

  // A new result set is a new first page: page 4 of an old search is not a
  // page of the new one. Size changes also restart the list.
  useEffect(() => {
    setPage(1);
  }, [total, size]);

  const safePage = Math.min(Math.max(1, page), totalPages);

  const pageRows = useMemo(() => {
    const start = (safePage - 1) * size;
    return rows.slice(start, start + size) as T[];
  }, [rows, safePage, size]);

  return { page: safePage, setPage, size, total, totalPages, pageRows };
}
