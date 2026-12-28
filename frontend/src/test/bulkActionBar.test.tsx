import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const mutateAsync = vi.fn().mockResolvedValue({ updated: [1, 2], skipped: [] });

const auth = vi.hoisted(() => ({ role: "cashier" }));

/**
 * The selected bookings, held in hoisted state so a test can swap them for
 * hostile values before rendering.
 */
const bookingsState = vi.hoisted(() => ({
  items: [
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
  ] as Array<Record<string, unknown>>,
}));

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
    bookings: bookingsState.items,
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

  it("escapes customer, barber and service names written into the print document", () => {
    const customerPayload = "<img src=x onerror=alert(1)>";
    const barberPayload = "<img src=y onerror=alert(2)>";
    const servicePayload = "<script>alert(3)</script>";
    const original = bookingsState.items;
    bookingsState.items = [
      {
        id: 1,
        customer_name: customerPayload,
        appointment_date: "2026-12-14",
        appointment_time: "10:30:00",
        barber_name: barberPayload,
        services: [{ service_name_snapshot: servicePayload }],
      },
      {
        id: 2,
        customer_name: "سامي",
        appointment_date: "2026-12-14",
        appointment_time: "11:00:00",
        barber_name: "كريم",
        services: [{ service_name_snapshot: "حلاقة" }],
      },
    ];

    const fakeWindow = {
      document: { open: vi.fn(), write: vi.fn(), close: vi.fn() },
      print: vi.fn(),
    };
    const openSpy = vi
      .spyOn(window, "open")
      .mockReturnValue(fakeWindow as unknown as Window);

    try {
      render(<BulkActionBar />);
      fireEvent.click(screen.getByText("طباعة"));

      const html = String(fakeWindow.document.write.mock.calls[0]?.[0] ?? "");

      // The payloads reach the document in their escaped form.
      expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
      expect(html).toContain("&lt;img src=y onerror=alert(2)&gt;");
      expect(html).toContain("&lt;script&gt;alert(3)&lt;/script&gt;");

      // ...and never as raw markup.
      expect(html).not.toContain("<img src=x onerror=alert(1)>");
      expect(html).not.toContain("<img src=y onerror=alert(2)>");
      expect(html).not.toContain("<script>alert(3)</script>");

      // The written document carries no executable element for any of them:
      // the payload is text on the paper, not a node in the document.
      const doc = new DOMParser().parseFromString(html, "text/html");
      expect(doc.querySelectorAll("img")).toHaveLength(0);
      expect(doc.querySelectorAll("script")).toHaveLength(0);
      expect(doc.body.textContent).toContain(customerPayload);
      expect(doc.body.textContent).toContain(barberPayload);
      expect(doc.body.textContent).toContain(servicePayload);

      // The sheet itself is unchanged: both selected bookings still print.
      expect(doc.querySelectorAll("tbody tr")).toHaveLength(2);
    } finally {
      bookingsState.items = original;
      openSpy.mockRestore();
    }
  });
});
