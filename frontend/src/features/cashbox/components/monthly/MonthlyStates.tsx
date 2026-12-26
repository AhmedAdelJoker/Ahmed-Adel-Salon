import { CalendarDays } from "lucide-react";

import type { Translator } from "./types";

export function EmptyInline({ t }: { t: Translator }) {
  return (
    <div className="flex min-h-[7rem] flex-col items-center justify-center gap-1.5 text-center">
      <CalendarDays size={20} aria-hidden className="text-content-tertiary" />
      <p className="text-body-sm font-black text-content">{t("cashbox.monthlyEmpty")}</p>
      <p className="text-body-xs font-bold text-content-secondary">{t("cashbox.monthlyEmptyHint")}</p>
    </div>
  );
}

export function MonthlySkeleton() {
  return (
    <div className="space-y-4 p-4 sm:p-5" role="status" aria-busy="true">
      <div className="h-28 animate-pulse rounded-xl border border-line bg-sunken" />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="h-52 animate-pulse rounded-xl border border-line bg-sunken" />
        <div className="h-52 animate-pulse rounded-xl border border-line bg-sunken" />
      </div>
      <div className="h-36 animate-pulse rounded-xl border border-line bg-sunken" />
    </div>
  );
}
