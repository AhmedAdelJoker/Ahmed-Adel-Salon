import type { ReactNode, RefObject } from "react";
import type { TFunction } from "i18next";
import { Clock, Search } from "lucide-react";

import { Input } from "@/components/ui/input";
import { cn } from "@/lib/core/utils";
import type { QueueSort } from "@/features/approvals/useApprovalQueues";

interface ApprovalsToolbarProps {
  query: string;
  onQueryChange: (value: string) => void;
  staleOnly: boolean;
  onStaleOnlyChange: (value: boolean) => void;
  sort: QueueSort;
  onSortChange: (value: QueueSort) => void;
  shown: number;
  total: number;
  lastUpdatedLabel: string | null;
  searchRef: RefObject<HTMLInputElement>;
  /** Extra tools rendered next to the sort control (e.g. saved views). */
  trailing?: ReactNode;
  t: TFunction;
}

const CONTROL =
  "h-12 rounded-xl border border-line/40 bg-bg-main/50 px-3 text-xs font-bold text-content outline-none transition-colors focus-visible:border-accent/40 focus-visible:ring-4 focus-visible:ring-accent/5";

export function ApprovalsToolbar({
  query,
  onQueryChange,
  staleOnly,
  onStaleOnlyChange,
  sort,
  onSortChange,
  shown,
  total,
  lastUpdatedLabel,
  searchRef,
  trailing,
  t,
}: ApprovalsToolbarProps) {
  return (
    <div className="flex flex-col gap-2 py-3 lg:flex-row lg:items-center lg:justify-between">
      <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative min-w-0 flex-1 sm:max-w-sm">
          <Search
            size={15}
            aria-hidden="true"
            className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-content-tertiary"
          />
          <Input
            ref={searchRef}
            type="search"
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder={t("approvals.searchPlaceholder")}
            aria-label={t("approvals.searchAria")}
            className="ps-9 pe-10"
          />
          <kbd
            aria-hidden="true"
            className="pointer-events-none absolute end-2.5 top-1/2 -translate-y-1/2 rounded-md border border-line bg-sunken px-1.5 py-0.5 font-mono text-[10px] font-bold text-content-tertiary"
          >
            /
          </kbd>
        </div>

        <button
          type="button"
          aria-pressed={staleOnly}
          onClick={() => onStaleOnlyChange(!staleOnly)}
          className={cn(
            "inline-flex h-12 items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30",
            staleOnly
              ? "border-warning-line bg-warning-bg text-warning-content"
              : "border-line bg-raised text-content-secondary hover:border-line-strong hover:text-content",
          )}
        >
          <Clock size={14} aria-hidden="true" />
          {t("approvals.filterStale")}
        </button>

        <label className="sr-only" htmlFor="approvals-sort">
          {t("approvals.sortLabel")}
        </label>
        <select
          id="approvals-sort"
          value={sort}
          onChange={(event) => onSortChange(event.target.value as QueueSort)}
          title={t("approvals.sortScopeHint")}
          className={cn(CONTROL, "cursor-pointer")}
        >
          <option value="oldest">{t("approvals.sortOldest")}</option>
          <option value="newest">{t("approvals.sortNewest")}</option>
          <option value="amount">{t("approvals.sortAmount")}</option>
        </select>

        {trailing}
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-bold text-content-tertiary">
        <span className="tabular-nums">{t("approvals.shownOfTotal", { shown, total })}</span>
        {lastUpdatedLabel && (
          <span className="inline-flex items-center gap-1 tabular-nums">
            <Clock size={11} aria-hidden="true" />
            {lastUpdatedLabel}
          </span>
        )}
      </div>
    </div>
  );
}
