import { describe, expect, it } from "vitest";

import {
  elapsedSecondsFrom,
  type TimerSnapshot,
} from "@/features/barber-workstation/hooks/useBarberWorkStation";

/**
 * The pause is server state now (appointments.timer_paused_at /
 * timer_paused_ms), so the display is derived from three stamps rather than
 * a browser counter. A naive UTC stamp must not be read as local time — that
 * was the original bug — and a frozen timer must show the frozen total.
 */
const START = "2026-12-18T10:00:00"; // naive UTC
const START_MS = Date.parse(`${START}Z`);
const MINUTE = 60_000;

describe("elapsedSecondsFrom", () => {
  it("counts from started_at while running", () => {
    const now = START_MS + 5 * MINUTE;
    const seconds = elapsedSecondsFrom({ started_at: START }, now);
    expect(seconds).toBe(300);
  });

  it("excludes previously banked pause time", () => {
    const now = START_MS + 10 * MINUTE;
    const seconds = elapsedSecondsFrom(
      { started_at: START, timer_paused_ms: 2 * MINUTE },
      now,
    );
    expect(seconds).toBe(8 * 60);
  });

  it("freezes at the pause instant while paused", () => {
    const pausedAt = START_MS + 7 * MINUTE;
    const now = START_MS + 60 * MINUTE; // an hour later, still frozen
    const seconds = elapsedSecondsFrom(
      {
        started_at: START,
        timer_paused_at: new Date(pausedAt).toISOString(),
        timer_paused_ms: 3 * MINUTE,
      },
      now,
    );
    // (7 - 3) minutes of net service time at the moment of the freeze.
    expect(seconds).toBe(4 * 60);
  });

  it("returns 0 before the service has started", () => {
    expect(elapsedSecondsFrom({}, Date.now())).toBe(0);
    expect(elapsedSecondsFrom({ started_at: null }, Date.now())).toBe(0);
  });

  it("does not double-shift a stamp that already carries a zone", () => {
    // 10:00+02:00 is 08:00Z. Reading the stated offset gives 2h03m from
    // 10:03Z; appending a Z on top (the bug this guards) would give 3
    // minutes — so this assertion is the difference between the two.
    const aware = `${START}+02:00`;
    const snapshot: TimerSnapshot = { started_at: aware };
    const now = Date.parse(`${START}Z`) + 3 * MINUTE;
    expect(elapsedSecondsFrom(snapshot, now)).toBe(2 * 3600 + 180);
  });

  it("never reports negative time", () => {
    // paused_ms larger than the elapsed wall time (a clock moved backwards).
    const seconds = elapsedSecondsFrom(
      { started_at: START, timer_paused_ms: 60 * MINUTE },
      START_MS + 5 * MINUTE,
    );
    expect(seconds).toBe(0);
  });
});