export interface PeriodOption {
  value: string;
  label: string;
}

export interface WeeklyRow {
  name: string;
  /** ISO day (`YYYY-MM-DD`); the label is localized from this when present. */
  date?: string;
  revenue: number;
  appointments: number;
}

export interface ServiceSlice {
  name: string;
  value: number;
}

export interface DashboardStats {
  todayRevenue: number;
  todayExpenses: number;
  netProfit: number;
  todayAppointments: number;
  avgInvoice: number;
  /** null when the server could not compute it. Distinct from 0. */
  occupancy: number | null;
  // Trends are `null` when the server had no measurable previous window.
  // Rendering that as 0 would read as "flat", which is a measurement the
  // server did not make. (DEFAULT_STATS still initializes them to 0 for
  // the loading window only.)
  todayRevenueTrend: number | null;
  todayExpensesTrend: number | null;
  netProfitTrend: number | null;
  todayAppointmentsTrend: number | null;
  avgInvoiceTrend: number | null;
  occupancyTrend: number | null;
  newCustomersThisWeek?: number | null;
  // Widened to admit `null` for `occupancy`. Every other declared key stays a
  // plain number, so this only loosens the catch-all rather than making all
  // seven figures nullable at every call site.
  [key: string]: number | null | undefined;
}

export const PERIODS: PeriodOption[] = [
  { value: "today", label: "periodToday" },
  { value: "yesterday", label: "periodYesterday" },
  { value: "week", label: "periodWeek" },
  { value: "month", label: "periodMonth" },
  { value: "year", label: "periodYear" },
];

/**
 * What the dashboard shows before the request has answered.
 *
 * All zeros, and deliberately never a stand-in for real figures. Invented
 * numbers rendered as if earned lasted on screen exactly as long as the
 * request -- on a slow connection, an entire day of phantom revenue.
 *
 * `DEFAULT_STATS` is for the loading window: zeros, not a fabricated day.
 */
export const DEFAULT_STATS: DashboardStats = {
  todayRevenue: 0,
  todayExpenses: 0,
  netProfit: 0,
  todayAppointments: 0,
  avgInvoice: 0,
  occupancy: 0,
  todayRevenueTrend: 0,
  todayExpensesTrend: 0,
  netProfitTrend: 0,
  todayAppointmentsTrend: 0,
  avgInvoiceTrend: 0,
  occupancyTrend: 0,
};

