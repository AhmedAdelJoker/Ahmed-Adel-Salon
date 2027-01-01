import { Search, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/core/utils";
import { Button } from "@/components/ui/button";
import type {
  MonthInvoiceFilterState,
  MonthInvoiceStatusFilter,
} from "@/features/invoice-archive/types";

export interface MonthInvoiceFiltersProps {
  filters: MonthInvoiceFilterState;
  onFiltersChange: (patch: Partial<MonthInvoiceFilterState>) => void;
  onClear: () => void;
  /** Filtered total from the last fetch; shown as a result-count hint. */
  total?: number;
}

const STATUS_OPTIONS: {
  value: MonthInvoiceStatusFilter;
  labelKey: string;
}[] = [
  { value: "all", labelKey: "invoiceArchive.invoiceStatusAll" },
  { value: "final", labelKey: "invoiceArchive.invoiceStatusFinal" },
  { value: "voided", labelKey: "invoiceArchive.invoiceStatusVoided" },
];

/**
 * F-09: compact filter bar for the invoices of one archived month. Rendered
 * inside the expanded month panel, above the invoice grid. Chip styling
 * mirrors ArchiveToolbar's month-status chips; the `q` input is debounced in
 * the hook before it triggers a refetch.
 */
export function MonthInvoiceFilters({
  filters,
  onFiltersChange,
  onClear,
  total,
}: MonthInvoiceFiltersProps) {
  const { t } = useTranslation("owner");
  const hasActiveFilters =
    filters.status !== "all" ||
    filters.q.trim() !== "" ||
    filters.fromDate !== "" ||
    filters.toDate !== "";

  return (
    <div
      role="group"
      aria-label={t("invoiceArchive.filtersAria")}
      className="flex flex-wrap items-center gap-2 border-b border-line/50 px-4 py-2.5"
    >
      <div
        role="group"
        aria-label={t("invoiceArchive.filtersStatus")}
        className="flex shrink-0 items-center gap-1"
      >
        {STATUS_OPTIONS.map((option) => (
          <button
            key={option.value}
            type="button"
            onClick={() => onFiltersChange({ status: option.value })}
            aria-pressed={filters.status === option.value}
            className={cn(
              "h-8 shrink-0 rounded-lg px-3 text-[10px] font-black transition-all",
              filters.status === option.value
                ? "bg-accent text-white shadow-sm"
                : "border border-line/70 bg-raised text-content-secondary hover:border-accent/30 hover:text-content",
            )}
          >
            {t(option.labelKey)}
          </button>
        ))}
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <input
          type="date"
          value={filters.fromDate}
          max={filters.toDate || undefined}
          onChange={(event) => onFiltersChange({ fromDate: event.target.value })}
          aria-label={t("invoiceArchive.filterFromDate")}
          className="h-8 w-[7.25rem] rounded-lg border border-line bg-sunken/40 px-2 text-[10px] font-bold text-content outline-none transition-colors focus:border-accent/60 focus:ring-2 focus:ring-accent/20"
        />
        <input
          type="date"
          value={filters.toDate}
          min={filters.fromDate || undefined}
          onChange={(event) => onFiltersChange({ toDate: event.target.value })}
          aria-label={t("invoiceArchive.filterToDate")}
          className="h-8 w-[7.25rem] rounded-lg border border-line bg-sunken/40 px-2 text-[10px] font-bold text-content outline-none transition-colors focus:border-accent/60 focus:ring-2 focus:ring-accent/20"
        />
      </div>

      <div className="relative min-w-0 flex-1 basis-44">
        <Search
          size={13}
          className="pointer-events-none absolute start-2.5 top-1/2 -translate-y-1/2 text-content-secondary"
        />
        <input
          type="text"
          value={filters.q}
          onChange={(event) => onFiltersChange({ q: event.target.value })}
          placeholder={t("invoiceArchive.filterSearchPlaceholder")}
          aria-label={t("invoiceArchive.filterSearchPlaceholder")}
          className="h-8 w-full rounded-lg border border-line bg-sunken/40 pe-2.5 ps-7 text-[10px] font-bold text-content outline-none transition-colors placeholder:text-content-secondary/60 focus:border-accent/60 focus:ring-2 focus:ring-accent/20"
        />
      </div>

      {hasActiveFilters && (
        <>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onClear}
            className="h-8 shrink-0 rounded-lg px-2.5 text-[10px] font-black text-content-secondary hover:text-danger"
          >
            <X size={11} />
            {t("invoiceArchive.clearFilters")}
          </Button>
          {typeof total === "number" && (
            <span className="shrink-0 text-[9px] font-bold tabular-nums text-content-secondary">
              {t("invoiceArchive.filteredResultsCount", { count: total })}
            </span>
          )}
        </>
      )}
    </div>
  );
}