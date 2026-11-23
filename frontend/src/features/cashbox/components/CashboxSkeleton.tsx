import { useTranslation } from "react-i18next";

/**
 * Loading placeholder that mirrors the redesigned cashbox layout: title band,
 * context rail, filter toolbar, vault console, connected KPI strip, reading
 * row, and the ledger. The page never shifts when real data arrives.
 */
export function CashboxSkeleton() {
  const { t } = useTranslation("owner");
  const block = "animate-pulse rounded-xl border border-line-subtle bg-sunken";

  return (
    <div role="status" aria-busy="true" aria-label={t("inventory.loading")} className="flex flex-col gap-5 sm:gap-6">
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="space-y-3">
          <div className={`${block} h-9 w-9 rounded-xl`} />
          <div className={`${block} h-8 w-56`} />
          <div className={`${block} h-4 w-80 max-w-full`} />
        </div>
        <div className={`${block} h-10 w-full sm:w-[360px]`} />
      </div>

      <div className={`${block} h-8 w-full`} />
      <div className={`${block} h-12 w-full`} />
      <div className="h-64 animate-pulse rounded-3xl border border-line-subtle bg-sunken" />

      <div className="grid grid-cols-2 overflow-hidden rounded-2xl border border-line-subtle bg-raised sm:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className={`${block} m-3 h-24 border-0`} />
        ))}
      </div>

      <div className="h-72 animate-pulse rounded-3xl border border-line-subtle bg-sunken" />

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-5">
        <div className={`${block} h-72 xl:col-span-3`} />
        <div className={`${block} h-72 xl:col-span-2`} />
      </div>

      <div className="space-y-2">
        <div className={`${block} h-10 w-full rounded-xl`} />
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className={`${block} h-16 w-full`} />
        ))}
      </div>
    </div>
  );
}

export default CashboxSkeleton;
