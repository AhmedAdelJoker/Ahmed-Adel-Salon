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

/* ----------------------------- walk-in queue ----------------------------- */

export interface WalkInTicketPayload {
  customer_first_name: string;
  customer_phone: string;
  service_id?: number | null;
  requested_barber_id?: number | null;
  assigned_barber_id?: number | null;
  queue_note?: string | null;
  estimated_wait_minutes?: number;
}

export async function createWalkInTicket(payload: WalkInTicketPayload) {
  const res = await api.post("/walk-in-queue", payload);
  return res.data;
}

export async function callWalkInTicket(queueId: number) {
  const res = await api.patch(`/walk-in-queue/${queueId}/call`);
  return res.data;
}

export async function assignWalkInTicket(queueId: number, barberId: number) {
  const res = await api.patch(`/walk-in-queue/${queueId}/assign`, {
    assigned_barber_id: barberId,
  });
  return res.data;
}

export async function startWalkInService(queueId: number) {
  const res = await api.post(`/walk-in-queue/${queueId}/start-service`);
  return res.data;
}

export async function convertWalkInTicket(queueId: number) {
  const res = await api.post(`/walk-in-queue/${queueId}/convert`);
  return res.data;
}

export async function cancelWalkInTicket(queueId: number) {
  const res = await api.patch(`/walk-in-queue/${queueId}/cancel`);
  return res.data;
}
