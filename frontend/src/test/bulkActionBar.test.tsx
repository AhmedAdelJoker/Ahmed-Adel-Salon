import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const mutateAsync = vi.fn().mockResolvedValue({ updated: [1, 2], skipped: [] });

const auth = vi.hoisted(() => ({ role: "cashier" }));

vi.mock("@/hooks/useAppointments", () => ({
  useBulkAction: () => ({ mutateAsync, isPending: false }),
}));

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1, role: auth.role } }),
}));

vi.mock("@/features/bookings/state/BookingsContext", () => ({
  useBookings: () => ({
    selectedBookingIds: [1, 2],
    clearBookingSelection: vi.fn(),
    bookings: [
      {
        id: 1,
        customer_name: "منى أحمد",
        appointment_date: "2026-12-14",
        appointment_time: "10:30:00",
        barber_name: "كريم",
        services: [{ service_name_snapshot: "قص شعر" }],
      },
      {
        id: 2,
        customer_name: "سامي",
        appointment_date: "2026-12-14",
        appointment_time: "11:00:00",
        barber_name: "كريم",
        services: [{ service_name_snapshot: "حلاقة" }],
      },
    ],
    handleTransferToPOS: vi.fn(),
  }),
}));

import BulkActionBar from "@/features/bookings/components/BulkActionBar";

describe("BulkActionBar", () => {
  it("sends the selected ids and the chosen action to the bulk endpoint", async () => {
    render(<BulkActionBar />);

    fireEvent.click(screen.getByText("تفعيل المحدد"));

    await waitFor(() =>
      expect(mutateAsync).toHaveBeenCalledWith({
        ids: [1, 2],
        action: "activate",
      }),
    );
  });

  it("renders nothing for a role the bulk endpoint refuses", () => {
    auth.role = "barber";
    const { container } = render(<BulkActionBar />);
    expect(container.textContent).not.toContain("تفعيل المحدد");
    auth.role = "cashier";
  });
});
