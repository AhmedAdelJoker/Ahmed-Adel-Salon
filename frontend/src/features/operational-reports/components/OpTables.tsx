import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Search } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Pagination, createPaginationState } from "@/components/shared/Pagination";
import { TableCard } from "@/components/shared/TableCard";
import { Money } from "@/components/shared/Money";

import { CHART_COLORS } from "@/lib/core/chart";
import { cn, formatCurrency, formatNumber } from "@/lib/core/utils";
import { TABLE_PAGE_SIZE, usePagedRows } from "@/lib/ui/tablePagination";

import type { LedgerRow, StaffRank } from "@/features/operational-reports/types";
import { longDayLabel } from "@/features/operational-reports/utils";
import { OpEmpty, OpTable } from "@/features/operational-reports/components/OpPrimitives";

/**
 * The staff productivity table.
 *
 * Revenue, commission and ticket come from the invoice lines themselves — the
 * commission is the amount stored on the line, not a rate re-multiplied from
 * a price that may have changed since the sale. Revenue is net of the
 * invoice's discount (allocated across lines) and products are excluded, so
 * the table reconciles with the sales KPI.
 */
type StaffSortKey = "revenue" | "services" | "invoices" | "commission" | "avgTicket";

function SortHead({
  label,
  field,
  active,
  direction,
  onSort,
  className,
}: {
  label: string;
  field: StaffSortKey;
  active: StaffSortKey;
  direction: "asc" | "desc";
  onSort: (field: StaffSortKey) => void;
  className?: string;
}) {
  const selected = active === field;
  return (
    <TableHead className={className} aria-sort={selected ? (direction === "asc" ? "ascending" : "descending") : "none"}>
      <button
        type="button"
        onClick={() => onSort(field)}
        className={cn(
          "inline-flex items-center gap-1 rounded px-1 py-0.5 transition-colors hover:text-content",
          selected ? "text-content" : "text-content-secondary",
        )}
      >
        {label}
        {selected &&
          (direction === "asc" ? <ArrowUp size={11} aria-hidden="true" /> : <ArrowDown size={11} aria-hidden="true" />)}
      </button>
    </TableHead>
  );
}

export function StaffPerformanceTable({
  rows,
  unavailable,
  onExport,
  onRowClick,
}: {
  rows: StaffRank[];
  unavailable?: boolean;
  onExport?: () => void;
  /** Row drill-down (e.g. open the unified employee-performance view). */
  onRowClick?: (row: StaffRank) => void;
}) {
  const { t, i18n } = useTranslation("owner");
  const [query, setQuery] = useState("");
  const [sortKey, setSortKey] = useState<StaffSortKey>("revenue");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");

  const maxRevenue = Math.max(...rows.map((staff) => staff.revenue), 1);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const filtered = needle ? rows.filter((staff) => staff.name.toLowerCase().includes(needle)) : rows;
    const factor = sortDir === "desc" ? -1 : 1;
    return [...filtered].sort((a, b) => (a[sortKey] - b[sortKey]) * factor);
  }, [rows, query, sortKey, sortDir]);

  const { pageRows, page, setPage, total } = usePagedRows(visible, TABLE_PAGE_SIZE);
  const paginationLocale = i18n.resolvedLanguage?.startsWith("en") ? "en" : "ar";

  const onSort = (field: StaffSortKey) => {
    setPage(1);
    if (field === sortKey) setSortDir((current) => (current === "asc" ? "desc" : "asc"));
    else {
      setSortKey(field);
      setSortDir("desc");
    }
  };

  if (unavailable) return <OpEmpty title={t("opRep.panel.unavailable")} />;
  if (!rows.length) {
    return <OpEmpty title={t("opRep.team.emptyTitle")} hint={t("opRep.team.emptyHint")} />;
  }

  return (
    <TableCard
      title={rows.length ? t("opRep.team.thEmployee") : t("opRep.team.emptyTitle")}
      count={rows.length}
      footer={
        total > TABLE_PAGE_SIZE ? (
          <Pagination
            paginator={createPaginationState({ page, size: TABLE_PAGE_SIZE, total })}
            onPageChange={setPage}
            showSizeChanger={false}
            locale={paginationLocale}
          />
        ) : undefined
      }
    >
      <div className="flex justify-end">
        <div className="relative w-full sm:w-64">
          <Search size={14} className="absolute end-3 top-1/2 -translate-y-1/2 text-content-secondary" aria-hidden="true" />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("opRep.team.searchPlaceholder")}
            aria-label={t("opRep.team.searchAria")}
            className="h-9 rounded-xl pe-9 text-xs font-bold"
          />
        </div>
      </div>

      {!visible.length ? (
        <OpEmpty title={t("opRep.team.emptySearch")} hint={t("opRep.team.emptySearchHint")} />
      ) : (
        <>
          <div className="overflow-x-auto">
            <OpTable>
            <TableHeader>
              <TableRow className="border-line bg-sunken/30">
                <TableHead className="text-start">{t("opRep.team.thEmployee")}</TableHead>
                <SortHead
                  label={t("opRep.team.thServices")}
                  field="services"
                  active={sortKey}
                  direction={sortDir}
                  onSort={onSort}
                  className="text-center"
                />
                <SortHead
                  label={t("opRep.team.thInvoices")}
                  field="invoices"
                  active={sortKey}
                  direction={sortDir}
                  onSort={onSort}
                  className="text-center"
                />
                <SortHead
                  label={t("opRep.team.thRevenue")}
                  field="revenue"
                  active={sortKey}
                  direction={sortDir}
                  onSort={onSort}
                  className="text-start"
                />
                <SortHead
                  label={t("opRep.team.thCommission")}
                  field="commission"
                  active={sortKey}
                  direction={sortDir}
                  onSort={onSort}
                  className="text-start"
                />
                <SortHead
                  label={t("opRep.team.thAvgTicket")}
                  field="avgTicket"
                  active={sortKey}
                  direction={sortDir}
                  onSort={onSort}
                  className="text-end"
                />
              </TableRow>
            </TableHeader>
            <TableBody>
              {pageRows.map((staff, index) => (
                <TableRow
                  key={staff.id ?? staff.name}
                  className={`border-line transition-colors hover:bg-sunken/40 ${onRowClick ? "cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/50" : ""}`}
                  {...(onRowClick
                    ? {
                        tabIndex: 0,
                        onClick: () => onRowClick(staff),
                        onKeyDown: (event: React.KeyboardEvent) => {
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            onRowClick(staff);
                          }
                        },
                      }
                    : {})}
                >
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <span
                        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-[10px] font-black text-white"
                        style={{ backgroundColor: CHART_COLORS[index % CHART_COLORS.length] }}
                        aria-hidden="true"
                      >
                        {(page - 1) * TABLE_PAGE_SIZE + index + 1}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-black text-content">{staff.name}</p>
                        <div className="mt-1 h-1 w-20 overflow-hidden rounded-full bg-sunken">
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${Math.max(4, (staff.revenue / maxRevenue) * 100)}%`,
                              backgroundColor: CHART_COLORS[index % CHART_COLORS.length],
                            }}
                          />
                        </div>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="text-center text-xs font-black tabular-nums text-content">
                    {formatNumber(staff.services)}
                  </TableCell>
                  <TableCell className="text-center text-xs font-black tabular-nums text-content">
                    {formatNumber(staff.invoices)}
                  </TableCell>
                  <TableCell className="text-end text-xs font-black text-content">
                    <Money value={staff.revenue} className="font-black" />
                  </TableCell>
                  <TableCell className="text-end text-xs font-black text-success">
                    <Money value={staff.commission} className="font-black" />
                  </TableCell>
                  <TableCell className="text-end text-xs font-black text-content">
                    <Money value={staff.avgTicket} className="font-black" />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </OpTable>
        </div>
        </>
      )}

      {onExport && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={onExport}
            className="text-[10px] font-black text-accent underline-offset-4 hover:underline"
          >
            {t("opRep.team.exportCsv")}
          </button>
        </div>
      )}
    </TableCard>
  );
}

type LedgerFilter = "all" | "in" | "out";

/**
 * The cash movement ledger.
 *
 * The search box used to call the translation function through a row variable
 * that had the same name, so typing a single character threw
 * `t is not a function` and the error boundary took the whole page down.
 * Nothing in this component shadows `t`.
 */
export function LedgerTable({
  rows,
  unavailable,
  onExport,
  serverTotal,
  page: pageProp,
  pageSize: pageSizeProp,
  onPageChange,
  onPageSizeChange,
  query: queryProp,
  onQueryChange,
  filter: filterProp,
  onFilterChange,
  voidedCount,
  voidedValue: voidedValueProp,
  loading,
}: {
  rows: LedgerRow[];
  unavailable?: boolean;
  onExport?: (rows?: LedgerRow[]) => void;
  /** Server mode: rows arrive already filtered/paginated by the API. */
  serverTotal?: number;
  page?: number;
  pageSize?: number;
  onPageChange?: (page: number) => void;
  onPageSizeChange?: (size: number) => void;
  query?: string;
  onQueryChange?: (query: string) => void;
  filter?: LedgerFilter;
  onFilterChange?: (filter: LedgerFilter) => void;
  voidedCount?: number;
  voidedValue?: number;
  loading?: boolean;
}) {
  const { t, i18n } = useTranslation("owner");
  const [queryState, setQueryState] = useState("");
  const [filterState, setFilterState] = useState<LedgerFilter>("all");
  const [pageState, setPageState] = useState(1);
  const [pageSizeState, setPageSizeState] = useState(15);
  const paginationLocale = i18n.resolvedLanguage?.startsWith("en") ? "en" : "ar";

  const isServer = serverTotal !== undefined;
  const query = isServer ? (queryProp ?? "") : queryState;
  const filter: LedgerFilter = isServer ? (filterProp ?? "all") : filterState;
  const page = isServer ? (pageProp ?? 1) : pageState;
  const pageSize = isServer ? (pageSizeProp ?? 15) : pageSizeState;

  const handleQueryChange = (value: string) => {
    if (isServer) onQueryChange?.(value);
    else {
      setQueryState(value);
      setPageState(1);
    }
  };
  const handleFilterChange = (value: LedgerFilter) => {
    if (isServer) onFilterChange?.(value);
    else {
      setFilterState(value);
      setPageState(1);
    }
  };
  const handlePageChange = (next: number) => {
    if (isServer) onPageChange?.(next);
    else setPageState(next);
  };
  const handlePageSizeChange = (size: number) => {
    if (isServer) onPageSizeChange?.(size);
    else {
      setPageSizeState(size);
      setPageState(1);
    }
  };

  const localFiltered = useMemo(() => {
    const needle = queryState.trim().toLowerCase();
    return rows.filter((row) => {
      if (filterState !== "all" && row.direction !== filterState) return false;
      if (!needle) return true;
      const haystack = [
        row.note,
        row.type,
        row.typeLabelKey,
        row.method,
        row.date,
        row.referenceNo,
        row.amount,
        row.direction === "in" ? t("opRepHook.deposit") : t("opRepHook.expense"),
        row.voided ? t("opRep.history.voided") : "",
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(needle);
    });
  }, [rows, queryState, filterState, t]);

  const filtered = isServer ? rows : localFiltered;
  const total = isServer ? (serverTotal ?? rows.length) : filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const pageRows = isServer ? rows : filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  const voidedRows = isServer ? [] : rows.filter((row) => row.voided);
  const voidedValue = isServer
    ? (voidedValueProp ?? 0)
    : voidedRows.reduce((sum, row) => sum + row.amount, 0);
  const voidedDisplayCount = isServer ? (voidedCount ?? 0) : voidedRows.length;

  if (unavailable) return <OpEmpty title={t("opRep.panel.unavailable")} />;

  return (
    <TableCard
      title={t("opRep.history.emptyTitle", { defaultValue: t("opRep.history.exportCsv") })}
      count={total}
      footer={
        total > 0 ? (
          <Pagination
            paginator={createPaginationState({ page: safePage, size: pageSize, total })}
            onPageChange={handlePageChange}
            onSizeChange={handlePageSizeChange}
            sizeOptions={[15, 20, 25, 30]}
            locale={paginationLocale}
          />
        ) : undefined
      }
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search size={15} className="absolute end-3 top-1/2 -translate-y-1/2 text-content-secondary" aria-hidden="true" />
          <Input
            value={query}
            onChange={(event) => handleQueryChange(event.target.value)}
            placeholder={t("opRep.history.searchPlaceholder")}
            aria-label={t("opRep.history.searchAria")}
            className="h-10 rounded-xl pe-9 text-xs font-bold"
          />
        </div>

        <div className="flex items-center gap-1 rounded-xl border border-line bg-sunken/40 p-1" role="group" aria-label={t("opRep.history.filterAria")}>
          {(["all", "in", "out"] as LedgerFilter[]).map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => handleFilterChange(value)}
              aria-pressed={filter === value}
              className={cn(
                "h-8 rounded-lg px-3 text-[10px] font-black transition-colors",
                filter === value ? "bg-accent text-white" : "text-content-secondary hover:text-content",
              )}
            >
              {t(
                value === "all"
                  ? "opRep.history.filterAll"
                  : value === "in"
                    ? "opRep.history.filterIn"
                    : "opRep.history.filterOut",
              )}
            </button>
          ))}
        </div>

        {onExport && (
          <button
            type="button"
            onClick={() => (isServer ? onExport() : onExport(filtered))}
            className="h-10 shrink-0 rounded-xl border border-line px-4 text-[10px] font-black text-content transition-colors hover:border-accent/40 hover:text-accent"
          >
            {t("opRep.history.exportCsv")}
          </button>
        )}
      </div>

      {loading && (
        <span role="status" className="sr-only">
          {t("opRep.loading")}
        </span>
      )}

      {voidedDisplayCount > 0 && (
        <p className="flex items-center gap-1.5 text-[10px] font-bold text-warning">
          <Badge variant="warning" size="sm" className="tracking-normal">{t("opRep.history.voided")}</Badge>
          {t("opRep.history.voidedHint", { count: voidedDisplayCount, value: formatCurrency(voidedValue) })}
        </p>
      )}

      {!pageRows.length ? (
        <OpEmpty
          title={total === 0 && !query ? t("opRep.history.emptyTitle") : t("opRep.history.emptyTitleSearch")}
          hint={total === 0 && !query ? t("opRep.history.emptyHint") : t("opRep.history.emptyHintSearch")}
        />
      ) : (
        <>
          <div className={cn("overflow-x-auto", loading && "opacity-60")} aria-busy={loading || undefined}>
            <OpTable>
              <TableHeader>
                <TableRow className="border-line bg-sunken/30">
                  <TableHead className="text-start">{t("opRep.history.thDate")}</TableHead>
                  <TableHead className="text-start">{t("opRep.history.thNote")}</TableHead>
                  <TableHead className="text-start">{t("opRep.history.thType")}</TableHead>
                  <TableHead className="text-center">{t("opRep.history.thDirection")}</TableHead>
                  <TableHead className="text-start">{t("opRep.history.thReference")}</TableHead>
                  <TableHead className="text-end">{t("opRep.history.thValue")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pageRows.map((row) => (
                  <TableRow
                    key={`${row.id}-${row.date}-${row.time}`}
                    className={cn("border-line transition-colors hover:bg-sunken/40", row.voided && "opacity-60")}
                  >
                    <TableCell className="whitespace-nowrap">
                      <div className="flex flex-col">
                        <span className="text-xs font-black tabular-nums text-content">{longDayLabel(row.date)}</span>
                        <span className="text-[10px] font-bold tabular-nums text-content-secondary">{row.time}</span>
                      </div>
                    </TableCell>
                    <TableCell className="max-w-[220px]">
                      <p className="truncate text-xs font-bold text-content" title={row.note}>
                        {row.note || t("opRepHook.noteFallback")}
                      </p>
                      {row.methodLabelKey && (
                        <p className="mt-0.5 text-[10px] font-bold text-content-secondary">{t(row.methodLabelKey)}</p>
                      )}
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap items-center gap-1">
                        <Badge variant="secondary" size="sm" className="tracking-normal">
                          {t(row.typeLabelKey)}
                        </Badge>
                        {row.voided && (
                          <Badge variant="danger" size="sm" className="tracking-normal">
                            {t("opRep.history.voided")}
                          </Badge>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="text-center">
                      <span
                        className={cn(
                          "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[10px] font-black",
                          row.direction === "in" ? "bg-success-bg text-success-content" : "bg-danger-bg text-danger-content",
                        )}
                      >
                        {row.direction === "in" ? (
                          <ArrowUp size={12} aria-hidden="true" />
                        ) : (
                          <ArrowDown size={12} aria-hidden="true" />
                        )}
                        {row.direction === "in" ? t("opRepHook.deposit") : t("opRepHook.expense")}
                      </span>
                    </TableCell>
                    <TableCell className="text-start">
                      <span dir="ltr" className="text-[10px] font-bold tabular-nums text-content-secondary">
                        {row.referenceNo || "—"}
                      </span>
                    </TableCell>
                    <TableCell className="text-end">
                      <Money
                        value={row.direction === "in" ? row.amount : -row.amount}
                        signed
                        className={cn("text-xs font-black", row.direction === "in" ? "text-success" : "text-danger")}
                      />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </OpTable>
          </div>
        </>
      )}
    </TableCard>
  );
}
