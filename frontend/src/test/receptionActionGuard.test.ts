/**
 * Guards that keep the reception board from offering actions the server
 * refuses. The cases below are the ones the server tests pin
 * (test_appointment_transition_permissions.py) plus the endpoint roles.
 */
import { describe, expect, it } from "vitest";

import {
  canAssignBarber,
  canCancelAppointment,
  canFastWalkIn,
  canMoveTo,
  canOpenPOS,
  canonicalStatus,
} from "@/features/reception/utils/actionGuard";

describe("reception action guards", () => {
  it("folds the legacy status synonyms", () => {
    expect(canonicalStatus("in-service")).toBe("in_progress");
    expect(canonicalStatus("ready_for_pos")).toBe("ready_for_payment");
    expect(canonicalStatus("checked_out")).toBe("done");
  });

  it("lets only desk roles assign a barber or create a walk-in", () => {
    for (const role of ["OWNER", "ADMIN", "MANAGER", "CASHIER"]) {
      expect(canAssignBarber(role)).toBe(true);
      expect(canFastWalkIn(role)).toBe(true);
      expect(canOpenPOS(role)).toBe(true);
    }
    expect(canAssignBarber("BARBER")).toBe(false);
    expect(canFastWalkIn("BARBER")).toBe(false);
    expect(canOpenPOS("BARBER")).toBe(false);
    expect(canOpenPOS("ACCOUNTANT")).toBe(false);
    expect(canAssignBarber("ACCOUNTANT")).toBe(false);
  });

  it("hides cancel where the server refuses it", () => {
    // Aborting a service under way is a manager decision.
    expect(canCancelAppointment("CASHIER", "in_progress")).toBe(false);
    expect(canCancelAppointment("BARBER", "ready_for_payment")).toBe(false);
    expect(canCancelAppointment("MANAGER", "in_progress")).toBe(true);
    // The finished family cannot be cancelled back out of.
    expect(canCancelAppointment("OWNER", "completed")).toBe(false);
    expect(canCancelAppointment("OWNER", "done")).toBe(false);
    // Routine desk work stays open.
    expect(canCancelAppointment("CASHIER", "waiting")).toBe(true);
  });

  it("unblocks the review -> cashier handoff but keeps the done family closed", () => {
    expect(canMoveTo("CASHIER", "completed", "ready_for_payment")).toBe(true);
    expect(canMoveTo("CASHIER", "completed", "waiting")).toBe(false);
    expect(canMoveTo("OWNER", "completed", "in_progress")).toBe(false);
    expect(canMoveTo("OWNER", "done", "ready_for_payment")).toBe(false);
  });

  it("applies the role matrix to reactivation and aborts", () => {
    expect(canMoveTo("CASHIER", "cancelled", "waiting")).toBe(true);
    expect(canMoveTo("BARBER", "cancelled", "waiting")).toBe(false);
    expect(canMoveTo("CASHIER", "ready_for_payment", "cancelled")).toBe(false);
    expect(canMoveTo("MANAGER", "ready_for_payment", "cancelled")).toBe(true);
  });
});
