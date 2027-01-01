import { Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SavedViewsMenu } from "@/features/operational-reports";
import { getDailySummaryLabels } from "@/features/daily-summary/labels";
import type { SettlementSort, SettlementStatusFilter } from "@/features/daily-summary/settlement";

export interface SettlementShiftToolbarProps {
  query: string;
  onQueryChange: (query: string) => void;
  sort: SettlementSort;
  onSortChange: (sort: SettlementSort) => void;
  status: SettlementStatusFilter;
  onStatusChange: (status: SettlementStatusFilter) => void;
  view: "day" | "archive";
  archiveMonth: string;
  selectedShiftId: number | null;
  onApplyView: (payload: Record<string, unknown>) => void;
  resultCount: number;
  totalCount: number;
  isFiltering: boolean;
  hasFilters: boolean;
  labels: ReturnType<typeof getDailySummaryLabels>;
}

/**
 * The shift-details toolbar: search, sort, saved views, and the results row
 * (counts, keyboard hint, clear-filters). Presentational - the page owns the
 * filter state, the deferred query and applySettlementView, and passes them
 * in (CBS-001 split). The SavedViewsMenu `current` keys are byte-identical to
 * the page's applySettlementView contract ({view,status,sort,q,shift,
 * archiveMonth}) - renaming any key silently breaks saved views.
 */
export function SettlementShiftToolbar({
  query,
  onQueryChange,
  sort,
  onSortChange,
  status,
  onStatusChange,
  view,
  archiveMonth,
  selectedShiftId,
  onApplyView,
  resultCount,
  totalCount,
  isFiltering,
  hasFilters,
  labels,
}: SettlementShiftToolbarProps) {
  return (
    <>
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h2 className="text-lg font-black text-content">{labels.shiftDetailsTitle}</h2>
          <p className="mt-0.5 text-[11px] font-bold text-content-secondary">
            {labels.settlementDetailsHint}
          </p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative min-w-0 sm:w-72">
            <Search
              size={15}
              aria-hidden="true"
              className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-content-secondary"
            />
            <Label htmlFor="settlement-search" className="sr-only">{labels.settlementSearchPlaceholder}</Label>
            <Input
              id="settlement-search"
              value={query}
              onChange={(event) => onQueryChange(event.target.value)}
              placeholder={labels.settlementSearchPlaceholder}
              className="h-11 ps-9 pe-9 text-xs"
            />
            {query ? (
              <button
                type="button"
                onClick={() => onQueryChange("")}
                aria-label={labels.settlementClearFilters}
                className="absolute end-1 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-xl text-content-secondary hover:bg-sunken hover:text-content focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <X size={14} aria-hidden="true" />
              </button>
            ) : null}
          </div>

          <div>
            <Label htmlFor="settlement-sort" className="sr-only">{labels.settlementSort}</Label>
            <select
              id="settlement-sort"
              value={sort}
              onChange={(event) => onSortChange(event.target.value as SettlementSort)}
              className="h-11 w-full rounded-xl border border-line bg-raised px-3 text-xs font-bold text-content outline-none focus-visible:ring-2 focus-visible:ring-accent sm:w-48"
            >
              <option value="latest">{labels.settlementSortLatest}</option>
              <option value="shortage">{labels.settlementSortVarianceDesc}</option>
              <option value="overage">{labels.settlementSortVarianceAsc}</option>
            </select>
          </div>
          <SavedViewsMenu
            kind="cashbox_settlement"
            current={{ view, status, sort, q: query, shift: selectedShiftId, archiveMonth }}
            onApply={onApplyView}
          />
        </div>
      </div>

      <div
        aria-busy={isFiltering}
        className="flex min-h-8 items-center justify-between gap-3"
      >
        <p role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-bold tabular-nums text-content-secondary">
          <span>{labels.settlementResults(resultCount, totalCount)}</span>
          <span className="hidden font-medium text-content-tertiary lg:inline">
            {labels.settlementKeyboardHint}
          </span>
        </p>
        {hasFilters ? (
          <Button
            variant="ghost"
            size="sm"
            className="min-h-8 px-2 text-[11px]"
            onClick={() => {
              onQueryChange("");
              onStatusChange("all");
            }}
          >
            <X size={13} aria-hidden="true" />
            {labels.settlementClearFilters}
          </Button>
        ) : null}
      </div>
    </>
  );
}

export default SettlementShiftToolbar;