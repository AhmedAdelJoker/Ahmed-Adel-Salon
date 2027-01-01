import { useEffect, useMemo, useState } from "react";
import {
  CheckCheck,
  Download,
  FileSpreadsheet,
  FileText,
  FileType2,
  Loader2,
  RefreshCw,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/core/utils";
import type { ExpenseExportColumn } from "@/types/expenses";
import type { ExportColumnsStatus } from "@/features/expenses/hooks/useExpenseExport";

export type ExpenseExportFormat = "excel" | "csv" | "pdf";

interface ExpenseExportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  columns: ExpenseExportColumn[];
  exporting: boolean;
  /** Progress of the column catalogue request; drives loading vs error UI. */
  columnsStatus?: ExportColumnsStatus;
  /** Re-requests the column catalogue after a failure. */
  onRetryColumns?: () => void;
  onExport: (
    format: ExpenseExportFormat,
    columns: string[],
  ) => Promise<boolean | void> | boolean | void;
}

const FORMAT_OPTIONS: Array<{ id: ExpenseExportFormat; icon: typeof FileSpreadsheet; hint: string }> = [
  { id: "excel", icon: FileSpreadsheet, hint: "hintExcel" },
  { id: "csv", icon: FileText, hint: "hintCsv" },
  { id: "pdf", icon: FileType2, hint: "hintPdf" },
];

const PDF_MAX_COLUMNS = 8;

/**
 * Export composer: choose the format and the exact columns first, so the file
 * that leaves the system is the one the accountant will review later in Excel
 * or any other program. PDF is width-limited and says so before it fails.
 */
export function ExpenseExportDialog({
  open,
  onOpenChange,
  columns,
  exporting,
  columnsStatus = "idle",
  onRetryColumns,
  onExport,
}: ExpenseExportDialogProps) {
  const { t } = useTranslation("owner");
  const [format, setFormat] = useState<ExpenseExportFormat>("excel");
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSelected(columns.map((column) => column.key));
  }, [open, columns]);

  const selectedSet = useMemo(() => new Set(selected), [selected]);
  const allSelected = columns.length > 0 && selected.length === columns.length;
  const pdfTooWide = format === "pdf" && selected.length > PDF_MAX_COLUMNS;
  const canExport = selected.length > 0 && !pdfTooWide && !busy && !exporting;

  const toggle = (key: string) => {
    setSelected((previous) =>
      previous.includes(key) ? previous.filter((item) => item !== key) : [...previous, key],
    );
  };

  const handleExport = async () => {
    if (!canExport) return;
    setBusy(true);
    try {
      const result = await onExport(format, selected);
      if (result !== false) onOpenChange(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!busy) onOpenChange(next); }}>
      <DialogContent className="max-w-2xl overflow-hidden rounded-[1.75rem] border-line bg-raised p-0 shadow-premium">
        <DialogHeader className="border-b border-line bg-gradient-to-br from-sunken/60 to-raised p-5 pb-4">
          <DialogTitle className="flex items-center gap-3 text-base font-black text-content">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-accent/25 bg-accent/10 text-content-accent">
              <Download size={17} aria-hidden="true" />
            </span>
            {t("expenses.exportDialogTitle")}
          </DialogTitle>
          <DialogDescription className="text-[11px] font-bold leading-relaxed text-content-secondary">
            {t("expenses.exportDialogDesc")}
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[64vh] space-y-5 overflow-y-auto p-5">
          <div>
            <p className="mb-2 text-[12px] font-black uppercase tracking-[0.14em] text-content-tertiary">{t("expenses.exportFormat")}</p>
            <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label={t("expenses.exportFormat")}>
              {FORMAT_OPTIONS.map((option) => {
                const active = format === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setFormat(option.id)}
                    className={cn(
                      "flex min-h-16 flex-col items-center justify-center gap-1 rounded-xl border px-2 py-2 text-[11px] font-black transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40",
                      active
                        ? "border-accent/50 bg-accent-soft text-content-accent shadow-soft"
                        : "border-line bg-sunken/40 text-content-secondary hover:border-accent/30 hover:bg-sunken",
                    )}
                  >
                    <option.icon size={17} aria-hidden="true" />
                    {t(`expenses.exportFormat_${option.id}`)}
                    <span className="text-[11px] font-bold text-content-tertiary">{t(`expenses.${option.hint}`)}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <p className="text-[12px] font-black uppercase tracking-[0.14em] text-content-tertiary">
                {t("expenses.exportColumns")}
                <span className="ms-1.5 rounded-full bg-accent-soft px-1.5 py-0.5 text-[11px] text-content-accent tabular-nums">{selected.length}/{columns.length}</span>
              </p>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setSelected(columns.map((column) => column.key))}
                  disabled={allSelected}
                  className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-[12px] font-black text-content-secondary transition-colors hover:bg-sunken hover:text-content disabled:opacity-40"
                >
                  <CheckCheck size={12} aria-hidden="true" /> {t("expenses.selectAllColumns")}
                </button>
                <button
                  type="button"
                  onClick={() => setSelected([])}
                  disabled={selected.length === 0}
                  className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-[12px] font-black text-content-secondary transition-colors hover:bg-sunken hover:text-content disabled:opacity-40"
                >
                  <X size={12} aria-hidden="true" /> {t("expenses.clearColumns")}
                </button>
              </div>
            </div>

            {columns.length === 0 ? (
              // The request failed (or answered with no columns): say so and
              // offer a retry instead of a loading line that never resolves.
              columnsStatus === "error" || columnsStatus === "ready" ? (
                <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-danger-line bg-danger-bg p-4">
                  <p className="min-w-0 text-xs font-bold text-danger-content">
                    {t("expenses.exportColumnsFailed")}
                  </p>
                  {onRetryColumns && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={onRetryColumns}
                      className="h-9 rounded-xl border-danger-line bg-raised font-black text-danger-content hover:bg-danger-bg"
                    >
                      <RefreshCw size={13} className="me-1.5" aria-hidden="true" />
                      {t("expenses.retry")}
                    </Button>
                  )}
                </div>
              ) : (
                <p role="status" className="rounded-xl border border-line bg-sunken/40 p-4 text-xs font-bold text-content-secondary">
                  {t("expenses.exportColumnsLoading")}
                </p>
              )
            ) : (
              <div className="grid grid-cols-1 gap-1.5 rounded-2xl border border-line bg-sunken/30 p-2 sm:grid-cols-2">
                {columns.map((column) => {
                  const checked = selectedSet.has(column.key);
                  return (
                    <label
                      key={column.key}
                      className={cn(
                        "flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-[11px] font-bold transition-colors",
                        checked ? "bg-raised text-content shadow-soft" : "text-content-secondary hover:bg-raised/60",
                      )}
                    >
                      <Checkbox checked={checked} onCheckedChange={() => toggle(column.key)} aria-label={column.label} />
                      <span className="min-w-0 flex-1 truncate">{column.label}</span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          {pdfTooWide && (
            <p role="alert" className="rounded-xl border border-warning-line bg-warning-soft px-3 py-2 text-[11px] font-black text-warning-content">
              {t("expenses.pdfColumnsLimit", { max: PDF_MAX_COLUMNS })}
            </p>
          )}
        </div>

        <DialogFooter className="flex-row gap-2 border-t border-line bg-sunken/40 p-5 pt-4">
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={busy}
            className="h-11 flex-1 rounded-xl font-black"
          >
            {t("expenses.cancel")}
          </Button>
          <Button
            onClick={handleExport}
            disabled={!canExport}
            className="h-11 flex-1 rounded-xl font-black shadow-accent"
          >
            {busy || exporting ? <Loader2 size={14} className="me-1.5 animate-spin" aria-hidden="true" /> : <Download size={14} className="me-1.5" aria-hidden="true" />}
            {t("expenses.exportNow", { count: selected.length })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default ExpenseExportDialog;
