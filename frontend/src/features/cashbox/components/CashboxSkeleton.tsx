import { useTranslation } from "react-i18next";

export function CashboxSkeleton() {
  const { t } = useTranslation("owner");
  const block = "animate-pulse rounded-xl border border-line bg-sunken";

  return (
    <div role="status" aria-busy="true" aria-label={t("inventory.loading")} className="flex flex-col gap-4 sm:gap-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-2">
          <div className={`${block} h-3 w-28`} />
          <div className={`${block} h-8 w-52`} />
          <div className={`${block} h-3 w-72 max-w-full`} />
        </div>
        <div className={`${block} h-10 w-full sm:w-80`} />
      </div>
      <div className={`${block} h-16 w-full rounded-2xl`} />
      <div className={`${block} h-12 w-full rounded-2xl`} />
      <div className={`${block} h-72 w-full rounded-[1.5rem]`} />
      <div className="grid gap-4 xl:grid-cols-5">
        <div className={`${block} h-96 w-full rounded-2xl xl:col-span-3`} />
        <div className={`${block} h-96 w-full rounded-2xl xl:col-span-2`} />
      </div>
      <div className="space-y-3">
        <div className={`${block} h-6 w-40`} />
        {[0, 1, 2].map((row) => <div key={row} className={`${block} h-24 w-full rounded-2xl`} />)}
      </div>
    </div>
  );
}

export default CashboxSkeleton;
