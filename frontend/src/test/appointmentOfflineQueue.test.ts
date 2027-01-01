/**
 * Offline appointment queue contract (S4): booking changes made while the
 * server is unreachable are captured locally and replayed safely — PATCHes
 * re-apply verbatim, CREATEs collapse onto an already-landed original
 * instead of double-booking, and server rejections are kept with their
 * message for the cashier instead of vanishing.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/services/api", () => ({
  default: { post: vi.fn(), patch: vi.fn(), get: vi.fn() },
}));

import api from "@/services/api";
import {
  discardOfflineAppointment,
  enqueueOfflineAppointment,
  loadOfflineAppointmentQueue,
  pendingOfflineAppointmentCount,
  replayOfflineAppointments,
} from "@/lib/offline/appointmentQueue";

const postMock = vi.mocked(api.post);
const patchMock = vi.mocked(api.patch);
const getMock = vi.mocked(api.get);

/** Same in-memory Storage swap as offlineInvoiceQueue.test.ts. */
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

const CREATE_PAYLOAD = {
  customer_id: 42,
  barber_id: 7,
  appointment_date: "2030-03-14",
  appointment_time: "10:00",
  services: [{ service_id: 3, quantity: 1 }],
};

function clearStorages() {
  window.localStorage.clear();
  postMock.mockReset();
  patchMock.mockReset();
  getMock.mockReset();
}

describe("enqueueOfflineAppointment", () => {
  beforeEach(clearStorages);

  it("stores mutations scoped to their owner", () => {
    const entry = enqueueOfflineAppointment(
      { kind: "patch", url: "/appointments/9/status", body: { status: "waiting" } },
      "user-1",
    );
    expect(entry?.userId).toBe("user-1");
    expect(pendingOfflineAppointmentCount("user-1")).toBe(1);
    expect(pendingOfflineAppointmentCount("user-2")).toBe(0);
    expect(loadOfflineAppointmentQueue("user-1")).toHaveLength(1);
  });

  it("refuses to queue without a signed-in owner", () => {
    expect(
      enqueueOfflineAppointment(
        { kind: "patch", url: "/appointments/9/status", body: { status: "waiting" } },
        null,
      ),
    ).toBeNull();
    expect(pendingOfflineAppointmentCount()).toBe(0);
  });

  it("discard removes exactly one entry", () => {
    const a = enqueueOfflineAppointment(
      { kind: "patch", url: "/appointments/1/status", body: { status: "waiting" } },
      "user-1",
    );
    enqueueOfflineAppointment(
      { kind: "patch", url: "/appointments/2/status", body: { status: "waiting" } },
      "user-1",
    );
    expect(discardOfflineAppointment(a!.id)).toBe(true);
    expect(pendingOfflineAppointmentCount("user-1")).toBe(1);
  });
});

describe("replayOfflineAppointments", () => {
  beforeEach(clearStorages);

  it("replays a PATCH verbatim and drops the entry", async () => {
    enqueueOfflineAppointment(
      { kind: "patch", url: "/appointments/9/status", body: { status: "waiting" } },
      "user-1",
    );
    patchMock.mockResolvedValue({ data: {} } as never);

    const result = await replayOfflineAppointments("user-1");

    expect(patchMock).toHaveBeenCalledWith("/appointments/9/status", {
      status: "waiting",
    });
    expect(result).toMatchObject({ sent: 1, failed: 0, stillPending: 0 });
  });

  it("collapses a CREATE onto the original when it already landed", async () => {
    enqueueOfflineAppointment({ kind: "create", payload: CREATE_PAYLOAD }, "user-1");
    getMock
      .mockResolvedValueOnce({
        data: { has_duplicate: true, appointment_time: "10:00", appointment_id: 77 },
      } as never)
      // The probe only points at a same-day chair; the row itself must match
      // our barber and services before the queued create is dropped.
      .mockResolvedValueOnce({
        data: {
          id: 77,
          barber_id: 7,
          services: [{ service_id: 3, quantity: 1 }],
        },
      } as never);

    const result = await replayOfflineAppointments("user-1");

    expect(postMock).not.toHaveBeenCalled();
    expect(result).toMatchObject({ sent: 1, failed: 0, stillPending: 0 });
  });

  it("does not drop a CREATE when the probed booking is a different barber or services", async () => {
    enqueueOfflineAppointment({ kind: "create", payload: CREATE_PAYLOAD }, "user-1");
    getMock
      .mockResolvedValueOnce({
        data: { has_duplicate: true, appointment_time: "10:00", appointment_id: 88 },
      } as never)
      .mockResolvedValueOnce({
        data: {
          id: 88,
          barber_id: 9,
          services: [{ service_id: 3, quantity: 1 }],
        },
      } as never);
    postMock.mockResolvedValue({ data: { id: 89 } } as never);

    const result = await replayOfflineAppointments("user-1");

    expect(postMock).toHaveBeenCalledWith("/appointments", CREATE_PAYLOAD);
    expect(result).toMatchObject({ sent: 1, stillPending: 0 });
  });

  it("posts a CREATE the duplicate probe cannot find", async () => {
    enqueueOfflineAppointment({ kind: "create", payload: CREATE_PAYLOAD }, "user-1");
    getMock.mockResolvedValue({ data: { has_duplicate: false } } as never);
    postMock.mockResolvedValue({ data: { id: 78 } } as never);

    const result = await replayOfflineAppointments("user-1");

    expect(postMock).toHaveBeenCalledWith("/appointments", CREATE_PAYLOAD);
    expect(result).toMatchObject({ sent: 1, stillPending: 0 });
  });

  it("keeps a server-rejected entry with the server's message", async () => {
    enqueueOfflineAppointment(
      { kind: "patch", url: "/appointments/9/status", body: { status: "waiting" } },
      "user-1",
    );
    patchMock.mockRejectedValue(
      Object.assign(new Error("Request failed"), {
        response: {
          status: 409,
          data: {
            detail: {
              code: "APPOINTMENT_SLOT_CONFLICT",
              message: "يوجد تضارب في المواعيد",
            },
          },
        },
      }),
    );

    const result = await replayOfflineAppointments("user-1");

    expect(result).toMatchObject({ sent: 0, failed: 1, stillPending: 1 });
    const [kept] = loadOfflineAppointmentQueue("user-1");
    expect(kept.lastError).toBe("يوجد تضارب في المواعيد");
    expect(kept.lastErrorAt).toBeTruthy();
  });

  it("drops a PATCH whose version conflict shows the change already landed", async () => {
    enqueueOfflineAppointment(
      {
        kind: "patch",
        url: "/appointments/9/status",
        body: { status: "waiting", version: 3 },
      },
      "user-1",
    );
    patchMock.mockRejectedValue(
      Object.assign(new Error("Conflict"), {
        code: "APPOINTMENT_VERSION_CONFLICT",
        response: { status: 409, data: { detail: { code: "APPOINTMENT_VERSION_CONFLICT" } } },
      }),
    );
    getMock.mockResolvedValue({ data: { id: 9, status: "waiting" } } as never);

    const result = await replayOfflineAppointments("user-1");

    expect(getMock).toHaveBeenCalledWith("/appointments/9");
    expect(result).toMatchObject({ sent: 1, failed: 0, stillPending: 0 });
  });

  it("keeps a PATCH whose version conflict did not apply the queued change", async () => {
    enqueueOfflineAppointment(
      {
        kind: "patch",
        url: "/appointments/9/status",
        body: { status: "completed", version: 3 },
      },
      "user-1",
    );
    patchMock.mockRejectedValue(
      Object.assign(new Error("Conflict"), {
        code: "APPOINTMENT_VERSION_CONFLICT",
        response: { status: 409, data: { detail: { code: "APPOINTMENT_VERSION_CONFLICT" } } },
      }),
    );
    getMock.mockResolvedValue({ data: { id: 9, status: "in_progress" } } as never);

    const result = await replayOfflineAppointments("user-1");

    expect(result).toMatchObject({ sent: 0, failed: 1, stillPending: 1 });
    const [kept] = loadOfflineAppointmentQueue("user-1");
    expect(kept.lastError).toBeTruthy();
  });

  it("stops at the first network failure and leaves the rest untouched", async () => {
    enqueueOfflineAppointment(
      { kind: "patch", url: "/appointments/1/status", body: { status: "waiting" } },
      "user-1",
    );
    enqueueOfflineAppointment(
      { kind: "patch", url: "/appointments/2/status", body: { status: "cancelled" } },
      "user-1",
    );
    patchMock.mockRejectedValue(
      Object.assign(new Error("Network Error"), { response: undefined }),
    );

    const result = await replayOfflineAppointments("user-1");

    expect(result).toMatchObject({ sent: 0, failed: 0, stillPending: 2, wentOffline: true });
    expect(patchMock).toHaveBeenCalledTimes(1);
  });

  it("never replays another user's entries", async () => {
    enqueueOfflineAppointment(
      { kind: "patch", url: "/appointments/9/status", body: { status: "waiting" } },
      "user-2",
    );

    const result = await replayOfflineAppointments("user-1");

    expect(patchMock).not.toHaveBeenCalled();
    expect(result).toMatchObject({ sent: 0, stillPending: 0 });
    expect(pendingOfflineAppointmentCount("user-2")).toBe(1);
  });
});
