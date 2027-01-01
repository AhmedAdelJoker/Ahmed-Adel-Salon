import { describe, it, expect } from "vitest";
import { hasDashboardActivity } from "@/features/reports-dashboard/utils";

/**
 * The empty-home card used to key off the last-7-days series alone, so a
 * salon whose last sale was 10 days ago was told it had not started yet --
 * directly above a 14-day sparkline full of sales.
 */
describe("hasDashboardActivity", () => {
  it("is false when every source is empty", () => {
    expect(
      hasDashboardActivity({
        weeklyData: [],
        serviceDistribution: [],
        todayRevenue: 0,
        todayAppointments: 0,
        daily: [{ revenue: 0, appointments: 0 }],
      }),
    ).toBe(false);
  });

  it("sees activity older than the 7-day series via the 14-day daily", () => {
    expect(
      hasDashboardActivity({
        weeklyData: [],
        serviceDistribution: [],
        todayRevenue: 0,
        todayAppointments: 0,
        daily: [{ revenue: 265, appointments: 0 }],
      }),
    ).toBe(true);
  });

  it("sees period-scoped revenue even when both series are empty", () => {
    expect(
      hasDashboardActivity({
        weeklyData: [],
        serviceDistribution: [],
        todayRevenue: 1200,
        todayAppointments: 0,
        daily: [],
      }),
    ).toBe(true);
  });

  it("sees activity through the period service distribution", () => {
    expect(
      hasDashboardActivity({
        weeklyData: [],
        serviceDistribution: [{ name: "Haircut", value: 100 }],
        todayRevenue: null,
        todayAppointments: null,
        daily: [],
      }),
    ).toBe(true);
  });

  it("treats nulls as unknown, not as activity", () => {
    expect(
      hasDashboardActivity({
        weeklyData: null,
        serviceDistribution: null,
        todayRevenue: null,
        todayAppointments: null,
        daily: null,
      }),
    ).toBe(false);
  });
});
