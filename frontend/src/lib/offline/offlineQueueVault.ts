/**
 * Encrypted at-rest mirror for the POS offline invoice queue (POS-13).
 *
 * The queue itself must stay in localStorage: its API is synchronous and the
 * checkout path decides synchronously whether the sale was captured before it
 * clears the cart. localStorage is plain text on a shared terminal, though, so
 * this module keeps an encrypted mirror of every owner's queue in IndexedDB:
 *
 * - The AES-GCM key is generated as a NON-EXTRACTABLE CryptoKey and lives in
 *   IndexedDB too. A script on the origin can still ask the browser to use it
 *   (XSS is XSS), but the raw PII is no longer readable by opening devtools or
 *   copying storage files off the machine, which is the shared-terminal threat
 *   the audit describes.
 * - The mirror is written after every queue write. On logout the plaintext
 *   localStorage copy is removed only when it is byte-identical to the sealed
 *   mirror, so a stale seal can never lose a money record.
 * - On the next sign-in the mirror is decrypted and merged back before replay,
 *   so restart/replay keeps working. If anything fails (no IndexedDB, no
 *   WebCrypto, quota, an aborted logout navigation) the plaintext queue stays
 *   untouched: failure is always "no scrub", never "lost sale".
 */

export interface SealedQueueRecord {
  /** Base64 AES-GCM IV. */
  iv: string;
  /** Base64 AES-GCM ciphertext (includes the auth tag). */
  ciphertext: string;
  /** Ids of the sealed entries, for cheap diagnostics. */
  ids: string[];
  savedAt: string;
}

/** Storage primitives the vault needs; IndexedDB in the app, memory in tests. */
export interface QueueVaultBackend {
  getKey(): Promise<CryptoKey | null>;
  putKey(key: CryptoKey): Promise<void>;
  get(owner: string): Promise<SealedQueueRecord | null>;
  put(owner: string, record: SealedQueueRecord): Promise<void>;
  delete(owner: string): Promise<void>;
}

const DB_NAME = "salonpos.offline.vault";
const DB_VERSION = 1;
const KEY_STORE = "keys";
const QUEUE_STORE = "invoiceQueue";
const KEY_ID = "invoiceQueueKey";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function hasWebCrypto(): boolean {
  return Boolean(
    typeof globalThis.crypto !== "undefined" && globalThis.crypto.subtle,
  );
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  const attempt = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(KEY_STORE)) db.createObjectStore(KEY_STORE);
      if (!db.objectStoreNames.contains(QUEUE_STORE)) db.createObjectStore(QUEUE_STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  // A failed open (private mode, blocked upgrade) must be retried next time,
  // not cached as a permanently rejected promise.
  dbPromise = attempt.catch((error) => {
    dbPromise = null;
    throw error;
  });
  return dbPromise;
}

async function idbGet<T>(store: string, key: string): Promise<T | null> {
  const db = await openDb();
  const tx = db.transaction(store, "readonly");
  const value = await requestToPromise<T | undefined>(
    tx.objectStore(store).get(key) as IDBRequest<T | undefined>,
  );
  return value ?? null;
}

async function idbPut(store: string, key: string, value: unknown): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(store, "readwrite");
  tx.objectStore(store).put(value, key);
  await transactionDone(tx);
}

async function idbDelete(store: string, key: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(store, "readwrite");
  tx.objectStore(store).delete(key);
  await transactionDone(tx);
}

const indexedDbBackend: QueueVaultBackend = {
  getKey: () => idbGet<CryptoKey>(KEY_STORE, KEY_ID),
  putKey: (key) => idbPut(KEY_STORE, KEY_ID, key),
  get: (owner) => idbGet<SealedQueueRecord>(QUEUE_STORE, owner),
  put: (owner, record) => idbPut(QUEUE_STORE, owner, record),
  delete: (owner) => idbDelete(QUEUE_STORE, owner),
};

let backendOverride: QueueVaultBackend | null | undefined;

/**
 * Test seam: swap the storage backend. `null` forces "vault unavailable".
 * Production code never calls this.
 */
export function __setQueueVaultBackendForTests(
  backend: QueueVaultBackend | null,
): void {
  backendOverride = backend;
}

export function queueVaultBackend(): QueueVaultBackend | null {
  if (backendOverride !== undefined) return backendOverride;
  if (typeof indexedDB === "undefined") return null;
  return indexedDbBackend;
}

export function isQueueVaultAvailable(): boolean {
  return hasWebCrypto() && queueVaultBackend() !== null;
}

async function getOrCreateKey(
  backend: QueueVaultBackend,
): Promise<CryptoKey | null> {
  const existing = await backend.getKey();
  if (existing) return existing;
  const key = await globalThis.crypto.subtle.generateKey(
    { name: "AES-GCM", length: 256 },
    false, // non-extractable: the raw key never reaches JS or storage
    ["encrypt", "decrypt"],
  );
  await backend.putKey(key);
  return key;
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function fromBase64(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Serialises entries exactly as sealed; callers compare before scrubbing. */
export function serializeQueueEntries(entries: unknown[]): string {
  return JSON.stringify(entries);
}

/** Encrypts and stores one owner's queue. False when nothing was stored. */
export async function sealQueueEntries<T extends { id: string }>(
  owner: string,
  entries: T[],
  backend: QueueVaultBackend | null = queueVaultBackend(),
): Promise<boolean> {
  if (!owner || !backend || !hasWebCrypto()) return false;
  try {
    const key = await getOrCreateKey(backend);
    if (!key) return false;
    const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
    const plaintext = encoder.encode(serializeQueueEntries(entries));
    const ciphertext = await globalThis.crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      key,
      plaintext,
    );
    await backend.put(owner, {
      iv: toBase64(iv),
      ciphertext: toBase64(new Uint8Array(ciphertext)),
      ids: entries.map((entry) => entry.id),
      savedAt: new Date().toISOString(),
    });
    return true;
  } catch {
    return false;
  }
}

/** Decrypts one owner's sealed queue; null when absent or unreadable. */
export async function openSealedQueue<T>(
  owner: string,
  backend: QueueVaultBackend | null = queueVaultBackend(),
): Promise<T[] | null> {
  if (!owner || !backend || !hasWebCrypto()) return null;
  try {
    const record = await backend.get(owner);
    if (!record) return null;
    const key = await backend.getKey();
    if (!key) return null;
    const plaintext = await globalThis.crypto.subtle.decrypt(
      { name: "AES-GCM", iv: fromBase64(record.iv) },
      key,
      fromBase64(record.ciphertext),
    );
    return JSON.parse(decoder.decode(plaintext)) as T[];
  } catch {
    return null;
  }
}
