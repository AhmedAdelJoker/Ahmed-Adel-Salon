import type { ArchivePreset } from "./components/ArchiveFilters";

/**
 * The local calendar day of a Date as YYYY-MM-DD.
 *
 * `toISOString().slice(0, 10)` is the UTC day, not the shop's day: in Cairo
 * (UTC+2) the first two hours of every day produced yesterday's date, so the
 * "Today" preset opened yesterday's window and "This month" started a day
 * early.
 */
export function localDayKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** Inclusive from/to window for one of the archive's date presets. */
export function presetRange(
  preset: Exclude<ArchivePreset, null>,
  today: Date = new Date(),
): { from: string; to: string } {
  if (preset === "today") {
    const key = localDayKey(today);
    return { from: key, to: key };
  }
  if (preset === "week") {
    const start = new Date(today);
    start.setDate(start.getDate() - 6);
    return { from: localDayKey(start), to: localDayKey(today) };
  }
  if (preset === "month") {
    const start = new Date(today.getFullYear(), today.getMonth(), 1);
    return { from: localDayKey(start), to: localDayKey(today) };
  }
  // "lastMonth" — a full previous month, day 1 through its last day.
  const start = new Date(today.getFullYear(), today.getMonth() - 1, 1);
  const end = new Date(today.getFullYear(), today.getMonth(), 0);
  return { from: localDayKey(start), to: localDayKey(end) };
}
