import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/hooks/useAppointments", () => ({
  useWaitlist: () => ({
    data: [
      {
        id: 4,
        customer_name: "منى أحمد",
        customer_phone: "01001234567",
        preferred_date: "2026-12-15",
        preferred_time_start: "10:30:00",
        preferred_time_end: null,
        barber_name: "كريم",
        status: "waiting",
        notes: "عايزة قصير",
      },
    ],
    isLoading: false,
  }),
  useEmployees: () => ({ data: [{ id: 2, full_name: "كريم" }] }),
  useConvertWaitlistEntry: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDeleteWaitlistEntry: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

import WaitlistPanel from "@/features/bookings/components/WaitlistPanel";

describe("WaitlistPanel", () => {
  it("lists the waiting customer and opens the conversion form", () => {
    render(<WaitlistPanel />);

    fireEvent.click(screen.getByRole("button", { name: /قائمة الانتظار/ }));

    expect(screen.getByText("منى أحمد")).toBeInTheDocument();
    expect(screen.getByText("عايزة قصير")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /تحويل لموعد/ }));
    expect(screen.getByText("تأكيد التحويل")).toBeInTheDocument();
  });
});
