/**
 * Shared appointment list filtering for the front-desk views.
 *
 * Bookings and Schedule both filter the same appointment records by free
 * text and by barber, but each view grew its own copy (and slightly
 * different field sets). This module is the one implementation: callers
 * choose the extended field set (schedule searches service names and
 * notes too) and an optional per-item customer-name resolver (bookings
 * falls back to a placeholder name for unnamed rows).
 */

/** Arabic-insensitive search folding: hamza/ya/ta variants + case. */
export function normalizeArabicSearch(text: unknown): string {
  return String(text ?? "")
    .replace(/[أإآ]/g, "ا")
    .replace(/[ة]/g, "ه")
    .replace(/[ى]/g, "ي")
    .toLowerCase();
}

/** The serving employee id, whichever spelling the payload used. */
export function appointmentBarberId(appointment: any): number {
  return Number(
    appointment?.barber_id ?? appointment?.employee_id ?? appointment?.employeeId,
  );
}

export function appointmentDateStr(appointment: any): string {
  return appointment?.appointment_date || appointment?.appointmentDate || "";
}

export function appointmentTimeStr(appointment: any): string {
  return appointment?.appointment_time || appointment?.appointmentTime || "";
}

export interface AppointmentSearchOptions {
  /** Also match barber name, service names and notes (schedule view). */
  extended?: boolean;
  /** Per-item customer display name override (bookings placeholder). */
  customerName?: string;
}

export function appointmentMatchesSearch(
  appointment: any,
  rawQuery: string,
  options: AppointmentSearchOptions = {},
): boolean {
  const query = normalizeArabicSearch(rawQuery).trim();
  if (!query) return true;

  const fields: unknown[] = [
    options.customerName ??
      appointment?.customer_name ??
      appointment?.customerName ??
      "",
    appointment?.customer_phone ?? appointment?.customerPhone ?? "",
  ];
  if (options.extended) {
    fields.push(
      appointment?.barber_name,
      appointment?.employee_name,
      appointment?.service_name,
      appointment?.notes,
      ...(Array.isArray(appointment?.services)
        ? appointment.services.map(
            (s: any) =>
              s?.service_name_snapshot || s?.service_name || s?.name || "",
          )
        : []),
    );
  }
  return fields.some((value) => normalizeArabicSearch(value).includes(query));
}

export interface AppointmentListFilterOptions {
  query?: string;
  /** `"all"`, empty, or a numeric employee id (either spelling). */
  barberId?: string | number | null;
  extended?: boolean;
  customerNameOf?: (appointment: any) => string;
}

/** Search + barber filtering shared by the bookings board and the timeline. */
export function filterAppointmentsBySearchAndBarber<T>(
  appointments: readonly T[],
  options: AppointmentListFilterOptions = {},
): T[] {
  const { query = "", barberId = "all", extended = false, customerNameOf } =
    options;
  const hasBarberFilter = barberId !== "all" && barberId !== "" && barberId != null;
  return appointments.filter((appointment: any) => {
    if (
      hasBarberFilter &&
      appointmentBarberId(appointment) !== Number(barberId)
    ) {
      return false;
    }
    return appointmentMatchesSearch(appointment, query, {
      extended,
      customerName: customerNameOf?.(appointment),
    });
  });
}
