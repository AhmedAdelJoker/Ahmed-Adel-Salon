import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";

vi.mock("@/services/api", () => ({
  default: { get: vi.fn() },
}));

import api from "@/services/api";
import { useAppointmentSummary } from "@/hooks/useAppointments";
import {
  capacityFromSummary,
  statsFromSummary,
} from "@/features/bookings/utils/board";
import type { AppointmentSummary } from "@/hooks/useAppointments";

const getMock = vi.mocked(api.get);

const SUMMARY: AppointmentSummary = {
  total: 12,
  by_status: { waiting: 2, in_progress: 3, completed: 1, ready_for_payment: 2, done: 3, cancelled: 1 },
  online: 4,
  waiting: 2,
  at_reception: 6,
  cancelled: 1,
  late: 1,
  capacity_minutes: 720,
  booked_minutes: 360,
  utilization_percent: 50,
};

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider
    client={
      new QueryClient({
        defaultOptions: { queries: { retry: false } },
      })
    }
  >
    {children}
  </QueryClientProvider>
);

describe("board KPIs from /appointments/summary (APPT-11)", () => {
  it("maps the server aggregate onto the five KPI cards", () => {
    expect(statsFromSummary(SUMMARY)).toEqual({
      total: 12,
      online: 4,
      waiting: 2,
      reception: 6,
      cancelled: 1,
    });
  });

  it("zero-fills while the summary has not arrived", () => {
    expect(statsFromSummary(undefined)).toEqual({
      total: 0,
      online: 0,
      waiting: 0,
      reception: 0,
      cancelled: 0,
    });
  });

  it("uses real working-hour capacity for a concrete day", () => {
    expect(capacityFromSummary(SUMMARY)).toEqual({
      percentage: 50,
      // total - cancelled - settled(done) = 12 - 1 - 3
      activeCount: 8,
      isBusy: false,
    });
  });

  it("clamps a utilization the server could only report temporarily over 100", () => {
    expect(
      capacityFromSummary({ ...SUMMARY, utilization_percent: 140 })?.percentage,
    ).toBe(100);
  });

  it("returns null for range views, where the server reports no capacity", () => {
    expect(
      capacityFromSummary({
        ...SUMMARY,
        capacity_minutes: null,
        booked_minutes: null,
        utilization_percent: null,
      }),
    ).toBeNull();
  });

  it("requests the summary with the board's date range and barber scope", async () => {
    getMock.mockResolvedValue({ data: SUMMARY } as never);
    const { result } = renderHook(
      () =>
        useAppointmentSummary({
          dateFilter: "custom",
          startDate: "2026-12-20",
          endDate: "2026-12-21",
          barberId: "7",
        }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(getMock).toHaveBeenCalledWith("/appointments/summary", {
      params: {
        date_filter: "custom",
        start_date: "2026-12-20",
        end_date: "2026-12-21",
        barber_id: 7,
      },
    });
    expect(result.current.data).toEqual(SUMMARY);
  });

  it("omits barber_id for the all-barbers scope", async () => {
    getMock.mockResolvedValue({ data: SUMMARY } as never);
    const { result } = renderHook(
      () => useAppointmentSummary({ dateFilter: "today", barberId: "all" }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(getMock).toHaveBeenCalledWith("/appointments/summary", {
      params: { date_filter: "today" },
    });
  });
});
