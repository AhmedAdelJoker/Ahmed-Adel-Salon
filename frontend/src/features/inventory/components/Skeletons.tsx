import { cn } from "@/lib/core/utils";

/**
 * Skeleton matching the InventoryCard used by the current shelf view —
 * header row (checkbox + thumb + name + status pill), stock gauge line,
 * 3-cell vitals strip and the action row.
 */
export function InventoryCardSkeleton({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        "flex flex-col rounded-2xl border border-line bg-raised p-4 shadow-elev1",
        "animate-pulse motion-reduce:animate-none",
        className,
      )}
      aria-hidden
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2.5">
          <div className="h-6 w-6 shrink-0 rounded-md bg-inset" />
          <div className="h-11 w-11 shrink-0 rounded-xl bg-inset" />
          <div className="space-y-1.5">
            <div className="h-4 w-28 rounded bg-inset sm:w-36" />
            <div className="h-2.5 w-20 rounded bg-inset" />
          </div>
        </div>
        <div className="h-5 w-14 shrink-0 rounded-pill bg-inset" />
      </div>
      <div className="mt-3 h-2 w-full rounded-full bg-inset" />
      <div className="mt-4 grid grid-cols-3 gap-3 rounded-xl border border-line bg-inset p-3">
        {[1, 2, 3].map((i) => (
          <div key={i} className="space-y-1.5">
            <div className="h-2 w-8 rounded bg-line" />
            <div className="h-4 w-12 rounded bg-line" />
          </div>
        ))}
      </div>
      <div className="mt-3 flex items-center gap-1.5 border-t border-line pt-3">
        <div className="h-9 w-9 rounded-lg bg-inset" />
        <div className="h-9 w-20 rounded-lg bg-inset" />
        <div className="h-9 w-16 rounded-lg bg-inset" />
      </div>
    </div>
  );
}

/**
 * Skeleton matching the InventoryTable: header row with sortable columns and
 * dense body rows. Rendered in place of the <table> while the first page loads.
 */
export function InventoryTableSkeleton({
  rows = 8,
  className,
}: {
  rows?: number;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "overflow-hidden rounded-2xl border border-line bg-raised shadow-elev1",
        className,
      )}
      aria-hidden
    >
      <div className="flex items-center gap-3 border-b border-line bg-inset/60 px-3 py-3">
        <div className="h-6 w-6 rounded-md bg-inset" />
        {[28, 18, 16, 10, 14, 16].map((w, i) => (
          <div key={i} className="h-3 rounded bg-inset" style={{ width: `${w * 4}px` }} />
        ))}
      </div>
      {Array.from({ length: rows }, (_, i) => (
        <div
          key={i}
          className="flex animate-pulse items-center gap-3 border-b border-line px-3 py-2.5 last:border-0 motion-reduce:animate-none"
          style={{ animationDelay: `${i * 60}ms` }}
        >
          <div className="h-6 w-6 shrink-0 rounded-md bg-inset" />
          <div className="h-9 w-9 shrink-0 rounded-lg bg-inset" />
          <div className="h-3 flex-1 rounded bg-inset" />
          <div className="h-3 w-16 rounded bg-inset" />
          <div className="h-4 w-24 rounded bg-inset" />
          <div className="hidden h-4 w-12 rounded bg-inset md:block" />
          <div className="hidden h-4 w-16 rounded bg-inset sm:block" />
        </div>
      ))}
    </div>
  );
}
