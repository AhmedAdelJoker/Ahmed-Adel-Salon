/**
 * Money-safety contract for the offline invoice queue.
 *
 * Every scenario here maps to a real salon failure: LAN down mid-sale, a
 * response lost after the server committed (timeout), the service worker's
 * offline 503 body, a validation rejection that replay can never fix, and the
 * cross-tab replay lock.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/services/api", () => ({
  default: { post: vi.fn() },
}));

import api from "@/services/api";
import {
  discardOfflineInvoice,
  enqueueOfflineInvoice,
  isRecoverableNetworkError,
  loadOfflineQueue,
  pendingOfflineInvoiceCount,
  replayOfflineQueue,
} from "@/lib/offline/invoiceQueue";

const postMock = vi.mocked(api.post);

/**
 * The global test setup replaces localStorage with no-op spies; the queue
 * needs real persistence semantics, so swap in an in-memory Storage for this
 * file only (localStorage in jsdom is non-writable-by-assignment, hence the
 * silent arithmetic-free Map wrapper).
 */
const memory = new Map<string, string>();
const memoryStorage: Storage = {
  get length() {
    return memory.size;
  },
  key: (index: number) => Array.from(memory.keys())[index] ?? null,
  getItem: (name: string) => (memory.has(name) ? (memory.get(name) as string) : null),
  setItem: (name: string, value: string) => {
    memory.set(name, String(value));
  },
  removeItem: (name: string) => {
    memory.delete(name);
  },
  clear: () => {
    memory.clear();
  },
};
vi.stubGlobal("localStorage", memoryStorage);
(window as unknown as { localStorage: Storage }).localStorage = memoryStorage;

const KEYS = {
  store: "pos.offlineInvoiceQueue.v1",
  lock: "pos.offlineInvoiceQueue.replayLock",
};

function clearStorages() {
  window.localStorage.clear();
  postMock.mockReset();
}

const PAYLOAD = {
  customer_id: null,
  payment_method: "cash",
  items: [{ item_type: "service", service_id: 1, unit_price: 100 }],
};

describe("isRecoverableNetworkError", () => {
  it("requires a response unless the browser itself is offline", () => {
    expect(isRecoverableNetworkError(undefined)).toBe(false);

    const noResponse = Object.assign(new Error("Network Error"), { response: undefined });
    expect(isRecoverableNetworkError(noResponse)).toBe(true);
  });

  it("treats the service worker's offline signature as queueable", () => {
    const offline = Object.assign(new Error("Request failed"), {
      response: { status: 503, data: { detail: "Offline" } },
    });
    expect(isRecoverableNetworkError(offline)).toBe(true);
  });

  it("keeps real server decisions out of the queue", () => {
    const validation = Object.assign(new Error("Request failed"), {
      response: { status: 400, data: { detail: "حدد خبير لكل بند" } },
    });
    const forbidden = Object.assign(new Error("Request failed"), {
      response: { status: 403, data: { detail: "يتطلب اعتماد مدير" } },
    });
    const maintenance = Object.assign(new Error("Request failed"), {
      response: { status: 503, data: { detail: "مهمة صيانة" } },
    });
    expect(isRecoverableNetworkError(validation)).toBe(false);
    expect(isRecoverableNetworkError(forbidden)).toBe(false);
    expect(isRecoverableNetworkError(maintenance)).toBe(false);
  });

  it("queues transient 5xx", () => {
    const boom = Object.assign(new Error("Request failed"), {
      response: { status: 502, data: { detail: "Bad Gateway" } },
    });
    expect(isRecoverableNetworkError(boom)).toBe(true);
  });
});

describe("enqueueOfflineInvoice", () => {
  beforeEach(clearStorages);

  it("stores the payload with the idempotency key it will retry under", () => {
    const entry = enqueueOfflineInvoice(PAYLOAD, "key-1", "user-1");

    expect(entry?.id).toBe("key-1");
    expect(entry?.userId).toBe("user-1");
    expect(loadOfflineQueue("user-1")).toHaveLength(1);
    expect(loadOfflineQueue("user-1")[0].payload).toEqual(PAYLOAD);
    expect(loadOfflineQueue("user-1")[0].createdAt).toBeTruthy();
  });

  it("never duplicates the same idempotency key", () => {
    enqueueOfflineInvoice(PAYLOAD, "key-1", "user-1");
    const again = enqueueOfflineInvoice(PAYLOAD, "key-1", "user-1");

    expect(again?.id).toBe("key-1");
    expect(loadOfflineQueue()).toHaveLength(1);
  });

  it("refuses empty keys or a missing owner", () => {
    expect(enqueueOfflineInvoice(PAYLOAD, "", "user-1")).toBeNull();
    expect(enqueueOfflineInvoice(PAYLOAD, "key-1", "")).toBeNull();
    expect(pendingOfflineInvoiceCount()).toBe(0);
  });

  it("does not hand another user's entry to a new cashier", () => {
    enqueueOfflineInvoice(PAYLOAD, "key-1", "user-1");

    expect(loadOfflineQueue("user-2")).toHaveLength(0);
    expect(pendingOfflineInvoiceCount("user-2")).toBe(0);
    // Legacy entries written before the owner field existed stay visible in
    // the unfiltered view but are never attributed to a user.
    expect(loadOfflineQueue("user-1")).toHaveLength(1);
  });

  it("reports storage failure instead of pretending the sale is queued", () => {
    const spy = vi
      .spyOn(window.localStorage, "setItem")
      .mockImplementationOnce(() => {
        throw new Error("QuotaExceededError");
      });

    const entry = enqueueOfflineInvoice(PAYLOAD, "key-quota", "user-1");
    spy.mockRestore();

    expect(entry).toBeNull();
    expect(loadOfflineQueue("user-1")).toHaveLength(0);
  });

  it("discard removes exactly one entry", () => {
    enqueueOfflineInvoice(PAYLOAD, "key-a", "user-1");
    enqueueOfflineInvoice(PAYLOAD, "key-b", "user-1");
    discardOfflineInvoice("key-a");

    expect(loadOfflineQueue().map((entry) => entry.id)).toEqual(["key-b"]);
  });
});

describe("replayOfflineQueue", () => {
  beforeEach(clearStorages);

  it("sends the queued payload under its captured key and clears it on success", async () => {
    enqueueOfflineInvoice(PAYLOAD, "key-a", "user-1");

    postMock.mockResolvedValueOnce({ data: { item: { invoice_no: "X-1" } } });
    const result = await replayOfflineQueue("user-1");

    expect(result.sent).toBe(1);
    expect(result.stillPending).toBe(0);
    expect(postMock).toHaveBeenCalledWith("/invoices/manual", PAYLOAD, {
      headers: { "Idempotency-Key": "key-a" },
    });
    expect(loadOfflineQueue()).toHaveLength(0);
  });

  it("never replays a sale queued by another user", async () => {
    enqueueOfflineInvoice(PAYLOAD, "key-other", "user-1");

    const result = await replayOfflineQueue("user-2");

    expect(postMock).not.toHaveBeenCalled();
    expect(result.sent).toBe(0);
    expect(result.stillPending).toBe(0);
    expect(loadOfflineQueue("user-1")).toHaveLength(1);
    expect(loadOfflineQueue("user-2")).toHaveLength(0);
  });

  it("keeps a rejected invoice with the server's detail instead of deleting money", async () => {
    enqueueOfflineInvoice(PAYLOAD, "key-b", "user-1");

    postMock.mockRejectedValueOnce(
      Object.assign(new Error("Request failed"), {
        response: { status: 400, data: { detail: "لا يوجد مخزون كافي" } },
      }),
    );
    const result = await replayOfflineQueue("user-1");

    expect(result.failed).toBe(1);
    expect(result.stillPending).toBe(1);
    const kept = loadOfflineQueue()[0];
    expect(kept.id).toBe("key-b");
    expect(kept.lastError).toBe("لا يوجد مخزون كافي");
    expect(kept.lastErrorAt).toBeTruthy();
  });

  it("stops and keeps the rest when the network dies mid-replay", async () => {
    enqueueOfflineInvoice(PAYLOAD, "key-first", "user-1");
    enqueueOfflineInvoice(PAYLOAD, "key-second", "user-1");

    postMock.mockRejectedValueOnce(new Error("Network Error"));
    const result = await replayOfflineQueue("user-1");

    expect(result.wentOffline).toBe(true);
    expect(result.sent).toBe(0);
    expect(postMock).toHaveBeenCalledTimes(1);
    expect(loadOfflineQueue().map((entry) => entry.id)).toEqual(["key-first", "key-second"]);
  });

  it("respects the cross-tab replay lock", async () => {
    window.localStorage.setItem(KEYS.lock, String(Date.now()));
    enqueueOfflineInvoice(PAYLOAD, "key-locked", "user-1");

    const result = await replayOfflineQueue("user-1");

    expect(result.sent).toBe(0);
    expect(result.stillPending).toBe(1);
    expect(postMock).not.toHaveBeenCalled();
    expect(loadOfflineQueue()).toHaveLength(1);
  });
});
