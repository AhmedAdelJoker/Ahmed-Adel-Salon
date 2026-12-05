import type { ID } from "@/types/common";

/**
 * The single navigation-state contract for handing work between the
 * front-desk surfaces (appointments ↔ POS ↔ customers).
 *
 * Every surface that passes state to another MUST use these shapes — the
 * previous ad-hoc keys (`appointmentId` vs `bookingId`, `editAppointment`
 * object vs id) silently broke the Schedule → POS and Schedule → edit
 * handoffs because sender and receiver disagreed on field names.
 */

/** Appointments → POS: load this booking as a prepared till session. */
export interface PosBookingHandoff {
  bookingId: ID;
  customerId?: ID | null;
  barberId?: ID | null;
  services?: unknown[];
}

/** Customers → POS: start a quick (walk-in) sale for this customer. */
export interface PosCustomerHandoff {
  customerId: ID;
}

/** Schedule → Appointments: open the editor for this appointment. */
export interface BookingEditHandoff {
  editAppointmentId: ID;
}

/** Schedule slot → Appointments: open create prefilled with date/barber/time. */
export interface CreateAtSlotHandoff {
  createAtSlot: {
    date: string; // salon day key YYYY-MM-DD
    barberId?: ID;
    time?: string; // HH:MM 24h
  };
}

export type AppointmentsLocationState =
  | BookingEditHandoff
  | CreateAtSlotHandoff
  | (BookingEditHandoff & CreateAtSlotHandoff);
