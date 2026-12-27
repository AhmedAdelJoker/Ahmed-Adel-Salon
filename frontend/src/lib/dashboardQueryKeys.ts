/**
 * Unified React Query keys for the five role dashboards.
 *
 * Every key starts with `["dashboard", ...]` so the socket layer's existing
 * invalidation (`invoice_created` / `invoice_paid` / `payment_received` map to
 * `["dashboard"]` in lib/queryKeys.ts) refreshes whichever dashboard is
 * mounted, and the per-dashboard hooks invalidate their own slice on the
 * events their page already listened for (barber queue, cashier invoices).
 *
 * The owner cockpit and the accountant centre share the `owner-stats` key:
 * both read `/owner/dashboard-stats`, so a period fetched on one surface is
 * served from cache on the other instead of recomputed twice.
 */
export const dashboardQueryKeys = {
  root: ["dashboard"] as const,
  ownerStats: (period: string, scope: string | null, employeeId: string | null) =>
    ["dashboard", "owner-stats", period, scope ?? "", employeeId ?? ""] as const,
  operatingSummary: (days: number, limit = 5) =>
    ["dashboard", "operating-summary", days, limit] as const,
  managerSummary: ["dashboard", "manager-summary"] as const,
  barbers: ["dashboard", "barbers"] as const,
  cashierSummary: ["dashboard", "cashier-summary"] as const,
  todayInvoices: ["dashboard", "today-invoices"] as const,
  barberDashboard: ["dashboard", "barber-dashboard"] as const,
  /**
   * The barber's queue, shared by the dashboard (its queue tab) and the
   * workstation (the customer picker). Both used to fetch `/barber/queue`
   * separately within the same navigation — one live endpoint read twice.
   */
  barberQueue: ["dashboard", "barber-queue"] as const,
} as const;

/** Until this age a live dashboard query is considered fresh. Intervals below
 *  sit just above it so a refetch actually happens when the interval fires. */
export const LIVE_STALE_MS = 25_000;
export const OWNER_STALE_MS = 55_000;
