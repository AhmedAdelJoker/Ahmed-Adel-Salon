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

import { cn, formatMoneyExact } from "@/lib/core/utils";

import type { LedgerRow } from "@/features/operational-reports/types";
import { longDayLabel } from "@/features/operational-reports/utils";
import { OpEmpty, OpTable } from "@/features/operational-reports/components/OpPrimitives";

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
  error,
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
  /** Failed fetch message; cached rows stay visible under it. */
  error?: string | null;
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
      title={total > 0 ? t("opRep.history.title") : t("opRep.history.emptyTitle")}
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
                "h-8 rounded-lg px-3 text-[11px] font-black transition-colors",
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
            className="h-10 shrink-0 rounded-xl border border-line px-4 text-[11px] font-black text-content transition-colors hover:border-accent/40 hover:text-accent"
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
        <p className="flex items-center gap-1.5 text-[11px] font-bold text-warning">
          <Badge variant="warning" size="sm" className="tracking-normal">{t("opRep.history.voided")}</Badge>
          {t("opRep.history.voidedHint", { count: voidedDisplayCount, value: formatMoneyExact(voidedValue) })}
        </p>
      )}

      {error && pageRows.length > 0 && (
        <p role="alert" className="rounded-xl border border-danger-line bg-danger-bg px-3 py-2 text-[11px] font-bold text-danger-content">
          {error}
        </p>
      )}

      {!pageRows.length ? (
        error ? (
          <p role="alert" className="rounded-xl border border-danger-line bg-danger-bg px-3 py-2 text-[11px] font-bold text-danger-content">
            {error}
          </p>
        ) : (
          <OpEmpty
            title={total === 0 && !query ? t("opRep.history.emptyTitle") : t("opRep.history.emptyTitleSearch")}
            hint={total === 0 && !query ? t("opRep.history.emptyHint") : t("opRep.history.emptyHintSearch")}
          />
        )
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
                        <span className="text-[11px] font-bold tabular-nums text-content-secondary">{row.time}</span>
                      </div>
                    </TableCell>
                    <TableCell className="max-w-[220px]">
                      <p className="truncate text-xs font-bold text-content" title={row.note}>
                        {row.note || t("opRepHook.noteFallback")}
                      </p>
                      {row.methodLabelKey && (
                        <p className="mt-0.5 text-[11px] font-bold text-content-secondary">{t(row.methodLabelKey)}</p>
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
                          "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-black",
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
                      <span dir="ltr" className="text-[11px] font-bold tabular-nums text-content-secondary">
                        {row.referenceNo || "—"}
                      </span>
                    </TableCell>
                    <TableCell className="text-end">
                      {/* Exact cents: a ledger column must add up as stored,
                          and whole-unit rounding can print 0 for a real movement. */}
                      <span
                        dir="ltr"
                        className={cn("whitespace-nowrap text-xs font-black tabular-nums", row.direction === "in" ? "text-success" : "text-danger")}
                      >
                        {row.direction === "in" ? "+" : "-"}
                        {formatMoneyExact(row.amount)}
                      </span>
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
