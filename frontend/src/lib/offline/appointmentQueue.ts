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
 *  - PATCHes (status / assign-barber / reschedule / edit) are naturally
 *    idempotent — re-applying the same body lands on the same state, and the
 *    status-transition guard accepts a same-status replay.
 *  - CREATEs replay through a duplicate probe first: if the same customer
 *    already holds a booking that day at the same time, the original request
 *    clearly landed (response lost after commit) and the entry is dropped
 *    instead of double-booking. A genuine slot conflict still 409s and the
 *    entry is KEPT with its server message for the cashier to review.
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
    return Boolean(
      res.data?.has_duplicate && res.data?.appointment_time === time,
    );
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
  await api.patch(mutation.url, mutation.body);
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
