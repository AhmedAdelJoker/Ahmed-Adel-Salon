import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

/**
 * The drawer reads one booking from the bookings context and its history from
 * the API. Mocking the context (instead of seeding a database) keeps this a
 * pure UI contract test: the card's data, the service lines, and the
 * append-only history must all be visible.
 */
vi.mock("@/features/bookings/state/BookingsContext", () => ({
  useBookings: () => ({
    detailBooking: {
      id: 7,
      customer_name: "منى أحمد",
      customer_phone: "01001234567",
      appointment_date: "2026-12-14",
      appointment_time: "10:30:00",
      status: "waiting",
      barber_name: "كريم",
      total_estimated_duration_minutes: 45,
      total_estimated_price: 200,
      notes: "قصير من الجنب",
      services: [
        {
          id: 1,
          service_name_snapshot: "قص شعر",
          price_snapshot: "150.00",
          quantity: 1,
        },
        {
          id: 2,
          service_name_snapshot: "حلاقة ذقن",
          price_snapshot: "50.00",
          quantity: 1,
        },
      ],
    },
    setDetailBooking: vi.fn(),
    openEdit: vi.fn(),
    handleActivateBooking: vi.fn(),
    handleTransferToPOS: vi.fn(),
    handleChangeBookingStatus: vi.fn(),
    actionLoading: null,
  }),
}));

vi.mock("@/services/api", () => ({
  default: {
    get: vi.fn().mockResolvedValue({
      data: [
        {
          id: 11,
          from_status: "pending",
          to_status: "waiting",
          changed_by_name: "المدير",
          source: "reception_board",
          reason: null,
          created_at: "2026-12-14T10:05:00",
        },
      ],
    }),
  },
}));

import AppointmentDetailDrawer from "@/features/bookings/components/AppointmentDetailDrawer";

describe("AppointmentDetailDrawer", () => {
  it("shows the booking, its priced services and its status history", async () => {
    render(<AppointmentDetailDrawer />);

    expect(screen.getByText("منى أحمد")).toBeInTheDocument();
    expect(screen.getByText("كريم")).toBeInTheDocument();
    expect(screen.getByText("قص شعر")).toBeInTheDocument();
    expect(screen.getByText("حلاقة ذقن")).toBeInTheDocument();
    expect(screen.getByText("قصير من الجنب")).toBeInTheDocument();

    // The history is fetched when the drawer opens (the row's text also
    // carries the timestamp, hence the substring matcher).
    expect(await screen.findByText(/المدير/)).toBeInTheDocument();
  });
});
