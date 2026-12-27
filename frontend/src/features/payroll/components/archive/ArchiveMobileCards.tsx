import { useRef } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useTranslation } from "react-i18next";
import { CheckSquare, Lock, Square, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { PremiumCard } from "@/components/shared/PremiumUI";
import { Money } from "@/components/shared/Money";
import { cn } from "@/lib/core/utils";
import exportService from "@/services/exportService";
import { PayrollStatusBadge } from "@/features/payroll/components/PayrollStatusBadge";
import { usePayrollMoney } from "@/features/payroll/hooks/usePayrollMoney";
import {
  archiveMethodLabel,
  archiveMonthLabel,
  archiveStatusLabel,
} from "@/features/payroll/archiveFormat";
import type { ArchiveRow } from "@/features/payroll/archiveTypes";

/**
 * Mobile card list of the payroll archive.
 *
 * Owns its virtualizer and scroll container (the two halves of one binding);
 * the page passes the `virtualized` flag it derives from the print media
 * query, so print always renders the full loaded set.
 */
export function ArchiveMobileCards({
  items,
  virtualized,
  selectedIds,
  onToggleSelect,
  isRowLocked,
  onOpenDetail,
  onDelete,
  isOwner,
}: {
  items: ArchiveRow[];
  virtualized: boolean;
  selectedIds: Set<string>;
  onToggleSelect: (id: string | number) => void;
  isRowLocked: (row: ArchiveRow) => boolean;
  onOpenDetail: (item: ArchiveRow) => void;
  onDelete: (id: string) => void;
  isOwner: boolean;
}) {
  const { t } = useTranslation("owner");
  const money = usePayrollMoney();

  const scrollRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 176,
    overscan: 6,
    enabled: virtualized,
  });
  const virtualItems = virtualizer.getVirtualItems();
  const rows = virtualized
    ? virtualItems.map((vr) => ({ item: items[vr.index], index: vr.index, start: vr.start }))
    : items.map((item, index) => ({ item, index, start: 0 }));

  return (
    <div
      ref={scrollRef}
      className={virtualized ? "relative h-[75vh] overflow-auto lg:hidden" : "grid grid-cols-1 gap-3 p-4 lg:hidden"}
    >
      {virtualized ? (
        <div aria-hidden className="w-full" style={{ height: virtualizer.getTotalSize() }} />
      ) : null}
      {rows.map(({ item, index: rowIndex, start }) => {
        const status = String(item.status || "");
        const name = String(item.employee_name_snapshot || "—");
        const rowId = String(item.id);
        const isSelected = selectedIds.has(rowId);
        const rowLocked = isRowLocked(item);
        const card = (
          <PremiumCard
            key={rowId}
            className={cn("space-y-3 p-4", isSelected && "ring-2 ring-warning-line")}
            animate={false}
            hoverable={false}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <button
                  type="button"
                  onClick={() => onToggleSelect(item.id as string | number)}
                  aria-pressed={isSelected}
                  aria-label={t("payrollArch.selectRow", { name })}
                  className={cn(
                    "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500/60",
                    isSelected
                      ? "border-transparent bg-accent text-white"
                      : "border-line bg-raised hover:border-line-strong",
                  )}
                >
                  {isSelected ? <CheckSquare size={15} aria-hidden /> : <Square size={15} aria-hidden />}
                </button>
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-line bg-sunken text-sm font-black text-content-accent">
                  {(name || "U").slice(0, 1).toUpperCase()}
                </span>
                <div className="min-w-0">
                  <div className="truncate text-sm font-black text-content">{name}</div>
                  <div className="truncate text-[11px] font-bold text-content-tertiary">
                    {String(item.role_snapshot || "—")} · {archiveMonthLabel(t, item.period_month)} {String(item.period_year)}
                  </div>
                </div>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1">
                <PayrollStatusBadge status={status} label={archiveStatusLabel(t, status)} />
                {rowLocked ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-warning-line bg-warning-bg px-2 py-px text-[9px] font-black text-warning-content">
                    <Lock size={9} aria-hidden />
                    {t("payroll.periodLocked")}
                  </span>
                ) : null}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-xl border border-line bg-sunken p-3">
                <div className="text-[11px] font-black text-content-tertiary">{t("payrollArch.net")}</div>
                <div className="mt-0.5"><Money value={money.convert(Number(item.net_salary) || 0)} currencyCode={money.currency} signed className="font-black" /></div>
              </div>
              <div className="rounded-xl border border-line bg-sunken p-3">
                <div className="text-[11px] font-black text-content-tertiary">{t("payrollArch.method")}</div>
                <div className="mt-0.5 text-sm font-black text-content">{archiveMethodLabel(t, item.payment_method)}</div>
              </div>
            </div>

            <div className="flex gap-2">
              <Button
                variant="outline"
                onClick={() => onOpenDetail(item)}
                className="h-9 flex-1 rounded-xl text-[11px] font-black"
              >
                {t("payrollArch.details")}
              </Button>
              <Button
                variant="outline"
                onClick={() =>
                  exportService.downloadPdf(
                    `/exports/payroll/${String(item.id)}/pdf`,
                    `payslip_${String(item.employee_name_snapshot)}`,
                  )
                }
                className="h-9 flex-1 rounded-xl border-success-line bg-success-bg text-[11px] font-black text-success-content"
              >
                PDF
              </Button>
              {isOwner ? (
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => onDelete(String(item.id))}
                  disabled={status === "paid" || rowLocked}
                  title={rowLocked ? t("payroll.periodLocked") : undefined}
                  className="h-9 w-9 shrink-0 rounded-xl text-content-tertiary hover:bg-danger-bg hover:text-danger-content disabled:opacity-40"
                  aria-label={t("payrollArch.deleteFromArchive")}
                >
                  <Trash2 size={14} aria-hidden />
                </Button>
              ) : null}
            </div>
          </PremiumCard>
        );
        return virtualized ? (
          <div
            key={rowId}
            ref={(el) => {
              if (el) virtualizer.measureElement(el);
            }}
            data-index={rowIndex}
            style={{ position: "absolute", top: start, insetInlineStart: 16, insetInlineEnd: 16 }}
          >
            {card}
          </div>
        ) : (
          card
        );
      })}
      {items.length === 0 ? (
        <div className="py-10 text-center text-sm font-bold text-content-tertiary">{t("payrollArch.noResultsShort")}</div>
      ) : null}
    </div>
  );
}
