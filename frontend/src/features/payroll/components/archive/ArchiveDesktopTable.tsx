import { useRef } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useTranslation } from "react-i18next";
import {
  Archive,
  ArrowDown,
  ArrowUp,
  Calendar,
  CheckSquare,
  FileText,
  Lock,
  Square,
  Trash2,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Money } from "@/components/shared/Money";
import { cn } from "@/lib/core/utils";
import { getIntlLocale } from "@/lib/format/locale";
import exportService from "@/services/exportService";
import { PayrollStatusBadge } from "@/features/payroll/components/PayrollStatusBadge";
import { usePayrollMoney } from "@/features/payroll/hooks/usePayrollMoney";
import {
  archiveMethodLabel,
  archiveMonthLabel,
  archiveStatusLabel,
} from "@/features/payroll/archiveFormat";
import type { ArchiveRow } from "@/features/payroll/archiveTypes";

export type SortKey = "period" | "net" | "name" | "status";
export type SortDir = "asc" | "desc";

function SortableTh({
  label,
  active,
  dir,
  onClick,
  align = "start",
}: {
  label: string;
  active: boolean;
  dir: SortDir;
  onClick: () => void;
  align?: "start" | "center" | "end";
}) {
  return (
    <th
      scope="col"
      aria-sort={active ? (dir === "asc" ? "ascending" : "descending") : "none"}
      className={cn(
        "payroll-cell-wide text-[11px] font-black uppercase tracking-[0.14em] text-content-tertiary",
        align === "end" && "text-end",
        align === "center" && "text-center",
      )}
    >
      <button
        type="button"
        onClick={onClick}
        className={cn(
          "inline-flex items-center gap-1 rounded transition-colors hover:text-content focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500/60",
          active && "text-content",
          align === "end" && "flex-row-reverse",
        )}
      >
        {label}
        {active ? dir === "asc" ? <ArrowUp size={12} aria-hidden /> : <ArrowDown size={12} aria-hidden /> : null}
      </button>
    </th>
  );
}

/**
 * Desktop table view of the payroll archive.
 *
 * Owns its virtualizer and scroll container (the two halves of one binding);
 * the page passes the `virtualized` flag it derives from the print media
 * query, so print always renders the full loaded set. The `opRep`-style
 * empty state keeps the filters reset as an explicit action.
 */
export function ArchiveDesktopTable({
  items,
  virtualized,
  selectedIds,
  allLoadedSelected,
  hasActiveFilters,
  isOwner,
  sortKey,
  sortDir,
  onSort,
  onToggleSelect,
  onToggleSelectAll,
  isRowLocked,
  onOpenDetail,
  onDelete,
  onReset,
}: {
  items: ArchiveRow[];
  virtualized: boolean;
  selectedIds: Set<string>;
  allLoadedSelected: boolean;
  hasActiveFilters: boolean;
  isOwner: boolean;
  sortKey: SortKey;
  sortDir: SortDir;
  onSort: (key: SortKey) => void;
  onToggleSelect: (id: string | number) => void;
  onToggleSelectAll: () => void;
  isRowLocked: (row: ArchiveRow) => boolean;
  onOpenDetail: (item: ArchiveRow) => void;
  onDelete: (id: string) => void;
  onReset: () => void;
}) {
  const { t, i18n } = useTranslation("owner");
  const money = usePayrollMoney();
  const locale = getIntlLocale(i18n.resolvedLanguage || i18n.language || "ar");

  const scrollRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 57,
    overscan: 12,
    enabled: virtualized,
  });
  const virtualItems = virtualizer.getVirtualItems();
  const rows = virtualized
    ? virtualItems.map((vr) => ({ item: items[vr.index], index: vr.index }))
    : items.map((item, index) => ({ item, index }));

  return (
    <div ref={scrollRef} className="hidden overflow-auto lg:block">
      <table className="w-full min-w-[980px] text-start">
        <thead className="sticky top-0 z-10">
          <tr className="border-b border-line bg-sunken/80 backdrop-blur-sm">
            <th scope="col" className="payroll-cell-tight text-center print:hidden">
              <button
                type="button"
                onClick={onToggleSelectAll}
                disabled={items.length === 0}
                aria-pressed={allLoadedSelected}
                aria-label={t("payrollArch.selectAllLoaded")}
                className="mx-auto flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-raised transition-colors hover:border-line-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500/60 disabled:opacity-40"
              >
                {allLoadedSelected ? <CheckSquare size={14} aria-hidden /> : <Square size={14} aria-hidden />}
              </button>
            </th>
            <SortableTh
              label={t("payrollArch.thEmployee")}
              active={sortKey === "name"}
              dir={sortDir}
              onClick={() => onSort("name")}
            />
            <SortableTh
              label={t("payrollArch.thPeriod")}
              active={sortKey === "period"}
              dir={sortDir}
              onClick={() => onSort("period")}
            />
            <SortableTh
              label={t("payrollArch.thNet")}
              active={sortKey === "net"}
              dir={sortDir}
              onClick={() => onSort("net")}
              align="end"
            />
            <th scope="col" className="payroll-cell-wide text-start text-[11px] font-black uppercase tracking-[0.14em] text-content-tertiary">
              {t("payrollArch.thMethod")}
            </th>
            <th scope="col" className="payroll-cell-wide text-start text-[11px] font-black uppercase tracking-[0.14em] text-content-tertiary">
              {t("payrollArch.thPaidDate")}
            </th>
            <SortableTh
              label={t("payrollArch.thStatus")}
              active={sortKey === "status"}
              dir={sortDir}
              onClick={() => onSort("status")}
              align="center"
            />
            <th scope="col" className="payroll-cell-wide text-center text-[11px] font-black uppercase tracking-[0.14em] text-content-tertiary print:hidden">
              {t("payrollArch.thActions")}
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line-subtle">
          {virtualized && virtualItems.length > 0 ? (
            <tr aria-hidden>
              <td colSpan={8} className="border-0 p-0" style={{ height: virtualItems[0].start }} />
            </tr>
          ) : null}
          {rows.map(({ item, index: rowIndex }) => {
            const status = String(item.status || "");
            const name = String(item.employee_name_snapshot || t("payrollArch.unspecified"));
            const rowId = String(item.id);
            const isSelected = selectedIds.has(rowId);
            const rowLocked = isRowLocked(item);
            return (
              <tr
                key={rowId}
                ref={
                  virtualized
                    ? (el) => {
                        if (el) virtualizer.measureElement(el);
                      }
                    : undefined
                }
                data-index={virtualized ? rowIndex : undefined}
                className={cn("group transition-colors hover:bg-sunken/40", isSelected && "bg-warning-bg/50")}
              >
                <td className="payroll-cell-tight text-center print:hidden">
                  <button
                    type="button"
                    onClick={() => onToggleSelect(item.id as string | number)}
                    aria-pressed={isSelected}
                    aria-label={t("payrollArch.selectRow", { name })}
                    className={cn(
                      "mx-auto flex h-8 w-8 items-center justify-center rounded-lg border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500/60",
                      isSelected
                        ? "border-transparent bg-accent text-white"
                        : "border-line bg-raised hover:border-line-strong",
                    )}
                  >
                    {isSelected ? <CheckSquare size={13} aria-hidden /> : <Square size={13} aria-hidden />}
                  </button>
                </td>
                <td className="payroll-cell-lg">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-line bg-sunken text-xs font-black text-content-accent transition-colors group-hover:border-line-accent group-hover:bg-accent-soft/30">
                      {(name || "U").slice(0, 1).toUpperCase()}
                    </span>
                    <div className="min-w-0">
                      <div className="truncate text-sm font-black text-content">{name}</div>
                      <div className="truncate text-[11px] font-bold text-content-tertiary">
                        {String(item.role_snapshot || "—")}
                      </div>
                    </div>
                  </div>
                </td>
                <td className="payroll-cell-lg">
                  <div className="flex items-center gap-2 text-xs font-black tabular-nums text-content">
                    <Calendar size={13} className="text-content-tertiary" aria-hidden />
                    <span>
                      {archiveMonthLabel(t, item.period_month)} {String(item.period_year)}
                    </span>
                  </div>
                </td>
                <td className="payroll-cell-lg text-end">
                  <Money value={money.convert(Number(item.net_salary) || 0)} currencyCode={money.currency} signed className="rounded-lg bg-sunken px-2 py-1 text-sm font-black" />
                </td>
                <td className="payroll-cell-lg text-xs font-bold text-content-secondary">{archiveMethodLabel(t, item.payment_method)}</td>
                <td className="payroll-cell-lg text-xs font-bold tabular-nums text-content-tertiary">
                  {item.payment_date ? new Date(String(item.payment_date)).toLocaleDateString(locale) : "—"}
                </td>
                <td className="payroll-cell-lg text-center">
                  <div className="flex flex-col items-center gap-1">
                    <PayrollStatusBadge status={status} label={archiveStatusLabel(t, status)} />
                    {rowLocked ? (
                      <span className="inline-flex items-center gap-1 rounded-full border border-warning-line bg-warning-bg px-2 py-px text-[9px] font-black text-warning-content">
                        <Lock size={9} aria-hidden />
                        {t("payroll.periodLocked")}
                      </span>
                    ) : null}
                  </div>
                </td>
                <td className="payroll-cell-lg text-center print:hidden">
                  <div className="flex items-center justify-center gap-1.5">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => onOpenDetail(item)}
                      className="h-8 rounded-xl text-[11px] font-black"
                    >
                      <FileText size={12} className="me-1.5" aria-hidden />
                      {t("payrollArch.details")}
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        exportService.downloadPdf(
                          `/exports/payroll/${String(item.id)}/pdf`,
                          `payslip_${String(item.employee_name_snapshot)}_${String(item.period_month)}_${String(item.period_year)}`,
                        )
                      }
                      className="h-8 rounded-xl border-success-line bg-success-bg text-[11px] font-black text-success-content hover:bg-success hover:text-white dark:hover:text-zinc-950"
                    >
                      PDF
                    </Button>
                    {isOwner ? (
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => onDelete(String(item.id))}
                        disabled={status === "paid" || rowLocked}
                        title={
                          status === "paid"
                            ? t("payrollArch.cannotDeletePaid")
                            : rowLocked
                              ? t("payroll.periodLocked")
                              : t("payrollArch.deleteFromArchive")
                        }
                        className="h-8 w-8 rounded-xl text-content-tertiary hover:bg-danger-bg hover:text-danger-content disabled:opacity-40"
                        aria-label={t("payrollArch.deleteFromArchive")}
                      >
                        <Trash2 size={14} aria-hidden />
                      </Button>
                    ) : null}
                  </div>
                </td>
              </tr>
            );
          })}
          {virtualized && virtualItems.length > 0 ? (
            <tr aria-hidden>
              <td
                colSpan={8}
                className="border-0 p-0"
                style={{
                  height:
                    virtualizer.getTotalSize() -
                    virtualItems[virtualItems.length - 1].end,
                }}
              />
            </tr>
          ) : null}
          {items.length === 0 ? (
            <tr>
              <td colSpan={8} className="px-6 py-16">
                <div className="flex flex-col items-center gap-2 text-center">
                  <span className="flex h-14 w-14 items-center justify-center rounded-2xl border border-line bg-sunken text-content-tertiary">
                    <Archive size={22} aria-hidden />
                  </span>
                  <p className="text-sm font-black text-content">{t("payrollArch.noResults")}</p>
                  <p className="text-[11px] font-bold text-content-tertiary">{t("payrollArch.noResultsSub")}</p>
                  {hasActiveFilters ? (
                    <Button variant="outline" size="sm" onClick={onReset} className="mt-2 h-8 rounded-xl text-[11px] font-black">
                      {t("payrollArch.resetFilters")}
                    </Button>
                  ) : null}
                </div>
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  );
}
