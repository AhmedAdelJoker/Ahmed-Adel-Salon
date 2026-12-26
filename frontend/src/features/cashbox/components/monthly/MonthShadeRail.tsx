import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/core/utils";
import { formatMonthLabel, monthKey } from "@/features/cashbox/utils/cashboxHelpers";
import type { CashboxMonthSummary } from "@/types/cashbox";

import type { SelectedMonth, Translator } from "./types";

/**
 * The month shade rail: a year switcher over every month that has data (or is
 * selected), each shaded by activity and badged when approved.
 *
 * The active year and the scroll-into-view ref are local UI state - they live
 * here because nothing outside the rail reads them. Selecting a month is the
 * only thing this rail reports upward.
 */
export function MonthShadeRail({
  months,
  selected,
  selectedKey,
  onSelectMonth,
  language,
  t,
}: {
  months: CashboxMonthSummary[];
  selected: SelectedMonth;
  selectedKey: string;
  onSelectMonth: (month: SelectedMonth) => void;
  language: string;
  t: Translator;
}) {
  const monthOptions = useMemo(() => {
    const unique = new Map<string, SelectedMonth>();
    months.forEach((row) => unique.set(monthKey(row.year, row.month), { year: row.year, month: row.month }));
    unique.set(selectedKey, selected);
    return [...unique.values()].sort((a, b) => b.year - a.year || b.month - a.month);
  }, [months, selected, selectedKey]);
  const railYears = useMemo(() => {
    const years = new Set(months.map((row) => row.year));
    years.add(selected.year);
    return [...years].sort((a, b) => b - a);
  }, [months, selected.year]);
  const [railYear, setRailYear] = useState(selected.year);
  useEffect(() => {
    setRailYear(selected.year);
  }, [selected.year]);
  // Keep the selected month visible in the shade rail (`nearest` is a no-op
  // when it already is) - arrow navigation can move it off-screen.
  const activeMonthRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    activeMonthRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [selectedKey]);
  const railMonths = useMemo(
    () => monthOptions.filter((option) => option.year === railYear),
    [monthOptions, railYear],
  );

  return (
    <aside className="border-t border-line p-4 xl:border-s xl:border-t-0 sm:p-5" aria-label={t("cashbox.monthShadeRail")}>
      <p className="mb-3 text-[11px] font-black uppercase tracking-[0.18em] text-content-tertiary">{t("cashbox.monthShadeRail")}</p>
      <div className="mb-2 flex flex-wrap gap-1" role="group" aria-label={t("cashbox.monthShadeRail")}>
        {railYears.map((year) => (
          <button
            key={year}
            type="button"
            aria-pressed={railYear === year}
            onClick={() => setRailYear(year)}
            className={cn(
              "h-8 rounded-lg border px-2.5 text-[11px] font-black tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500/50",
              railYear === year
                ? "border-accent-500/40 bg-accent-subtle text-content-accent"
                : "border-line bg-raised text-content-secondary hover:text-content",
            )}
          >
            {year}
          </button>
        ))}
      </div>
      <div
        className="cb-shade-rail max-h-[28rem] overflow-auto pe-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500/50"
        tabIndex={0}
        role="region"
        aria-label={t("cashbox.monthShadeRailRegion")}
      >
        {railMonths.map((option) => {
          const key = monthKey(option.year, option.month);
          const row = months.find((m) => monthKey(m.year, m.month) === key);
          const active = key === selectedKey;
          return (
            <button
              key={key}
              ref={active ? activeMonthRef : undefined}
              type="button"
              className="cb-shade-step rounded-lg"
              aria-pressed={active}
              data-approved={row?.approved ? "true" : "false"}
              onClick={() => onSelectMonth(option)}
            >
              <span className="min-w-0 truncate">{formatMonthLabel(option.year, option.month, language)}</span>
              <span className="cb-shade-dot" aria-hidden />
            </button>
          );
        })}
      </div>
    </aside>
  );
}
