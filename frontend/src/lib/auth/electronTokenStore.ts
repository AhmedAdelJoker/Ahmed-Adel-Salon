/**
 * Token storage for the Electron shell running on `file://`.
 *
 * On `file://` the page has an opaque origin, so the httpOnly session cookies
 * the web build relies on do not survive. The desktop shell therefore
 * authenticates with Bearer tokens -- but storing them in localStorage left
 * the JWTs in plaintext on disk, readable by anything running as the user.
 *
 * This module moves them into the main process, where Electron's
 * `safeStorage` encrypts them with the OS keychain (DPAPI on Windows), and
 * keeps a synchronous in-memory copy so the axios interceptor can read the
 * access token without awaiting IPC on every request.
 *
 * localStorage is kept for two narrow purposes only:
 * - one-time migration: a token written by an older build is moved into the
 *   secure store and deleted from localStorage;
 * - fallback: if the preload bridge is missing (older shell) or the secure
 *   write fails, the legacy values stay where they are so the user is not
 *   signed out by an upgrade.
 */

export interface AuthTokens {
  accessToken: string | null;
  refreshToken: string | null;
}

/** The subset of the preload bridge this module needs. */
export interface SecureTokenStoreBridge {
  get: () => Promise<AuthTokens | null>;
  set: (tokens: AuthTokens) => Promise<unknown>;
  clear: () => Promise<unknown>;
}

/**
 * Shape of `window.electronAPI` as declared for the renderer. Only the fields
 * the renderer relies on are typed; other preload members are reached through
 * explicit casts at their call sites.
 */
export interface ElectronAPI {
  isElectron?: boolean;
  secureTokenStore?: SecureTokenStoreBridge;
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}

const LEGACY_ACCESS_KEY = "token";
const LEGACY_REFRESH_KEY = "refresh_token";

const EMPTY_TOKENS: AuthTokens = { accessToken: null, refreshToken: null };

let memory: AuthTokens = { ...EMPTY_TOKENS };
let loaded = false;
let loadPromise: Promise<void> | null = null;

function storage(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

function readLegacyTokens(): AuthTokens {
  const store = storage();
  if (!store) return { ...EMPTY_TOKENS };
  try {
    return {
      accessToken: store.getItem(LEGACY_ACCESS_KEY),
      refreshToken: store.getItem(LEGACY_REFRESH_KEY),
    };
  } catch {
    return { ...EMPTY_TOKENS };
  }
}

function clearLegacyTokens(): void {
  const store = storage();
  if (!store) return;
  try {
    store.removeItem(LEGACY_ACCESS_KEY);
    store.removeItem(LEGACY_REFRESH_KEY);
  } catch {
    // A storage partition that refuses writes cannot be helped here; the
    // secure store is still the source of truth.
  }
}

function hasAnyToken(tokens: AuthTokens | null): tokens is AuthTokens {
  return tokens !== null && Boolean(tokens.accessToken || tokens.refreshToken);
}

/** Keeps only the two known string fields; anything else is dropped. */
function toTokens(raw: unknown): AuthTokens | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as { accessToken?: unknown; refreshToken?: unknown };
  const accessToken =
    typeof value.accessToken === "string" ? value.accessToken : null;
  const refreshToken =
    typeof value.refreshToken === "string" ? value.refreshToken : null;
  if (!accessToken && !refreshToken) return null;
  return { accessToken, refreshToken };
}

function bridge(): SecureTokenStoreBridge | null {
  try {
    return window.electronAPI?.secureTokenStore ?? null;
  } catch {
    return null;
  }
}

/** Resolves true when the main process confirmed the write. */
async function writeToBridge(
  target: SecureTokenStoreBridge,
  tokens: AuthTokens,
): Promise<boolean> {
  try {
    const result = await target.set(tokens);
    // The main process answers { ok: false, reason } when the OS keychain is
    // unavailable or the payload was rejected; anything else means stored.
    if (
      result &&
      typeof result === "object" &&
      (result as { ok?: unknown }).ok === false
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function loadOnce(): Promise<void> {
  const legacy = readLegacyTokens();
  const secure = bridge();

  if (!secure) {
    // Older Electron shell or a preload that failed: localStorage stays the
    // transport, exactly as before this module existed.
    memory = legacy;
    loaded = true;
    return;
  }

  let stored: AuthTokens | null = null;
  try {
    stored = toTokens(await secure.get());
  } catch {
    stored = null;
  }

  if (hasAnyToken(stored)) {
    memory = stored;
    // A plaintext copy is stale by definition once the secure store holds the
    // session -- and this change exists precisely to remove it from disk.
    clearLegacyTokens();
    loaded = true;
    return;
  }

  if (hasAnyToken(legacy)) {
    // One-time migration of the session written by an older build.
    const migrated = await writeToBridge(secure, legacy);
    if (migrated) {
      clearLegacyTokens();
    }
    // A failed write keeps the legacy values untouched: the user stays signed
    // in and the next launch retries the migration.
    memory = legacy;
    loaded = true;
    return;
  }

  memory = { ...EMPTY_TOKENS };
  loaded = true;
}

/**
 * Loads the session once: secure store first, migrating an old localStorage
 * token into it when possible. Never rejects; a broken bridge degrades to the
 * localStorage fallback.
 */
export function loadElectronTokens(): Promise<void> {
  if (loaded) return Promise.resolve();
  if (!loadPromise) {
    loadPromise = loadOnce().finally(() => {
      loadPromise = null;
    });
  }
  return loadPromise;
}

/**
 * Synchronous access-token read for the axios request interceptor.
 *
 * Before the async load settles, localStorage is the only synchronous source
 * and mirrors the pre-migration state. After it, memory is authoritative.
 */
export function getAccessToken(): string | null {
  return loaded ? memory.accessToken : readLegacyTokens().accessToken;
}

export function getRefreshToken(): string | null {
  return loaded ? memory.refreshToken : readLegacyTokens().refreshToken;
}

/**
 * Writes the session to memory immediately, then persists it.
 *
 * The IPC write is fire-and-forget: a UI action must not wait on disk, and a
 * failed write is swallowed (the in-memory copy keeps the session alive until
 * restart). localStorage is written only when no bridge exists -- a failed
 * secure write must not silently downgrade the token to plaintext.
 */
export function saveTokens(tokens: AuthTokens): void {
  memory = {
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
  };
  loaded = true;

  const secure = bridge();
  if (secure) {
    void writeToBridge(secure, memory);
    return;
  }

  const store = storage();
  if (!store) return;
  try {
    if (memory.accessToken) store.setItem(LEGACY_ACCESS_KEY, memory.accessToken);
    else store.removeItem(LEGACY_ACCESS_KEY);
    if (memory.refreshToken) store.setItem(LEGACY_REFRESH_KEY, memory.refreshToken);
    else store.removeItem(LEGACY_REFRESH_KEY);
  } catch {
    // Storage unavailable: the in-memory copy still serves this session.
  }
}

/** Drops the session from memory, the secure store and any legacy leftovers. */
export function clearTokens(): void {
  memory = { ...EMPTY_TOKENS };
  loaded = true;

  const secure = bridge();
  if (secure) {
    try {
      void Promise.resolve(secure.clear()).catch(() => undefined);
    } catch {
      // The bridge failed; local state is already cleared.
    }
  }
  clearLegacyTokens();
}
