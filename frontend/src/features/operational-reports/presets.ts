import type { OpPresetId, OpRange } from "@/features/operational-reports/types";
import { dayKeys, salonDayKey, shiftDayKey } from "@/features/operational-reports/utils";

/**
 * Range presets for the reports hub, kept free of React and of the data hook.
 *
 * Both the hook (initial state) and the URL state module (reading
 * `?preset=`) need these, so they live in their own module instead of one
 * importing the other.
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

/**
 * Presets follow the salon calendar, not the browser's.
 *
 * The old code called `toDayKey(new Date())`, so an owner travelling outside
 * Africa/Cairo got a "Today" that disagreed with every figure on the page.
 */
export function presetRange(id: OpPresetId): OpRange {
  const to = salonDayKey(new Date()) || toFallback();
  if (id === "today") return { from: to, to };
  if (id === "week") return { from: shiftDayKey(to, -6), to };
  if (id === "quarter") return { from: shiftDayKey(to, -89), to };
  return { from: `${to.slice(0, 7)}-01`, to };
}

/**
 * The window immediately before the current one, of the same length.
 */
export function previousRangeOf(range: OpRange): OpRange {
  const length = dayKeys(range.from, range.to).length;
  if (!length) return { from: range.from, to: range.to };
  const prevEnd = shiftDayKey(range.from, -1);
  return { from: shiftDayKey(prevEnd, -(length - 1)), to: prevEnd };
}
