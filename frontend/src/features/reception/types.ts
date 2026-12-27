/**
 * Reception feature types.
 *
 * Mirrors the backend contract in `app/schemas/reception.py` +
 * `AppointmentRead` (which now also carries `started_at` / `checked_in_at`).
 * Replacing the previous `any` plumbing means a contract change on either
 * side fails typecheck instead of silently breaking the board at runtime.
 */

export type BoardColumnKey = "waiting" | "in_service" | "review" | "cashier";
export type BoardStageKey = BoardColumnKey | "done";

export interface AppointmentServiceItem {
  id?: number;
  service_id?: number | null;
  service_name_snapshot?: string;
  price_snapshot?: number | string;
  duration_snapshot_minutes?: number;
  quantity?: number;
}

export interface ReceptionAppointment {
  id: number;
  customer_id?: number;
  barber_id?: number;
  appointment_date?: string;
  appointment_time?: string;
  status?: string;
  notes?: string | null;
  booking_source?: string;
  total_estimated_price?: number | string;
  total_estimated_duration_minutes?: number;
  created_at?: string;
  updated_at?: string;
  /** Optimistic-locking counter the backend returns on every read. Sending
   *  it with a mutation makes a concurrent edit a 409 instead of a silent
   *  last-write-wins. */
  version?: number;
  /** Service start stamp (set by the backend on entering in_progress). */
  started_at?: string | null;
  /** Arrival stamp (set by the backend on entering waiting). */
  checked_in_at?: string | null;
  customer_name?: string | null;
  customer_phone?: string | null;
  barber_name?: string | null;
  services?: AppointmentServiceItem[];
}

export interface WalkInQueueEntry {
  id: number;
  ticket_no: string;
  status: string;
  customer_id?: number | null;
  customer_name?: string | null;
  customer_phone?: string | null;
  service_id?: number | null;
  service_name?: string | null;
  requested_employee_id?: number | null;
  requested_barber_name?: string | null;
  assigned_employee_id?: number | null;
  assigned_barber_name?: string | null;
  arrived_at?: string | null;
  estimated_wait_minutes?: number | null;
}

export interface ReceptionBoardCounts {
  total: number;
  waiting: number;
  in_service: number;
  review: number;
  cashier: number;
  done: number;
  cancelled: number;
  other: number;
  /** Estimated (not collected) value of today's done appointments. */
  done_estimated_total: number;
}

export interface ReceptionBoardPayload {
  date: string;
  columns: Record<string, ReceptionAppointment[]>;
  counts: ReceptionBoardCounts;
  appointments: ReceptionAppointment[];
  queue: WalkInQueueEntry[];
}

/** One row of GET /appointments/{id}/status-history (audit timeline). */
export interface AppointmentStatusHistoryEntry {
  id: number;
  appointment_id: number;
  from_status: string | null;
  to_status: string;
  changed_by_user_id: number | null;
  changed_by_name: string | null;
  source: string | null;
  reason: string | null;
  created_at: string;
}

export interface BarberOption {
  id: number | string;
  display_name?: string | null;
  full_name?: string | null;
  job_title?: string | null;
}

export interface ServiceOption {
  id: number;
  name: string;
  price?: number | string;
  duration_minutes?: number;
  category_id?: number | string;
  category_name?: string;
}

export interface ServiceCategoryOption {
  id: number | string;
  name: string;
}

export interface ReceptionKpis {
  total: number;
  waiting: number;
  inService: number;
  cashier: number;
  done: number;
  /** Estimated value of done appointments — not collected revenue. */
  revenue: number;
}
