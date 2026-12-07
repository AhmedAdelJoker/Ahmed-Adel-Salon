/**
 * Offline invoice queue for the POS.
 *
 * When the salon's LAN/server is unreachable, the cashier can still finish a
 * sale: the exact payload that would have gone to POST /invoices/manual is
 * captured locally WITH the same Idempotency-Key that already left the browser,
 * and replayed verbatim once the connection returns.
 *
 * Money-safety invariants:
 *  - The Idempotency-Key is generated once per submit and reused on every
 *    replay. `POST /invoices/manual` dedupes on (user, key) and re-serialises
 *    the SAME invoice when the request hash matches (invoices.py:270-288), so
 *    a response lost after commit (timeout, dropped socket, SW network flap)
 *    can never become a double charge or a double stock deduction.
 *  - Only "recoverable network" failures are queued: no Response at all,
 *    navigator.onLine false, the service worker's offline 503 body, or a
 *    5xx. A server that actually spoke (4xx/403 validation) stays visible to
 *    the cashier — replaying a rejected payload would just fail again.
 *  - A rejected replay is KEPT (with its detail) until the cashier discards
 *    it — a money record is never auto-deleted on an error it cannot fix.
 */
import api from "@/services/api";

export interface PendingOfflineInvoice {
  id: string;
  version: 1;
  createdAt: string;
  /**
   * Auth user who owns this sale. The queue lives in localStorage, which is
   * shared by every user of the terminal; replay is scoped to this id because
   * the server's idempotency key is scoped to the creator. Replaying another
   * cashier's sale under the current user would create a second invoice (the
   * server would not find the original under the new creator).
   */
  userId?: string;
  payload: unknown;
  lastError?: string;
  lastErrorAt?: string;
}

const STORE_KEY = "pos.offlineInvoiceQueue.v1";
const LOCK_KEY = "pos.offlineInvoiceQueue.replayLock";
const LOCK_TTL_MS = 20_000;

type Listener = () => void;
const listeners = new Set<Listener>();

function readQueue(): PendingOfflineInvoice[] {
  try {
    const raw = window.localStorage.getItem(STORE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PendingOfflineInvoice[]) : [];
  } catch {
    return [];
  }
}

function writeQueue(queue: PendingOfflineInvoice[]): boolean {
  let stored = true;
  try {
    window.localStorage.setItem(STORE_KEY, JSON.stringify(queue));
  } catch {
    // Quota exceeded / storage disabled. The sale is NOT saved: callers must
    // treat this as a failure and keep the cart visible, never clear it as
    // "queued". (The old code swallowed this and the cashier saw a success
    // toast for a sale that no longer existed anywhere.)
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

export function subscribeOfflineQueue(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function loadOfflineQueue(
  userId?: string | number | null,
): PendingOfflineInvoice[] {
  const queue = readQueue();
  if (userId === undefined) return queue;
  const owner = String(userId ?? "");
  if (!owner) return [];
  return queue.filter((entry) => String(entry.userId ?? "") === owner);
}

export function pendingOfflineInvoiceCount(
  userId?: string | number | null,
): number {
  return loadOfflineQueue(userId).length;
}

/** True only when replaying could plausibly succeed later. */
export function isRecoverableNetworkError(error: unknown): boolean {
  const err = error as {
    response?: { status?: number; data?: { detail?: unknown } };
    code?: string;
  } | null;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return true;
  if (!err) return false;
  // axios network errors / request-timeouts carry no response — the request
  // may or may not have committed server-side, which is exactly the situation
  // the idempotency key resolves.
  if (!err.response) return true;
  const status = err.response.status ?? 0;
  // The service worker answers 503/{detail:"Offline"} for API traffic when the
  // fetch itself failed (public/sw.js) — that signature means "never reached".
  // A server-spoken 503 (maintenance message, real detail) is NOT queueable.
  if (status === 503) {
    const detail = (err.response.data as { detail?: unknown } | undefined)?.detail;
    return detail === "Offline";
  }
  if (status >= 500) return true;
  return false;
}

export function enqueueOfflineInvoice(
  payload: unknown,
  idempotencyKey: string,
  userId: string | number | null | undefined,
): PendingOfflineInvoice | null {
  const owner = String(userId ?? "").trim();
  if (!idempotencyKey || !owner) return null;
  const queue = readQueue();
  const existing = queue.find((entry) => entry.id === idempotencyKey);
  if (existing) {
    return String(existing.userId ?? "") === owner ? existing : null;
  }
  const entry: PendingOfflineInvoice = {
    id: idempotencyKey,
    version: 1,
    createdAt: new Date().toISOString(),
    userId: owner,
    payload,
  };
  if (!writeQueue([...queue, entry])) return null;
  return entry;
}

export function discardOfflineInvoice(id: string): boolean {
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

export interface OfflineReplayResult {
  sent: number;
  failed: number;
  stillPending: number;
  wentOffline: boolean;
}

/**
 * Replays the queued invoices owned by `userId` against the live server.
 *
 * The owner filter is a money-safety invariant, not a convenience: the
 * server's idempotency lookup is scoped to the authenticated creator, so
 * replaying somebody else's entry under the current login would create a
 * second invoice instead of collapsing onto the first.
 *
 * Safe to call from multiple tabs/mounts concurrently: a localStorage lock
 * keeps a single owner per window, and even a cross-tab race only produces
 * duplicate requests that the server collapses onto the same invoice by key.
 */
export async function replayOfflineQueue(
  userId: string | number | null | undefined,
): Promise<OfflineReplayResult> {
  const owner = String(userId ?? "").trim();
  const result: OfflineReplayResult = {
    sent: 0,
    failed: 0,
    stillPending: owner ? pendingOfflineInvoiceCount(owner) : 0,
    wentOffline: false,
  };
  if (!owner) return result;

  const stamp = Date.now();
  if (!acquireReplayLock(stamp)) {
    return result;
  }
  try {
    const queue = readQueue();
    for (const entry of queue) {
      if (String(entry.userId ?? "") !== owner) continue;
      try {
        await api.post("/invoices/manual", entry.payload, {
          headers: { "Idempotency-Key": entry.id },
        });
        discardOfflineInvoice(entry.id);
        result.sent += 1;
      } catch (error) {
        if (!isRecoverableNetworkError(error)) {
          const err = error as { response?: { data?: { detail?: unknown } } };
          const detail = err?.response?.data?.detail;
          const queueNow = readQueue();
          const current = queueNow.find((item) => item.id === entry.id);
          if (current) {
            current.lastError =
              typeof detail === "string" && detail.trim()
                ? detail
                : "رفض الخادم الفاتورة المؤجلة";
            current.lastErrorAt = new Date().toISOString();
            writeQueue(queueNow);
          }
          result.failed += 1;
          continue;
        }
        // Still offline — stop now, keep the rest untouched for next tick.
        result.wentOffline = true;
        break;
      }
    }
    result.stillPending = pendingOfflineInvoiceCount(owner);
  } finally {
    releaseReplayLock(stamp);
  }
  return result;
}
