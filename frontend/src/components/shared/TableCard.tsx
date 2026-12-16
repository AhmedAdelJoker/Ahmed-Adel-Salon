/**
 * TableCard — unified, professional table shell.
 *
 * One card for every table in the product. Composes the shared `Table`,
 * `Pagination`, `EmptyState` and `Skeleton`; adds a title, a short
 * description, a record-count badge and a tools slot (search / filter /
 * export). Styling uses semantic tokens only (`bg-raised`, `text-content`,
 * `text-content-tertiary`, `border-line`, `bg-accent/5`) and RTL-safe
 * logical spacing (`ms/me`, `ps/pe`, `border-s/e`).
 *
 * The table itself keeps its own logic; this component only frames it.
 * Screen tables obey the shared 30-row cap (`TABLE_MAX_ROWS`); print/PDF
 * and export are never truncated.
 */
import type { ReactNode } from "react";
import { Inbox } from "lucide-react";

import { cn } from "@/lib/core/utils";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { TABLE_PAGE_SIZE } from "@/lib/ui/tablePagination";

export interface TableCardProps {
  /** Short title shown at the start of the header. */
  title: ReactNode;
  /** One-line description under the title. */
  description?: ReactNode;
  /** Number of records in the (filtered) set — rendered as a badge. */
  count?: number;
  /** Label for the count badge. Defaults to no extra word. */
  countLabel?: ReactNode;
  /** Tools area at the end of the header: search, filter, export… */
  tools?: ReactNode;
  /** Table content (usually `<Table>…</Table>`). */
  children: ReactNode;
  /** Footer slot — typically `<Pagination …/>`. */
  footer?: ReactNode;
  /** Show a skeleton matching the table shape instead of `children`. */
  loading?: boolean;
  /** Render the empty state instead of `children`. */
  empty?: boolean;
  /** Empty-state message. */
  emptyTitle?: ReactNode;
  emptyDescription?: ReactNode;
  /** Optional action shown in the empty state (e.g. clear filters). */
  emptyAction?: ReactNode;
  /** Optional className for the outer card. */
  className?: string;
  /** Optional className for the inner scroll region. */
  bodyClassName?: string;
}

export function TableCard({
  title,
  description,
  count,
  countLabel,
  tools,
  children,
  footer,
  loading = false,
  empty = false,
  emptyTitle,
  emptyDescription,
  emptyAction,
  className,
  bodyClassName,
}: TableCardProps) {
  return (
    <section
      className={cn(
        "flex min-w-0 flex-col overflow-hidden rounded-xl border border-line bg-raised",
        className,
      )}
    >
      {/* ── Header: title + description + count badge + tools ── */}
      <header className="flex flex-col gap-3 border-b border-line px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="truncate text-sm font-extrabold text-content sm:text-base">{title}</h2>
            {count != null && (
              <span
                className="inline-flex shrink-0 items-center rounded-full border border-line bg-accent/5 px-2 py-0.5 text-[11px] font-bold tabular-nums text-content-tertiary"
              >
                {count}
                {typeof countLabel === "string" && (
                  <span className="sr-only"> {countLabel}</span>
                )}
              </span>
            )}
          </div>
          {description && (
            <p className="mt-0.5 truncate text-xs text-content-tertiary">{description}</p>
          )}
        </div>

        {tools && (
          <div className="flex flex-wrap items-center gap-2 sm:justify-end [&>*]:min-w-0">
            {tools}
          </div>
        )}
      </header>

      {/* ── Body ── */}
      <div className={cn("min-w-0 flex-1", bodyClassName)}>
        {loading ? (
          <TableCardSkeleton />
        ) : empty ? (
          <TableCardEmpty
            title={emptyTitle}
            description={emptyDescription}
            action={emptyAction}
          />
        ) : (
          /* Mobile: horizontal scroll with min-w; tables already in a grid
             can render cards instead and bypass this scroll region. */
          <div className="overflow-x-auto [-webkit-overflow-scrolling:touch]">
            {children}
          </div>
        )}
      </div>

      {/* ── Footer ── */}
      {footer && !loading && !empty && (
        <footer className="border-t border-line px-2 py-2 sm:px-3">{footer}</footer>
      )}
    </section>
  );
}

/** Skeleton that mirrors the table card shape. */
export function TableCardSkeleton({ rows = TABLE_PAGE_SIZE, cols = 5 }: { rows?: number; cols?: number }) {
  return (
    <div className="w-full" aria-busy="true">
      {/* header bar */}
      <div className="flex items-center gap-4 border-b border-line bg-raised px-4 py-3">
        {Array.from({ length: cols }).map((_, i) => (
          <Skeleton key={i} className="h-3 w-24" />
        ))}
      </div>
      {/* body rows — 44px */}
      {Array.from({ length: rows }).map((_, r) => (
        <div key={r} className="flex items-center gap-4 border-b border-line px-4 py-2 last:border-0" style={{ minHeight: 44 }}>
          {Array.from({ length: cols }).map((_, c) => (
            <Skeleton key={c} className="h-4 flex-1" />
          ))}
        </div>
      ))}
    </div>
  );
}

/** Empty state: icon + message + clear-filters action. */
export function TableCardEmpty({
  title,
  description,
  action,
  onClearFilters,
  clearLabel,
}: {
  title?: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  onClearFilters?: () => void;
  clearLabel?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 px-4 py-12 text-center">
      <span className="flex h-12 w-12 items-center justify-center rounded-xl border border-line bg-sunken text-content-tertiary">
        <Inbox className="h-6 w-6" aria-hidden="true" />
      </span>
      {title && <p className="text-sm font-bold text-content">{title}</p>}
      {description && <p className="max-w-sm text-xs text-content-tertiary">{description}</p>}
      {action ?? (onClearFilters ? (
        <Button variant="outline" size="sm" onClick={onClearFilters} className="gap-1.5">
          {clearLabel ?? "مسح الفلاتر"}
        </Button>
      ) : null)}
    </div>
  );
}

export default TableCard;
