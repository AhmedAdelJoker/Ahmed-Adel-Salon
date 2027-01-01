/**
 * Range builders shared by every report surface's preset table.
 *
 * "Today" is a parameter, never read from a clock here: the operational and
 * daily surfaces feed it the salon calendar (Africa/Cairo), the financial
 * surface its own day - each feature keeps its vocabulary and its clock.
 */
import type { ReportRange } from "./range";
import { shiftDayKey } from "./range";

export type RangeBuilder = (today: string) => ReportRange;

export const rangeBuilders: {
  todayDay: RangeBuilder;
  lastDays: (n: number) => RangeBuilder;
  monthToDate: RangeBuilder;
  lastMonth: RangeBuilder;
  yearToDate: RangeBuilder;
} = {
  todayDay: (today) => ({ from: today, to: today }),
  lastDays: (n) => (today) => ({ from: shiftDayKey(today, -(n - 1)), to: today }),
  monthToDate: (today) => ({ from: `${today.slice(0, 7)}-01`, to: today }),
  lastMonth: (today) => {
    const lastOfPrevious = shiftDayKey(`${today.slice(0, 7)}-01`, -1);
    return { from: `${lastOfPrevious.slice(0, 7)}-01`, to: lastOfPrevious };
  },
  yearToDate: (today) => ({ from: `${today.slice(0, 4)}-01-01`, to: today }),
};

/**
 * Resolve one preset id through a feature's own table.
 *
 * Unknown ids fall back exactly like the old hand-written functions did
 * (month-to-date), so a stale stored preset can never blank a report.
 */
export function buildPresetRange<Id extends string>(
  id: Id,
  table: Partial<Record<Id, RangeBuilder>>,
  today: string,
  fallback: RangeBuilder = rangeBuilders.monthToDate,
): ReportRange {
  const builder = table[id] ?? fallback;
  return builder(today);
}
