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
  approveOfflineInvoiceReprice,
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

  it("never persists manager-approval tokens (POS-13)", () => {
    const payloadWithToken = {
      ...PAYLOAD,
      approval_token: "approval-secret",
      meta: { approvalToken: "nested-secret", keep: "yes" },
    };
    enqueueOfflineInvoice(payloadWithToken, "key-token", "user-1");

    const stored = loadOfflineQueue("user-1")[0].payload as Record<string, any>;
    expect(stored.approval_token).toBeUndefined();
    expect(stored.meta.approvalToken).toBeUndefined();
    expect(stored.meta.keep).toBe("yes");
    // The rest of the sale is intact, so replay still has what it needs.
    expect(stored.payment_method).toBe("cash");
  });

  it("scrubs tokens from entries written before the guard existed", () => {
    window.localStorage.setItem(
      KEYS.store,
      JSON.stringify([
        {
          id: "legacy-key",
          version: 1,
          createdAt: new Date().toISOString(),
          userId: "user-1",
          payload: { ...PAYLOAD, approval_token: "legacy-secret" },
        },
      ]),
    );

    const loaded = loadOfflineQueue("user-1");
    expect((loaded[0].payload as Record<string, unknown>).approval_token).toBeUndefined();
    expect(window.localStorage.getItem(KEYS.store)).not.toContain("legacy-secret");
  });

  it("captures the total shown to the customer and backfills legacy entries", () => {
    const entry = enqueueOfflineInvoice(PAYLOAD, "key-total", "user-1", 250);
    expect(entry?.expectedTotal).toBe(250);

    // An entry queued before totals were captured gets the baseline on the
    // next submit under the same key, so replay can still flag a re-price.
    enqueueOfflineInvoice(PAYLOAD, "key-legacy", "user-1");
    enqueueOfflineInvoice(PAYLOAD, "key-legacy", "user-1", 80);
    expect(
      loadOfflineQueue().find((item) => item.id === "key-legacy")?.expectedTotal,
    ).toBe(80);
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

  it("quotes first, then sends the queued payload under its captured key", async () => {
    enqueueOfflineInvoice(PAYLOAD, "key-a", "user-1", 100);

    postMock
      .mockResolvedValueOnce({ data: { total_amount: 100 } })
      .mockResolvedValueOnce({ data: { item: { invoice_no: "X-1" } } });
    const result = await replayOfflineQueue("user-1");

    expect(result.sent).toBe(1);
    expect(result.stillPending).toBe(0);
    expect(postMock).toHaveBeenNthCalledWith(1, "/invoices/quote", PAYLOAD);
    expect(postMock).toHaveBeenNthCalledWith(2, "/invoices/manual", PAYLOAD, {
      headers: { "Idempotency-Key": "key-a" },
    });
    expect(loadOfflineQueue()).toHaveLength(0);
  });

  it("holds a sale whose price changed instead of charging it silently", async () => {
    enqueueOfflineInvoice(PAYLOAD, "key-price", "user-1", 100);

    postMock.mockResolvedValueOnce({ data: { total_amount: 130 } });
    const result = await replayOfflineQueue("user-1");

    expect(result.sent).toBe(0);
    expect(result.needsReview).toBe(1);
    expect(postMock).toHaveBeenCalledTimes(1);
    const kept = loadOfflineQueue()[0];
    expect(kept.id).toBe("key-price");
    expect(kept.priceReview).toMatchObject({
      expectedTotal: 100,
      quotedTotal: 130,
    });

    // While the review is pending a second replay must not send it either.
    await replayOfflineQueue("user-1");
    expect(postMock).toHaveBeenCalledTimes(1);
  });

  it("sends at the new price only after the cashier approves the re-price", async () => {
    enqueueOfflineInvoice(PAYLOAD, "key-approve", "user-1", 100);
    postMock.mockResolvedValueOnce({ data: { total_amount: 130 } });
    await replayOfflineQueue("user-1");

    expect(approveOfflineInvoiceReprice("key-approve")).toBe(true);
    const approved = loadOfflineQueue()[0];
    expect(approved.expectedTotal).toBe(130);
    expect(approved.priceReview).toBeUndefined();

    postMock
      .mockResolvedValueOnce({ data: { total_amount: 130 } })
      .mockResolvedValueOnce({ data: { item: { invoice_no: "X-2" } } });
    const result = await replayOfflineQueue("user-1");

    expect(result.sent).toBe(1);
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

    postMock
      .mockResolvedValueOnce({ data: { total_amount: 100 } })
      .mockRejectedValueOnce(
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
