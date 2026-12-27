import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthTokens } from "@/lib/auth/electronTokenStore";

/**
 * The secure store is an IPC boundary plus a synchronous memory cache. These
 * tests pin the parts that decide whether a session survives: the one-time
 * migration out of localStorage, the fallback when the bridge is missing or
 * broken, and that a working bridge never sees a token written to
 * localStorage again.
 *
 * The module keeps state (memory + loaded flag), so every test gets a fresh
 * instance via `vi.resetModules()` and a dynamic import.
 */

type Store = typeof import("@/lib/auth/electronTokenStore");

interface Bridge {
  get: ReturnType<typeof vi.fn>;
  set: ReturnType<typeof vi.fn>;
  clear: ReturnType<typeof vi.fn>;
}

function createBridge(initial: AuthTokens | null = null): Bridge {
  let stored: AuthTokens | null = initial;
  return {
    get: vi.fn(async () => stored),
    set: vi.fn(async (tokens: AuthTokens) => {
      stored = tokens;
      return { ok: true };
    }),
    clear: vi.fn(async () => {
      stored = null;
      return { ok: true };
    }),
  };
}

function installBridge(bridge: Bridge | Record<string, unknown>): void {
  window.electronAPI = { secureTokenStore: bridge } as Window["electronAPI"];
}

/**
 * setup.ts replaces the global localStorage with spy stubs, which neither
 * remembers writes nor feeds reads. These tests need real storage semantics,
 * so each one installs its own in-memory implementation.
 */
function createMemoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key: string) => data.get(key) ?? null,
    key: (index: number) => Array.from(data.keys())[index] ?? null,
    removeItem: (key: string) => {
      data.delete(key);
    },
    setItem: (key: string, value: string) => {
      data.set(key, String(value));
    },
  };
}

function seedLegacyStorage(access = "legacy-access", refresh = "legacy-refresh"): void {
  window.localStorage.setItem("token", access);
  window.localStorage.setItem("refresh_token", refresh);
}

async function loadStore(): Promise<Store> {
  return import("@/lib/auth/electronTokenStore");
}

beforeEach(() => {
  vi.resetModules();
  Object.defineProperty(window, "localStorage", {
    configurable: true,
    writable: true,
    value: createMemoryStorage(),
  });
  delete window.electronAPI;
});

afterEach(() => {
  delete window.electronAPI;
  window.localStorage.clear();
  vi.restoreAllMocks();
});

describe("loadElectronTokens", () => {
  it("migrates a legacy localStorage session into the bridge and deletes it", async () => {
    seedLegacyStorage();
    const bridge = createBridge(null);
    installBridge(bridge);

    const store = await loadStore();
    await store.loadElectronTokens();

    expect(bridge.set).toHaveBeenCalledWith({
      accessToken: "legacy-access",
      refreshToken: "legacy-refresh",
    });
    expect(window.localStorage.getItem("token")).toBeNull();
    expect(window.localStorage.getItem("refresh_token")).toBeNull();
    expect(store.getAccessToken()).toBe("legacy-access");
    expect(store.getRefreshToken()).toBe("legacy-refresh");
  });

  it("prefers an existing secure session and removes a stale plaintext copy", async () => {
    seedLegacyStorage();
    const bridge = createBridge({ accessToken: "secure-access", refreshToken: "secure-refresh" });
    installBridge(bridge);

    const store = await loadStore();
    await store.loadElectronTokens();

    expect(bridge.set).not.toHaveBeenCalled();
    expect(store.getAccessToken()).toBe("secure-access");
    expect(window.localStorage.getItem("token")).toBeNull();
  });

  it("keeps localStorage as fallback when no bridge is exposed", async () => {
    seedLegacyStorage();

    const store = await loadStore();
    await store.loadElectronTokens();

    expect(store.getAccessToken()).toBe("legacy-access");
    expect(store.getRefreshToken()).toBe("legacy-refresh");
    expect(window.localStorage.getItem("token")).toBe("legacy-access");
  });

  it("does not lose the session when the bridge throws", async () => {
    seedLegacyStorage();
    const failing: Bridge = {
      get: vi.fn(async () => {
        throw new Error("ipc unavailable");
      }),
      set: vi.fn(async () => {
        throw new Error("ipc unavailable");
      }),
      clear: vi.fn(async () => {
        throw new Error("ipc unavailable");
      }),
    };
    installBridge(failing);

    const store = await loadStore();
    await expect(store.loadElectronTokens()).resolves.toBeUndefined();

    // The write failed, so the legacy values must stay usable.
    expect(window.localStorage.getItem("token")).toBe("legacy-access");
    expect(store.getAccessToken()).toBe("legacy-access");

    // The bridge can recover later without the app having crashed.
    failing.set.mockImplementation(async () => ({ ok: true }));
    store.saveTokens({ accessToken: "new-access", refreshToken: "new-refresh" });
    await Promise.resolve();
    expect(failing.set).toHaveBeenCalledWith({
      accessToken: "new-access",
      refreshToken: "new-refresh",
    });
    expect(store.getAccessToken()).toBe("new-access");
  });

  it("keeps legacy values when the main process reports the keychain is unavailable", async () => {
    seedLegacyStorage();
    const bridge = createBridge(null);
    bridge.set.mockImplementation(async () => ({ ok: false, reason: "unavailable" }));
    installBridge(bridge);

    const store = await loadStore();
    await store.loadElectronTokens();

    expect(window.localStorage.getItem("token")).toBe("legacy-access");
    expect(store.getAccessToken()).toBe("legacy-access");
  });
});

describe("saveTokens / clearTokens", () => {
  it("saves, reads and clears through the bridge without touching localStorage", async () => {
    const bridge = createBridge(null);
    installBridge(bridge);

    const store = await loadStore();
    await store.loadElectronTokens();

    store.saveTokens({ accessToken: "access-1", refreshToken: "refresh-1" });
    await Promise.resolve();

    expect(bridge.set).toHaveBeenCalledWith({
      accessToken: "access-1",
      refreshToken: "refresh-1",
    });
    expect(store.getAccessToken()).toBe("access-1");
    expect(store.getRefreshToken()).toBe("refresh-1");
    expect(window.localStorage.getItem("token")).toBeNull();
    expect(window.localStorage.getItem("refresh_token")).toBeNull();

    store.clearTokens();
    await Promise.resolve();

    expect(bridge.clear).toHaveBeenCalled();
    expect(store.getAccessToken()).toBeNull();
    expect(store.getRefreshToken()).toBeNull();
  });

  it("falls back to localStorage when the bridge is absent", async () => {
    const store = await loadStore();
    await store.loadElectronTokens();

    store.saveTokens({ accessToken: "fallback-access", refreshToken: "fallback-refresh" });

    expect(window.localStorage.getItem("token")).toBe("fallback-access");
    expect(window.localStorage.getItem("refresh_token")).toBe("fallback-refresh");
    expect(store.getAccessToken()).toBe("fallback-access");

    store.clearTokens();
    expect(window.localStorage.getItem("token")).toBeNull();
    expect(window.localStorage.getItem("refresh_token")).toBeNull();
  });

  it("never writes tokens to localStorage after a successful migration", async () => {
    seedLegacyStorage();
    const bridge = createBridge(null);
    installBridge(bridge);

    const store = await loadStore();
    await store.loadElectronTokens();

    store.saveTokens({ accessToken: "rotated-access", refreshToken: "rotated-refresh" });
    await Promise.resolve();

    expect(window.localStorage.getItem("token")).toBeNull();
    expect(window.localStorage.getItem("refresh_token")).toBeNull();
    expect(bridge.set).toHaveBeenLastCalledWith({
      accessToken: "rotated-access",
      refreshToken: "rotated-refresh",
    });
  });
});
