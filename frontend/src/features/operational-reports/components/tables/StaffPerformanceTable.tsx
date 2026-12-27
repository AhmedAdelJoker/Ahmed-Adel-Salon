import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Search } from "lucide-react";
import { useTranslation } from "react-i18next";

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
import { cn, formatNumber } from "@/lib/core/utils";
import { TABLE_PAGE_SIZE, usePagedRows } from "@/lib/ui/tablePagination";

import type { StaffRank } from "@/features/operational-reports/types";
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
                        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-[11px] font-black text-white"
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
            className="text-[11px] font-black text-accent underline-offset-4 hover:underline"
          >
            {t("opRep.team.exportCsv")}
          </button>
        </div>
      )}
    </TableCard>
  );
}
