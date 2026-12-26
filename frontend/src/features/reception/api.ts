/**
 * Reception feature API calls — the only place this feature talks HTTP.
 * The page and hooks consume these instead of ad-hoc `api.get` calls.
 */
import api from "@/services/api";
import type {
  AppointmentStatusHistoryEntry,
  ReceptionBoardPayload,
} from "@/features/reception/types";

export async function fetchReceptionBoard(
  dateIso?: string,
): Promise<ReceptionBoardPayload> {
  const res = await api.get("/reception/board", {
    params: dateIso ? { date: dateIso } : undefined,
  });
  return res.data as ReceptionBoardPayload;
}

export interface FastWalkinPayload {
  phone: string;
  first_name: string;
  service_ids: number[];
  employee_id: number | null;
  notes: string | null;
  booking_source: string;
  appointment_time?: string;
}

export async function createFastWalkin(payload: FastWalkinPayload) {
  const res = await api.post("/appointments/fast-walkin", payload);
  return res.data;
}

/** Append-only audit trail for one appointment, oldest first. */
export async function fetchAppointmentStatusHistory(
  appointmentId: number,
): Promise<AppointmentStatusHistoryEntry[]> {
  const res = await api.get(`/appointments/${appointmentId}/status-history`);
  return res.data as AppointmentStatusHistoryEntry[];
}

export async function searchCustomerByPhone(phone: string) {
  const res = await api.get(`/customers/search?phone=${phone}`);
  return Array.isArray(res.data) ? res.data[0] : res.data;
}
