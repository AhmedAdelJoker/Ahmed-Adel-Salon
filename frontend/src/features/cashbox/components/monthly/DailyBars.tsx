import { cn, formatMoneyExact } from "@/lib/core/utils";
import { weekdayLabel } from "@/features/cashbox/utils/cashboxHelpers";
import type { CashboxMonthDay } from "@/types/cashbox";

import type { Translator } from "./types";

export function DailyBars({ days, language, t }: { days: CashboxMonthDay[]; language: string; t: Translator }) {
  const peak = Math.max(1, ...days.map((d) => Math.max(d.in, d.out)));
  return (
    <div>
      <div
        className="custom-scrollbar overflow-x-auto pb-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500/50"
        tabIndex={0}
        role="region"
        aria-label={t("cashbox.dailySwatchRegion")}
      >
        <div role="img" aria-label={t("cashbox.monthlyDailyFlowHint")} className="flex min-w-[34rem] gap-[3px]">
          {days.map((day) => {
            const inH = day.in > 0 ? Math.max(2, (day.in / peak) * 100) : 0;
            const outH = day.out > 0 ? Math.max(2, (day.out / peak) * 100) : 0;
            return (
              <div key={day.date} className="flex h-[7rem] flex-1 flex-col justify-center gap-[2px]" title={`${day.day} ${weekdayLabel(day.date, language)} · ${t("cashbox.tabIn")}: ${formatMoneyExact(day.in)} · ${t("cashbox.tabOut")}: ${formatMoneyExact(day.out)}`}>
                <div className="flex h-12 items-end"><span aria-hidden className="w-full max-w-[10px] rounded-t-[2px] cb-swatch-in" style={{ height: `${inH}%` }} /></div>
                <div className="h-px bg-line" />
                <div className="flex h-12 items-start"><span aria-hidden className="w-full max-w-[10px] rounded-b-[2px] cb-swatch-out" style={{ height: `${outH}%` }} /></div>
              </div>
            );
          })}
        </div>
      </div>
      <div className="mt-2 flex items-center justify-between border-t border-line pt-2 text-[11px] font-bold tabular-nums text-content-tertiary">
        <span>{days[0]?.day ?? 1}</span>
        <span>{t("cashbox.monthlyNetShort")}: <b className={cn("cb-money font-mono text-content", days.reduce((s, d) => s + d.net, 0) < 0 && "text-danger-content")} dir="ltr">{formatMoneyExact(days.reduce((s, d) => s + d.net, 0))}</b></span>
        <span>{days[days.length - 1]?.day ?? 31}</span>
      </div>
      <details className="group mt-3 rounded-lg border border-line bg-sunken/30">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-body-xs font-black text-content-secondary outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-500/50">
          {t("cashbox.dailyValues")}
          <span aria-hidden className="text-content-tertiary transition-transform group-open:rotate-180">⌄</span>
        </summary>
        <div className="custom-scrollbar overflow-x-auto border-t border-line">
          <table className="w-full min-w-[30rem] text-start text-[11px] tabular-nums">
            <thead className="text-content-tertiary">
              <tr>
                <th scope="col" className="px-3 py-2 text-start font-black">{t("cashbox.date")}</th>
                <th scope="col" className="px-3 py-2 text-start font-black">{t("cashbox.tabIn")}</th>
                <th scope="col" className="px-3 py-2 text-start font-black">{t("cashbox.tabOut")}</th>
                <th scope="col" className="px-3 py-2 text-start font-black">{t("cashbox.monthlyNetShort")}</th>
              </tr>
            </thead>
            <tbody>
              {days.map((day) => (
                <tr key={day.date} className="border-t border-line/70">
                  <th scope="row" className="whitespace-nowrap px-3 py-2 text-start font-bold text-content-secondary">{day.date}</th>
                  <td className="cb-money px-3 py-2 text-success-content" dir="ltr">{formatMoneyExact(day.in)}</td>
                  <td className="cb-money px-3 py-2 text-danger-content" dir="ltr">{formatMoneyExact(day.out)}</td>
                  <td className={cn("cb-money px-3 py-2 font-bold", day.net < 0 ? "text-danger-content" : "text-content")} dir="ltr">{formatMoneyExact(day.net)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
