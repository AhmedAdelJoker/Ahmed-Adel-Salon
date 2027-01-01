import { describe, expect, it } from "vitest";
import { createRequestGate } from "@/features/bookings/utils/requestGate";

describe("latest-request-only gate", () => {
  it("invalidates every older token when a newer request starts", () => {
    const gate = createRequestGate();
    const first = gate.begin();
    expect(gate.isCurrent(first)).toBe(true);

    const second = gate.begin();
    expect(gate.isCurrent(first)).toBe(false);
    expect(gate.isCurrent(second)).toBe(true);
  });

  it("keeps separate gates independent", () => {
    const conflicts = createRequestGate();
    const slots = createRequestGate();
    const conflictToken = conflicts.begin();
    slots.begin();
    expect(conflicts.isCurrent(conflictToken)).toBe(true);
  });
});
