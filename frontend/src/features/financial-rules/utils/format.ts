import { formatCurrency as formatCurrencyShared } from "@/lib/core/utils";
import { salonDayKey } from "@/lib/format/salonTime";

export function formatCurrency(value: number): string {
  return formatCurrencyShared(value);
}

export function formatDate(
  value: string | null | undefined,
  locale = "ar",
): string {
  if (!value) return "---";
  try {
    return new Date(value).toLocaleString(locale, {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return String(value);
  }
}

/** The salon day, not the UTC day (see salonDayKey notes). */
export function todayKey(): string {
  return salonDayKey(new Date());
}
