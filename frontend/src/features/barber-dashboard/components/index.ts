export { SalaryHighlight } from "@/features/barber-dashboard/components/SalaryHighlight";
export { DashboardStats } from "@/features/barber-dashboard/components/DashboardStats";
export { QueueTab } from "@/features/barber-dashboard/components/QueueTab";
export { PerformanceTab } from "@/features/barber-dashboard/components/PerformanceTab";
// Design B (Modern Premium 2026) — opt-in barber home variant.
export { PremiumHome } from "@/features/barber-dashboard/components/PremiumHome";
export type { PremiumHomeProps } from "@/features/barber-dashboard/components/PremiumHome";
// BarberSchedule removed with the dashboard's "جدولي" tab (CONS-05): the
// component rendered the shop's business hours under the barber's own
// schedule label. /barber/bookings is the one schedule surface.
