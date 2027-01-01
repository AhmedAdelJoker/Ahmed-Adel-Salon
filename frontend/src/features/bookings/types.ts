/**
 * Bookings domain types.
 */

 
export type BookingRecord = Record<string, any>;

/** BookingRecord with the identity every rendered card relies on. */
export type BookingRecordWithId = BookingRecord & { id: string | number };

export interface BookingFormData {
  customerId: string;
  customerName: string;
  customerPhone: string;
  employeeId: string;
  appointmentDate: string;
  appointmentTime: string;
  notes: string;
  services: unknown[];
  bookingSource: string;
}
