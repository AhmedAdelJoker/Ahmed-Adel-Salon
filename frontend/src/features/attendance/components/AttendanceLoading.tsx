/** Full-page skeleton (kept for any external consumers). The page itself
 *  now renders the shell immediately and swaps only the active view for
 *  `AttendanceViewSkeleton` while data loads. */
export default function AttendanceLoading() {
  return (
    <div className="space-y-4">
      <div className="h-24 animate-pulse rounded-2xl border border-line bg-raised" />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="h-28 animate-pulse rounded-2xl border border-line bg-raised" />
        ))}
      </div>
      <div className="h-14 animate-pulse rounded-2xl border border-line bg-raised" />
      <div className="h-80 animate-pulse rounded-2xl border border-line bg-raised" />
    </div>
  );
}

export type AttendanceSkeletonVariant = "rows" | "table" | "calendar" | "forms";

function Bar({ className }: { className: string }) {
  return <div className={`animate-pulse rounded-lg bg-sunken ${className}`} />;
}

/** Per-surface skeleton that mirrors the real layout (list rows, table,
 *  month grid, forms) so the page never flashes a wrong empty state. */
export function AttendanceViewSkeleton({
  variant,
  label,
}: {
  variant: AttendanceSkeletonVariant;
  label?: string;
}) {
  return (
    <div role="status" aria-label={label} aria-busy="true" className="space-y-4">
      {variant === "rows" && (
        <div className="overflow-hidden rounded-2xl border border-line bg-raised">
          <div className="border-b border-line px-4 py-3 sm:px-5">
            <Bar className="h-4 w-36" />
          </div>
          <div className="divide-y divide-border">
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="flex items-center gap-3 px-4 py-3 sm:px-5">
                <div className="h-10 w-10 shrink-0 animate-pulse rounded-full bg-sunken" />
                <div className="min-w-0 flex-1 space-y-2">
                  <Bar className="h-3.5 w-40" />
                  <Bar className="h-3 w-24" />
                </div>
                <Bar className="h-8 w-20" />
              </div>
            ))}
          </div>
        </div>
      )}

      {variant === "table" && (
        <div className="overflow-hidden rounded-2xl border border-line bg-raised p-4 sm:p-5">
          <div className="mb-4 flex items-center justify-between">
            <Bar className="h-4 w-44" />
            <Bar className="h-5 w-10 rounded-full" />
          </div>
          <Bar className="mb-2 h-3.5 w-full" />
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <Bar key={i} className="mb-2 h-10 w-full" />
          ))}
        </div>
      )}

      {variant === "calendar" && (
        <div className="overflow-hidden rounded-2xl border border-line bg-raised p-3 sm:p-4">
          <div className="grid grid-cols-7 gap-1.5">
            {Array.from({ length: 35 }, (_, i) => (
              <div
                key={i}
                className="min-h-[92px] animate-pulse rounded-xl border border-line/70 bg-sunken/60"
              />
            ))}
          </div>
        </div>
      )}

      {variant === "forms" && (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {[1, 2].map((card) => (
            <div
              key={card}
              className="space-y-3 rounded-2xl border border-line bg-raised p-4 shadow-sm sm:p-5"
            >
              <div className="flex items-center gap-3">
                <div className="h-11 w-11 animate-pulse rounded-2xl bg-sunken" />
                <Bar className="h-4 w-32" />
              </div>
              <Bar className="h-11 w-full" />
              <div className="grid grid-cols-2 gap-3">
                <Bar className="h-11 w-full" />
                <Bar className="h-11 w-full" />
              </div>
              <Bar className="h-11 w-full" />
              <Bar className="h-11 w-full" />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
