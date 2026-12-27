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
import {
  isQueueVaultAvailable,
  openSealedQueue,
  sealQueueEntries,
  serializeQueueEntries,
} from "./offlineQueueVault";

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
  /**
   * Total shown to the customer when the sale was queued. Replay quotes the
   * sale server-side first and refuses to send when the total moved, so a
   * catalogue/price change can never silently charge a different amount.
   */
  expectedTotal?: number;
  /**
   * Set when a replay quote no longer matches `expectedTotal`. The sale is
   * held until the cashier explicitly approves the new price.
   */
  priceReview?: OfflinePriceReview;
  lastError?: string;
  lastErrorAt?: string;
}

export interface OfflinePriceReview {
  /** Total the customer saw when the sale was queued. */
  expectedTotal: number;
  /** Total the server would charge now (latest quote). */
  quotedTotal: number;
  quotedAt: string;
}

const STORE_KEY = "pos.offlineInvoiceQueue.v1";
const LOCK_KEY = "pos.offlineInvoiceQueue.replayLock";
const LOCK_TTL_MS = 20_000;

/** Fields that must never reach the shared terminal's localStorage. */
const CREDENTIAL_FIELDS = new Set(["approval_token", "approvalToken"]);

/**
 * Strip manager-approval tokens (and any nested copies) from a queued sale.
 *
 * The queue lives on a shared cashier terminal in plain localStorage, and an
 * approval token is a bearer credential for a financial action. It is also
 * short-lived (five minutes), so persisting it buys nothing: a replay after
 * the window fails anyway, and the cashier must re-approve. Returns the same
 * reference when nothing changed so callers can skip a rewrite.
 */
function stripCredentials(value: unknown): unknown {
  if (Array.isArray(value)) {
    let changed = false;
    const next = value.map((item) => {
      const cleaned = stripCredentials(item);
      if (cleaned !== item) changed = true;
      return cleaned;
    });
    return changed ? next : value;
  }
  if (value !== null && typeof value === "object") {
    let changed = false;
    const next: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      if (CREDENTIAL_FIELDS.has(key)) {
        changed = true;
        continue;
      }
      const cleaned = stripCredentials(child);
      if (cleaned !== child) changed = true;
      next[key] = cleaned;
    }
    return changed ? next : value;
  }
  return value;
}

type Listener = () => void;
const listeners = new Set<Listener>();

/**
 * Last queue snapshot successfully sealed in the encrypted vault, per owner.
 * The logout scrub clears localStorage only when the current entries are
 * byte-identical to this snapshot: a stale seal must never lose a sale.
 */
const sealedSnapshots = new Map<string, string>();
/** Per-owner write chain: a slow seal must never overwrite a newer one. */
const mirrorChains = new Map<string, Promise<void>>();

function ownerOf(entry: PendingOfflineInvoice): string {
  return String(entry.userId ?? "").trim();
}

/**
 * Seal one owner's entries after every earlier seal for that owner.
 * `onSealed` runs only when the write succeeded, inside the chain.
 */
function sealOwnerQueue(
  owner: string,
  entries: PendingOfflineInvoice[],
  onSealed?: () => void,
): void {
  const snapshot = serializeQueueEntries(entries);
  const previous = mirrorChains.get(owner) ?? Promise.resolve();
  const run = previous
    .catch(() => undefined)
    .then(async () => {
      const stored = await sealQueueEntries(owner, entries);
      if (!stored) return;
      sealedSnapshots.set(owner, snapshot);
      onSealed?.();
    });
  mirrorChains.set(owner, run);
}

/** Mirror the persisted queue into the encrypted vault (best effort). */
function mirrorQueue(queue: PendingOfflineInvoice[]): void {
  if (!isQueueVaultAvailable()) return;
  const byOwner = new Map<string, PendingOfflineInvoice[]>();
  for (const entry of queue) {
    const owner = ownerOf(entry);
    if (!owner) continue;
    const list = byOwner.get(owner);
    if (list) list.push(entry);
    else byOwner.set(owner, [entry]);
  }
  for (const [owner, entries] of byOwner) sealOwnerQueue(owner, entries);
}

function readQueue(): PendingOfflineInvoice[] {
  try {
    const raw = window.localStorage.getItem(STORE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const queue = parsed as PendingOfflineInvoice[];
    // One-time scrub of entries written before credentials were stripped:
    // an approval token must not outlive the sale in plain text.
    let changed = false;
    const cleaned = queue.map((entry) => {
      const payload = stripCredentials(entry.payload);
      if (payload === entry.payload) return entry;
      changed = true;
      return { ...entry, payload };
    });
    if (changed) {
      try {
        window.localStorage.setItem(STORE_KEY, JSON.stringify(cleaned));
      } catch {
        /* read-only storage: still return the in-memory clean view */
      }
    }
    return cleaned;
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
  // Only mirror a write that actually landed: mirroring a failed write would
  // resurrect a sale the cashier is still holding in the cart.
  if (stored) mirrorQueue(queue);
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
  expectedTotal?: number,
): PendingOfflineInvoice | null {
  const owner = String(userId ?? "").trim();
  if (!idempotencyKey || !owner) return null;
  const total = Number(expectedTotal);
  const hasTotal = expectedTotal != null && Number.isFinite(total);
  const queue = readQueue();
  const existing = queue.find((entry) => entry.id === idempotencyKey);
  if (existing) {
    if (String(existing.userId ?? "") !== owner) return null;
    // Backfill the amount the customer saw on entries queued before the
    // total was captured, so replay can still detect a re-price.
    if (hasTotal && existing.expectedTotal == null) {
      existing.expectedTotal = total;
      writeQueue(queue);
    }
    return existing;
  }
  const entry: PendingOfflineInvoice = {
    id: idempotencyKey,
    version: 1,
    createdAt: new Date().toISOString(),
    userId: owner,
    // Never persist the manager-approval bearer token: this storage is
    // plain text on a shared terminal and the token expires in minutes.
    payload: stripCredentials(payload),
    ...(hasTotal ? { expectedTotal: total } : {}),
  };
  if (!writeQueue([...queue, entry])) return null;
  return entry;
}

/**
 * The cashier accepted the server's current price for a queued sale.
 *
 * The original payload is kept — it is the sale the customer saw. Only the
 * comparison baseline moves to the quoted total, and the next replay still
 * re-quotes, so a second price move is flagged again instead of slipping
 * through under the first approval.
 */
export function approveOfflineInvoiceReprice(id: string): boolean {
  const queue = readQueue();
  const entry = queue.find((item) => item.id === id);
  if (!entry?.priceReview) return false;
  entry.expectedTotal = entry.priceReview.quotedTotal;
  delete entry.priceReview;
  delete entry.lastError;
  delete entry.lastErrorAt;
  return writeQueue(queue);
}

export function discardOfflineInvoice(id: string): boolean {
  const queue = readQueue();
  const entry = queue.find((item) => item.id === id);
  const next = queue.filter((item) => item.id !== id);
  if (next.length === queue.length) return true;
  const stored = writeQueue(next);
  // The owner's last entry is gone (replayed or explicitly discarded): replace
  // the sealed mirror with an empty record so its PII does not outlive it.
  if (stored && entry) {
    const owner = ownerOf(entry);
    if (owner && !next.some((item) => ownerOf(item) === owner)) {
      sealOwnerQueue(owner, []);
    }
  }
  return stored;
}

/**
 * Merge this owner's encrypted mirror back into the live queue.
 *
 * Called once when the POS mounts after a sign-in, before replay: the logout
 * scrub may have removed the plaintext copy. Returns the number restored.
 * Never overwrites a live entry (same id) and never clears anything.
 */
export async function hydrateOfflineQueue(
  userId: string | number | null | undefined,
): Promise<number> {
  const owner = String(userId ?? "").trim();
  if (!owner || !isQueueVaultAvailable()) return 0;
  // A live entry for this owner means localStorage is authoritative already;
  // merging a possibly older mirror could only resurrect stale metadata.
  if (loadOfflineQueue(owner).length > 0) return 0;
  const sealed = await openSealedQueue<PendingOfflineInvoice>(owner);
  if (!sealed || sealed.length === 0) return 0;
  const queue = readQueue();
  const known = new Set(queue.map((entry) => entry.id));
  const restored = sealed.filter(
    (entry) =>
      entry &&
      typeof entry === "object" &&
      typeof entry.id === "string" &&
      !known.has(entry.id),
  );
  if (restored.length === 0) return 0;
  if (!writeQueue([...queue, ...restored])) return 0;
  return restored.length;
}

export interface OfflineLogoutScrub {
  /** Entries removed from localStorage because the vault held them. */
  cleared: number;
  /** Entries deliberately kept (unsent money records). */
  kept: number;
}

/**
 * Best-effort logout scrub for the offline queue (POS-13).
 *
 * Removes the replay lock always. Removes this owner's plaintext entries only
 * when the encrypted mirror is byte-identical to what is stored now; otherwise
 * they stay. Unsent invoices are money records, so this function must never
 * trade one for privacy: "kept" is the correct answer whenever unsure.
 */
export function sealOfflineQueueOnLogout(
  userId: string | number | null | undefined,
): OfflineLogoutScrub {
  const owner = String(userId ?? "").trim();
  try {
    window.localStorage.removeItem(LOCK_KEY);
  } catch {
    /* storage unavailable: nothing to scrub */
  }
  if (!owner) return { cleared: 0, kept: 0 };
  const queue = readQueue();
  const mine = queue.filter((entry) => ownerOf(entry) === owner);
  if (mine.length === 0) return { cleared: 0, kept: 0 };

  const expected = serializeQueueEntries(mine);
  if (sealedSnapshots.get(owner) !== expected) {
    // No confirmed seal in this session: seal now, then clear only if the
    // async write succeeds and the queue still matches the sealed snapshot.
    sealOwnerQueue(owner, mine, () => {
      clearSealedEntries(owner, expected);
    });
    return { cleared: 0, kept: mine.length };
  }
  const cleared = clearSealedEntries(owner, expected);
  return { cleared, kept: mine.length - cleared };
}

/** Removes an owner's entries from localStorage iff they still match. */
function clearSealedEntries(owner: string, expected: string): number {
  const queue = readQueue();
  const mine = queue.filter((entry) => ownerOf(entry) === owner);
  if (mine.length === 0 || serializeQueueEntries(mine) !== expected) return 0;
  const next = queue.filter((entry) => ownerOf(entry) !== owner);
  try {
    if (next.length === 0) window.localStorage.removeItem(STORE_KEY);
    else window.localStorage.setItem(STORE_KEY, JSON.stringify(next));
  } catch {
    return 0;
  }
  emit();
  return mine.length;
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
  /** Sales held because the server now prices them differently. */
  needsReview?: number;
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
      // A re-priced sale waits for the cashier's explicit approval: sending
      // it automatically would charge a total the customer never saw.
      if (entry.priceReview) continue;
      try {
        // Quote first: the server prices at sync time, so the catalogue may
        // have moved since the sale was parked. Comparing the quoted total
        // against the amount shown at enqueue turns a silent re-price into a
        // visible review.
        const quoteResponse = await api.post("/invoices/quote", entry.payload);
        const quotedTotal = Number(quoteResponse.data?.total_amount);
        if (entry.expectedTotal != null) {
          if (!Number.isFinite(quotedTotal)) {
            const queueNow = readQueue();
            const current = queueNow.find((item) => item.id === entry.id);
            if (current) {
              current.lastError = "تعذر التحقق من السعر قبل الإرسال";
              current.lastErrorAt = new Date().toISOString();
              writeQueue(queueNow);
            }
            result.failed += 1;
            continue;
          }
          if (Math.abs(quotedTotal - entry.expectedTotal) > 0.01) {
            const queueNow = readQueue();
            const current = queueNow.find((item) => item.id === entry.id);
            if (current) {
              current.priceReview = {
                expectedTotal: entry.expectedTotal,
                quotedTotal,
                quotedAt: new Date().toISOString(),
              };
              writeQueue(queueNow);
            }
            result.needsReview = (result.needsReview ?? 0) + 1;
            continue;
          }
        }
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
