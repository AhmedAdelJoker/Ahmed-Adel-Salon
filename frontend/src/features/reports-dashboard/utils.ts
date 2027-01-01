import { formatCurrency, formatNumber } from "@/lib/core/utils";

export type TrendVariant = "positive" | "negative" | "neutral";

export function formatStatValue(key: string, value: unknown): string {
  // `null` means the server could not compute the figure. Coercing it to 0
  // would report an empty day, and `${null}%` renders the literal string
  // "null%". Same reasoning as getTrendVariant below: absence of data is a
  // state, not a value.
  if (value === null || value === undefined) return "—";

  const isMoney = ["todayRevenue", "todayExpenses", "netProfit", "avgInvoice"].includes(key);
  const isPercent = key === "occupancy";
  if (isPercent) return `${value}%`;
  if (isMoney) {
    // The app's one money formatter: it follows the active language's currency
    // and digit conventions instead of a hardcoded EGP Intl format.
    return formatCurrency(Number(value));
  }
  return formatNumber(value);
}

export function getTrendVariant(trendValue: number | null | undefined): TrendVariant {
  if (trendValue === undefined || trendValue === null) return "neutral";
  return trendValue >= 0 ? "positive" : "negative";
}

/**
 * Localized weekday label for one row of the weekly series.
 *
 * The backend used to be the only place naming the days (Arabic), so an
 * English UI showed Arabic ticks and a mixed CSV. It now sends the ISO `date`
 * beside the legacy `name`: format the date in the active locale and keep
 * `name` only as a fallback for older payloads.
 */
export function weeklyDayLabel(
  row: { date?: string | null; name?: string | null },
  locale: string,
): string {
  const iso = row.date;
  if (iso) {
    const [year, month, day] = iso.split("-").map(Number);
    if (year && month && day) {
      return new Intl.DateTimeFormat(locale, {
        weekday: "short",
        timeZone: "UTC",
      }).format(new Date(Date.UTC(year, month - 1, day)));
    }
  }
  return row.name ?? "";
}

export interface DashboardActivityInput {
  weeklyData?: { revenue: number; appointments: number }[] | null;
  serviceDistribution?: unknown[] | null;
  todayRevenue?: number | null;
  todayAppointments?: number | null;
  daily?: { revenue: number; appointments: number }[] | null;
}

/**
 * Whether the salon has recorded *any* activity the dashboard can show.
 *
 * This used to key off `weeklyData` alone, which is only the last 7 days
 * and is emptied by the hook when that week has no revenue. A salon whose
 * last sale was 10 days ago therefore got the "ready to get started"
 * empty-home card next to a 14-day sparkline full of sales. Activity is
 * now checked across every source the page already has: the 14-day
 * operating series, the period-scoped stats, and the period-scoped
 * service distribution.
 */
export function hasDashboardActivity(input: DashboardActivityInput): boolean {
  if (input.daily?.some((d) => d.revenue > 0 || d.appointments > 0)) return true;
  if (input.weeklyData?.some((d) => d.revenue > 0 || d.appointments > 0)) return true;
  if ((input.serviceDistribution?.length ?? 0) > 0) return true;
  return Number(input.todayRevenue ?? 0) > 0 || Number(input.todayAppointments ?? 0) > 0;
}
