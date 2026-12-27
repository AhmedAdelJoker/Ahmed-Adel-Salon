import { useTranslation } from "react-i18next";
import { FileSpreadsheet, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";

/**
 * Selection bar of the payroll archive (visible once rows are selected).
 *
 * Scalar props only: the page keeps the selection state and the mutations,
 * the bar reports intent.
 */
export function ArchiveBulkBar({
  selectedCount,
  selectedPaidCount,
  canDelete,
  onExport,
  onDelete,
  onClear,
}: {
  selectedCount: number;
  selectedPaidCount: number;
  /** Whether the signed-in role may delete (owner/admin). */
  canDelete: boolean;
  onExport: () => void;
  onDelete: () => void;
  onClear: () => void;
}) {
  const { t } = useTranslation("owner");

  return (
    <div
      className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-warning-line bg-warning-bg px-3 py-2 print:hidden"
      role="region"
      aria-label={t("payrollArch.bulkActions")}
    >
      <span className="text-sm font-black tabular-nums text-warning-content">
        {t("payrollArch.bulkSelectedCount", { count: selectedCount })}
      </span>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onExport}
          className="h-9 rounded-xl bg-raised px-3 text-[11px] font-black"
        >
          <FileSpreadsheet size={13} className="me-1.5 text-success" aria-hidden />
          {t("payrollArch.exportSelected")}
        </Button>
        {canDelete ? (
          <Button
            type="button"
            size="sm"
            onClick={onDelete}
            disabled={selectedPaidCount > 0}
            title={selectedPaidCount > 0 ? t("payrollArch.cannotDeletePaid") : undefined}
            className="h-9 rounded-xl bg-danger px-3 text-[11px] font-black text-white hover:bg-danger/85 disabled:opacity-50 dark:text-zinc-950"
          >
            <Trash2 size={13} className="me-1.5" aria-hidden />
            {t("payrollArch.bulkDeleteSelected")}
          </Button>
        ) : null}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onClear}
          className="h-9 rounded-xl text-[11px] font-black text-warning-content hover:text-warning-content"
        >
          {t("payrollArch.clearSelection")}
        </Button>
      </div>
    </div>
  );
}
