import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";

/** Minimal shape the hook consumes from /barber/calendar. */
const CALENDAR_ROWS = [
  {
    id: 11,
    customer_name: "أحمد",
    service_name: "قص شعر",
    appointment_date: "2026-12-18",
    start_time: "10:00",
    status: "waiting",
    total_amount: 100,
  },
  {
    id: 12,
    customer_name: "خالد",
    service_name: "حلاقة ذقن",
    appointment_date: "2026-12-18",
    start_time: "11:00",
    status: "waiting",
    total_amount: 50,
  },
];

const updateStatus = vi.fn(
  async (_id: unknown, _status: unknown) => ({ status: "success" }),
);

vi.mock("@/services/api", () => {
  const api = {
    get: vi.fn(async () => ({ data: { appointments: CALENDAR_ROWS } })),
    post: vi.fn(async () => ({ data: {} })),
    put: vi.fn(async () => ({ data: {} })),
  };
  return { default: api, ...api };
});

vi.mock("@/services/barberService", () => ({
  barberService: {
    getCalendar: vi.fn(async () => ({ appointments: CALENDAR_ROWS })),
    updateStatus: (id: unknown, status: unknown) => updateStatus(id, status),
  },
  barbersService: {
    getCalendar: vi.fn(async () => ({ appointments: CALENDAR_ROWS })),
    updateStatus: (id: unknown, status: unknown) => updateStatus(id, status),
  },
}));

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({ user: { id: 7, barber_id: 3, role: "BARBER" } }),
}));

vi.mock("@/hooks/useAutoRefresh", () => ({
  useAutoRefresh: () => undefined,
}));

import { useBarberBookings } from "@/features/barber-bookings/hooks/useBarberBookings";

describe("barber bookings — optimistic status change", () => {
  beforeEach(() => {
    updateStatus.mockClear();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("moves the row immediately, without waiting for the round trip", async () => {
    const { result } = renderHook(() => useBarberBookings());

    await waitFor(() => expect(result.current.appointments).toHaveLength(2));

    // No await: the state must already reflect the tap before the request settles.
    let promise!: Promise<void>;
    act(() => {
      promise = result.current.handleStatusChange(11, "in_progress");
    });

    expect(result.current.appointments[0].status).toBe("in_progress");
    expect(result.current.appointments[1].status).toBe("waiting");

    await act(async () => {
      await promise;
    });
    expect(updateStatus).toHaveBeenCalledWith(11, "in_progress");
  });

  it("restores the row when the server refuses the transition", async () => {
    updateStatus.mockImplementationOnce(async () => {
      throw { response: { status: 409, data: { detail: "انتقال غير مسموح" } } };
    });

    const { result } = renderHook(() => useBarberBookings());
    await waitFor(() => expect(result.current.appointments).toHaveLength(2));

    await act(async () => {
      await result.current.handleStatusChange(11, "completed");
    });

    // Rolled back to the server's truth, not left showing a move that failed.
    expect(result.current.appointments[0].status).toBe("waiting");
  });
});