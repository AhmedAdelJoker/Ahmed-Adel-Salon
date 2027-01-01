/**
 * Pure date-window helpers for the financial reports page.
 * Extracted from the monolithic hook so range maths is testable in isolation.
 */
import type { PresetId } from "@/features/financial-reports/constants";
import { buildPresetRange, rangeBuilders } from "@/lib/reporting/presets";

export function toISODate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

// The window maths are shared through @/lib/reporting; this table keeps the
// financial vocabulary. "today" stays the BROWSER's day here (unchanged
// behaviour) - moving it to the salon calendar is a separate, tested stage.
const FIN_RANGES = {
  today: rangeBuilders.todayDay,
  week: rangeBuilders.lastDays(7),
  month: rangeBuilders.monthToDate,
  lastMonth: rangeBuilders.lastMonth,
  ytd: rangeBuilders.yearToDate,
  quarter: rangeBuilders.lastDays(90),
} as const;

export function presetRange(id: PresetId): { from: string; to: string } {
  return buildPresetRange(id, FIN_RANGES, toISODate(new Date()), rangeBuilders.monthToDate);
}

/** Month label for the forecast buckets: localized long month + year. */
export function monthLabelOf(key: string, locale: string): string {
  try {
    const d = new Date(`${key}-01`);
    if (!Number.isNaN(d.getTime())) {
      const label = d.toLocaleDateString(locale, { month: "long", year: "numeric" });
      return label === "Invalid Date" ? key : label;
    }
  } catch {
    /* keep the raw key */
  }
  return key;
}

export function monthKeyOfDate(iso: string): string {
  return iso.slice(0, 7);
}

export type DrillSpec =
  | { kind: "day"; date: string; rangeEnd?: string }
  | { kind: "payment"; method: string }
  | { kind: "category"; rawName: string };

/** Parse ?drill=day:2026-12-07[_2026-12-13] | pay:cash | cat:<rawName>. */
export function parseDrillSpec(raw: string | null): DrillSpec | null {
  if (!raw) return null;
  const sep = raw.indexOf(":");
  if (sep < 1) return null;
  const kind = raw.slice(0, sep);
  const rest = raw.slice(sep + 1);
  if (kind === "day") {
    if (/^\d{4}-\d{2}-\d{2}$/.test(rest)) return { kind: "day", date: rest };
    const [d0, d1] = rest.split("_");
    if (/^\d{4}-\d{2}-\d{2}$/.test(d0 ?? "") && /^\d{4}-\d{2}-\d{2}$/.test(d1 ?? "")) {
      return { kind: "day", date: d0, rangeEnd: d1 };
    }
    return null;
  }
  if (kind === "pay" && rest) return { kind: "payment", method: rest };
  if (kind === "cat" && rest) return { kind: "category", rawName: rest };
  return null;
}
