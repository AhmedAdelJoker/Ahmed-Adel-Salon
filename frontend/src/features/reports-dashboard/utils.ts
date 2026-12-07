import i18n from "@/i18n";
import { formatNumber } from "@/lib/core/utils";
import { getIntlLocale } from "@/lib/format/locale";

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
    return new Intl.NumberFormat(getIntlLocale(i18n.language), { style: "currency", currency: "EGP", maximumFractionDigits: 0 }).format(Number(value) || 0);
  }
  return formatNumber(value);
}

export function getTrendVariant(trendValue: number | null | undefined): TrendVariant {
  if (trendValue === undefined || trendValue === null) return "neutral";
  return trendValue >= 0 ? "positive" : "negative";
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
