import { useTranslation } from "react-i18next";
import { cn } from "@/lib/core/utils";

const block =
  "animate-pulse motion-reduce:animate-none rounded-xl bg-inset";

/**
 * Loading skeleton that mirrors the final close-report layout:
 * header → date bar → verdict band → KPI tiles → two panels.
 */
export function SummarySkeleton() {
  const { t } = useTranslation("owner");

  return (
    <div
      className="erp-page space-y-5 pb-10 lg:space-y-6"
      role="status"
      aria-busy="true"
      aria-live="polite"
      aria-label={t("daily.loading")}
    >
      {/* Header */}
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div className="space-y-2">
          <div className={cn(block, "h-5 w-28")} />
          <div className={cn(block, "h-7 w-56 sm:w-72")} />
          <div className={cn(block, "h-4 w-40")} />
        </div>
        <div className="flex items-center gap-2">
          <div className={cn(block, "h-11 w-28")} />
          <div className={cn(block, "h-11 w-24")} />
          <div className={cn(block, "h-11 w-11")} />
        </div>
      </div>

      {/* Date command bar */}
      <div className="flex flex-col gap-4 rounded-2xl border border-line bg-raised p-4 shadow-soft lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-4">
          <div className={cn(block, "h-16 w-16 rounded-2xl")} />
          <div className="space-y-2">
            <div className={cn(block, "h-3 w-24")} />
            <div className={cn(block, "h-6 w-48 sm:w-64")} />
            <div className={cn(block, "h-3 w-20")} />
          </div>
        </div>
        <div className={cn(block, "h-12 w-52")} />
      </div>

      {/* Verdict band */}
      <div className="grid overflow-hidden rounded-3xl border border-line bg-raised shadow-soft lg:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div
            key={i}
            className={cn(
              "space-y-3 p-6",
              i > 0 && "border-t border-line-subtle lg:border-s lg:border-t-0",
            )}
          >
            <div className={cn(block, "h-3 w-20")} />
            <div className={cn(block, "h-8 w-36")} />
            <div className={cn(block, "h-4 w-28")} />
          </div>
        ))}
      </div>

      {/* KPI tiles — mirrors the premium grid (one column on a phone) */}
      <div className="grid grid-cols-1 gap-3 xs:grid-cols-2 sm:grid-cols-3 xl:grid-cols-6">
        {Array.from({ length: 6 }).map((_, i) => (
          <div
            key={i}
            className="flex min-h-[7.25rem] flex-col justify-between gap-3 overflow-hidden rounded-2xl border border-line bg-raised p-4 shadow-soft"
          >
            <div className="flex items-center gap-2">
              <div className={cn(block, "h-10 w-10 rounded-xl")} />
              <div className={cn(block, "h-3 w-16")} />
            </div>
            <div className="space-y-2">
              <div className={cn(block, "h-6 w-24")} />
              <div className={cn(block, "h-3 w-20")} />
            </div>
          </div>
        ))}
      </div>

      {/* Two panels */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <div className="space-y-4 rounded-2xl border border-line bg-raised p-5 shadow-soft xl:col-span-2">
          <div className={cn(block, "h-5 w-40")} />
          {[0, 1, 2].map((i) => (
            <div key={i} className={cn(block, "h-20 w-full rounded-2xl")} />
          ))}
          <div className="mt-4 h-4 w-32" />
        </div>
        <div className="space-y-4 rounded-2xl border border-line bg-raised p-5 shadow-soft">
          <div className={cn(block, "h-5 w-36")} />
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className={cn(block, "h-16 w-full rounded-2xl")} />
          ))}
          <div className="mt-4 grid grid-cols-2 gap-3">
            <div className={cn(block, "h-12 w-full rounded-2xl")} />
            <div className={cn(block, "h-12 w-full rounded-2xl")} />
          </div>
        </div>
      </div>
    </div>
  );
}

export default SummarySkeleton;
