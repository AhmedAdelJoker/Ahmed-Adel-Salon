import type { OpPresetId, OpRange } from "@/features/operational-reports/types";
import { salonDayKey } from "@/features/operational-reports/utils";
import { buildPresetRange, rangeBuilders } from "@/lib/reporting/presets";
import { previousRangeOf as previousRangeOfShared } from "@/lib/reporting/range";

/**
 * Range presets for the reports hub, kept free of React and of the data hook.
 *
 * Both the hook (initial state) and the URL state module (reading
 * `?preset=`) need these, so they live in their own module instead of one
 * importing the other. The window maths are shared with the other report
 * surfaces through `@/lib/reporting`; this module keeps the hub vocabulary.
 */

export const OP_PRESETS: Array<{ id: OpPresetId; label: string }> = [
  { id: "today", label: "opRep.preset.today" },
  { id: "week", label: "opRep.preset.week" },
  { id: "month", label: "opRep.preset.month" },
  { id: "quarter", label: "opRep.preset.quarter" },
];

function toFallback(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(
    now.getDate(),
  ).padStart(2, "0")}`;
}

const OP_RANGES = {
  today: rangeBuilders.todayDay,
  week: rangeBuilders.lastDays(7),
  month: rangeBuilders.monthToDate,
  quarter: rangeBuilders.lastDays(90),
} as const;

/**
 * Presets follow the salon calendar, not the browser's.
 *
 * The old code called `toDayKey(new Date())`, so an owner travelling outside
 * Africa/Cairo got a "Today" that disagreed with every figure on the page.
 */
export function presetRange(id: OpPresetId): OpRange {
  const to = salonDayKey(new Date()) || toFallback();
  return buildPresetRange(id, OP_RANGES, to, rangeBuilders.monthToDate);
}

/**
 * The window immediately before the current one, of the same length.
 */
export function previousRangeOf(range: OpRange): OpRange {
  return previousRangeOfShared(range);
}
