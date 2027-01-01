/**
 * Offline mutation queue for the appointments board.
 *
 * Mirrors the POS invoice queue (`./invoiceQueue`): when the LAN/server is
 * unreachable mid-shift, booking changes (create, status, assign, reschedule,
 * cancel) are captured locally with the exact payload that would have been
 * sent, and replayed once the connection returns.
 *
 * Idempotency has no server key here (appointments have none), so replay is
 * made safe per kind:
 *  - PATCHes carry the version the cashier saw. A 409 version conflict means
 *    either the original request landed (response lost) or someone else
 *    edited the row. The queued entry is dropped only when the appointment
 *    already holds every value the queued body asked for; otherwise it is
 *    KEPT with the server message so the cashier can review it.
 *  - CREATEs replay through a duplicate probe first: if the same customer
 *    already holds a booking that day, the probe's appointment id is fetched
 *    and compared (barber + services) before the entry is dropped, so a
 *    different same-day booking is not mistaken for the original. A genuine
 *    slot conflict still 409s and the entry is KEPT with its server message.
 *
 * Only recoverable network failures are queued (shared
 * `isRecoverableNetworkError` with the POS queue); a server-spoken
 * validation rejection stays visible immediately.
 */
import api from "@/services/api";
import { isRecoverableNetworkError } from "@/lib/offline/invoiceQueue";

export type OfflineAppointmentMutation =
  | { kind: "create"; payload: Record<string, unknown> }
  | { kind: "patch"; url: string; body: Record<string, unknown> };

export interface PendingOfflineAppointment {
  id: string;
  version: 1;
  createdAt: string;
  /**
   * Auth user who queued the change. localStorage is shared by every user
   * of the terminal; replay is scoped to this owner so one cashier's
   * offline work is never submitted under another cashier's session.
   */
  userId: string;
  mutation: OfflineAppointmentMutation;
  lastError?: string;
  lastErrorAt?: string;
}

const STORE_KEY = "appointments.offlineQueue.v1";
const LOCK_KEY = "appointments.offlineQueue.replayLock";
const LOCK_TTL_MS = 20_000;

type Listener = () => void;
const listeners = new Set<Listener>();

function readQueue(): PendingOfflineAppointment[] {
  try {
    const raw = window.localStorage.getItem(STORE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PendingOfflineAppointment[]) : [];
  } catch {
    return [];
  }
}

function writeQueue(queue: PendingOfflineAppointment[]): boolean {
  let stored = true;
  try {
    window.localStorage.setItem(STORE_KEY, JSON.stringify(queue));
  } catch {
    stored = false;
  }
  emit();
  return stored;
}

function emit(): void {
  listeners.forEach((listener) => {
    try {
      listener();
    } catch {
      /* a broken subscriber must not break the queue */
    }
  });
}

export function subscribeOfflineAppointmentQueue(
  listener: Listener,
): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function loadOfflineAppointmentQueue(
  userId?: string | number | null,
): PendingOfflineAppointment[] {
  const queue = readQueue();
  if (userId === undefined) return queue;
  const owner = String(userId ?? "");
  if (!owner) return [];
  return queue.filter((entry) => entry.userId === owner);
}

export function pendingOfflineAppointmentCount(
  userId?: string | number | null,
): number {
  return loadOfflineAppointmentQueue(userId).length;
}

export function enqueueOfflineAppointment(
  mutation: OfflineAppointmentMutation,
  userId: string | number | null | undefined,
): PendingOfflineAppointment | null {
  const owner = String(userId ?? "").trim();
  if (!owner) return null;
  const entry: PendingOfflineAppointment = {
    id:
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `appt-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
    version: 1,
    createdAt: new Date().toISOString(),
    userId: owner,
    mutation,
  };
  if (!writeQueue([...readQueue(), entry])) return null;
  return entry;
}

export function discardOfflineAppointment(id: string): boolean {
  const queue = readQueue();
  const next = queue.filter((entry) => entry.id !== id);
  if (next.length === queue.length) return true;
  return writeQueue(next);
}

function acquireReplayLock(stamp: number): boolean {
  try {
    const existing = Number(window.localStorage.getItem(LOCK_KEY) || 0);
    if (existing && stamp - existing < LOCK_TTL_MS) return false;
    window.localStorage.setItem(LOCK_KEY, String(stamp));
    return true;
  } catch {
    return true;
  }
}

function releaseReplayLock(stamp: number): void {
  try {
    if (Number(window.localStorage.getItem(LOCK_KEY) || 0) === stamp) {
      window.localStorage.removeItem(LOCK_KEY);
    }
  } catch {
    /* best effort */
  }
}

export interface AppointmentReplayResult {
  sent: number;
  failed: number;
  stillPending: number;
  wentOffline: boolean;
}

function flattenDetail(error: unknown): string {
  const detail = (
    error as { response?: { data?: { detail?: unknown } } } | null
  )?.response?.data?.detail;
  if (typeof detail === "string" && detail.trim()) return detail;
  if (detail && typeof detail === "object") {
    const message = (detail as { message?: unknown }).message;
    if (typeof message === "string" && message.trim()) return message;
  }
  return "رفض الخادم التغيير المؤجل";
}

/** True when a queued CREATE evidently already landed before the drop. */
async function createAlreadyLanded(
  payload: Record<string, unknown>,
): Promise<boolean> {
  const customerId = payload.customer_id;
  const date = payload.appointment_date;
  const time = payload.appointment_time;
  if (customerId == null || !date || !time) return false;
  try {
    const res = await api.get("/appointments/check-customer-duplicate", {
      params: { customer_id: customerId, date },
    });
    if (!res.data?.has_duplicate) return false;
    // The probe only proves "this customer holds a chair today". Fetch the
    // row it points at and require our barber and services before treating
    // it as the original request: a different same-day booking is not ours
    // to drop.
    const duplicateId = Number(res.data?.appointment_id);
    if (Number.isFinite(duplicateId) && duplicateId > 0) {
      const detail = await api.get(`/appointments/${duplicateId}`);
      const appointment = detail.data as Record<string, unknown>;
      if (Number(appointment?.barber_id) !== Number(payload.barber_id)) {
        return false;
      }
      if (
        Array.isArray(payload.services) &&
        !sameServiceSet(payload.services, appointment?.services)
      ) {
        return false;
      }
      return true;
    }
    // Older server without the id in the probe: time equality is all we have.
    return res.data?.appointment_time === time;
  } catch {
    return false;
  }
}

function appointmentIdFromUrl(url: string): number | null {
  const match = /\/appointments\/(\d+)(?:\/|$)/.exec(String(url || ""));
  return match ? Number(match[1]) : null;
}

/** Compare service rows ({service_id, quantity}) regardless of order. */
function sameServiceSet(expected: unknown, actual: unknown): boolean {
  const key = (list: unknown): string => {
    if (!Array.isArray(list)) return "";
    return list
      .map((item) => {
        const row = item as { service_id?: unknown; quantity?: unknown };
        return `${row.service_id}x${row.quantity ?? 1}`;
      })
      .sort()
      .join("|");
  };
  return key(expected) === key(actual);
}

/**
 * Does the appointment already hold every value the queued PATCH asked for?
 * Only fields present in the body are compared; a body with nothing
 * comparable returns false so the entry stays for review.
 */
function patchLanded(
  body: Record<string, unknown>,
  appointment: Record<string, unknown> | null | undefined,
): boolean {
  if (!body || !appointment) return false;
  let checked = false;
  if ("status" in body) {
    checked = true;
    if (
      String(appointment.status ?? "").toLowerCase() !==
      String(body.status ?? "").toLowerCase()
    ) {
      return false;
    }
  }
  if ("employee_id" in body || "barber_id" in body) {
    checked = true;
    if (
      Number(appointment.barber_id) !==
      Number(body.employee_id ?? body.barber_id)
    ) {
      return false;
    }
  }
  if ("appointment_date" in body) {
    checked = true;
    if (
      String(appointment.appointment_date ?? "").slice(0, 10) !==
      String(body.appointment_date ?? "").slice(0, 10)
    ) {
      return false;
    }
  }
  if ("appointment_time" in body) {
    checked = true;
    if (
      String(appointment.appointment_time ?? "").slice(0, 5) !==
      String(body.appointment_time ?? "").slice(0, 5)
    ) {
      return false;
    }
  }
  if ("customer_id" in body) {
    checked = true;
    if (Number(appointment.customer_id) !== Number(body.customer_id)) {
      return false;
    }
  }
  if ("notes" in body) {
    checked = true;
    if (String(appointment.notes ?? "") !== String(body.notes ?? "")) {
      return false;
    }
  }
  if ("services" in body) {
    checked = true;
    if (!sameServiceSet(body.services, appointment.services)) return false;
  }
  return checked;
}

/**
 * A PATCH that 409s on version may already have landed (the response was
 * lost). Fetch the row and drop the entry only when the queued change is
 * visibly applied; any other conflict stays queued with its message.
 */
async function patchAlreadyApplied(
  url: string,
  body: Record<string, unknown>,
  error: unknown,
): Promise<boolean> {
  const code =
    (error as { code?: string } | null)?.code ??
    (
      error as {
        response?: { data?: { detail?: { code?: string } } };
      } | null
    )?.response?.data?.detail?.code;
  if (code !== "APPOINTMENT_VERSION_CONFLICT") return false;
  const appointmentId = appointmentIdFromUrl(url);
  if (!appointmentId) return false;
  try {
    const detail = await api.get(`/appointments/${appointmentId}`);
    return patchLanded(body, detail.data as Record<string, unknown>);
  } catch {
    return false;
  }
}

async function replayEntry(entry: PendingOfflineAppointment): Promise<void> {
  const { mutation } = entry;
  if (mutation.kind === "create") {
    if (await createAlreadyLanded(mutation.payload)) return;
    await api.post("/appointments", mutation.payload);
    return;
  }
  try {
    await api.patch(mutation.url, mutation.body);
  } catch (error) {
    if (await patchAlreadyApplied(mutation.url, mutation.body, error)) return;
    throw error;
  }
}

/**
 * Replays this user's queued booking changes against the live server.
 * Order is FIFO (queue order): a create followed by its status patch
 * replays in the order the cashier made them.
 */
export async function replayOfflineAppointments(
  userId: string | number | null | undefined,
): Promise<AppointmentReplayResult> {
  const owner = String(userId ?? "").trim();
  const result: AppointmentReplayResult = {
    sent: 0,
    failed: 0,
    stillPending: owner ? pendingOfflineAppointmentCount(owner) : 0,
    wentOffline: false,
  };
  if (!owner) return result;

  const stamp = Date.now();
  if (!acquireReplayLock(stamp)) return result;
  try {
    for (const entry of loadOfflineAppointmentQueue(owner)) {
      try {
        await replayEntry(entry);
        discardOfflineAppointment(entry.id);
        result.sent += 1;
      } catch (error) {
        if (!isRecoverableNetworkError(error)) {
          const queueNow = readQueue();
          const current = queueNow.find((item) => item.id === entry.id);
          if (current) {
            current.lastError = flattenDetail(error);
            current.lastErrorAt = new Date().toISOString();
            writeQueue(queueNow);
          }
          result.failed += 1;
          continue;
        }
        result.wentOffline = true;
        break;
      }
    }
    result.stillPending = pendingOfflineAppointmentCount(owner);
  } finally {
    releaseReplayLock(stamp);
  }
  return result;
}
