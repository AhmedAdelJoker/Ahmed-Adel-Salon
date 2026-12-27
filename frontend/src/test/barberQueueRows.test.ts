import { describe, it, expect } from "vitest";

import { deriveQueueRows } from "@/features/barber-dashboard/hooks/useBarberDashboard";

/**
 * The board and the workstation's picker both read the queue through this
 * flatten (BRD-07): the shape of a row — including which half of the day it
 * belongs to — must be derived the same way everywhere, or the two surfaces
 * disagree about what "waiting" means while showing the same customer.
 */
describe("deriveQueueRows", () => {
  it("marks waiting rows and completed rows from the two buckets", () => {
    const rows = deriveQueueRows({
      waiting: [{ id: 1, status: "waiting" }, { id: 2, status: "in_progress" }],
      completed: [{ id: 3, status: "completed" }],
    });

    expect(rows).toHaveLength(3);
    expect(rows.filter((r) => r.isWaiting)).toHaveLength(2);
    expect(rows.filter((r) => !r.isWaiting)).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: 1, isWaiting: true });
    expect(rows[2]).toMatchObject({ id: 3, isWaiting: false });
  });

  it("keeps an in-progress appointment in the waiting half (it still needs the barber)", () => {
    const rows = deriveQueueRows({
      waiting: [{ id: 9, status: "in_progress" }],
      completed: [],
    });

    expect(rows).toHaveLength(1);
    expect(rows[0].isWaiting).toBe(true);
  });

  it("survives a payload missing either bucket", () => {
    expect(deriveQueueRows({})).toEqual([]);
    expect(deriveQueueRows({ waiting: [{ id: 1, status: "waiting" }] })).toHaveLength(1);
    expect(deriveQueueRows(null)).toEqual([]);
    expect(deriveQueueRows(undefined)).toEqual([]);
  });

  it("does not leak the bucket key into the row shape", () => {
    const rows = deriveQueueRows({
      waiting: [{ id: 1, status: "waiting", customer_name: "أحمد" }],
      completed: [],
    });

    expect(rows[0]).toMatchObject({
      id: 1,
      status: "waiting",
      customer_name: "أحمد",
      isWaiting: true,
    });
  });
});