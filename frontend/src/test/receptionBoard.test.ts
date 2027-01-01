import { describe, expect, it } from "vitest";
import { getWaitMinutes, parseServerTimestamp } from "@/features/reception/utils/wait";
import { normalizeArabic } from "@/features/reception/utils/normalizeArabic";
import { BOARD_VIRTUALIZE_THRESHOLD, COLUMNS } from "@/features/reception/constants";
import { BOARD_COLUMNS } from "@/features/reception/generated/boardColumns";
import type { ReceptionAppointment } from "@/features/reception/types";

const at = (iso: string) => new Date(iso).getTime();

describe("reception wait minutes", () => {
  it("in_service measures from started_at, not updated_at", () => {
    const appt: ReceptionAppointment = {
      id: 1,
      status: "in_progress",
      started_at: "2026-12-07T10:00:00.000Z",
      updated_at: "2026-12-07T10:20:00.000Z",
    };
    expect(getWaitMinutes(appt, at("2026-12-07T10:35:00.000Z"))).toBe(35);
  });

  it("waiting measures from checked_in_at (real arrival), not the booked slot", () => {
    const appt: ReceptionAppointment = {
      id: 2,
      status: "waiting",
      appointment_date: "2026-12-07",
      appointment_time: "10:00:00",
      checked_in_at: "2026-12-07T10:25:00.000Z",
      updated_at: "2026-12-07T10:26:00.000Z",
    };
    expect(getWaitMinutes(appt, at("2026-12-07T10:40:00.000Z"))).toBe(15);
  });

  it("waiting falls back to updated_at when no arrival stamp exists", () => {
    const appt: ReceptionAppointment = {
      id: 3,
      status: "waiting",
      updated_at: "2026-12-07T09:00:00.000Z",
    };
    expect(getWaitMinutes(appt, at("2026-12-07T09:12:00.000Z"))).toBe(12);
  });

  it("a future scheduled booking returns a negative wait (badge hidden)", () => {
    const appt: ReceptionAppointment = {
      id: 4,
      status: "confirmed",
      appointment_date: "2026-12-07",
      appointment_time: "23:59:00",
    };
    const mins = getWaitMinutes(appt, at("2026-12-07T10:00:00.000Z"));
    expect(mins).not.toBeNull();
    expect(mins as number).toBeLessThan(0);
  });

  it("naive SQLite timestamps are parsed as UTC, not salon-local", () => {
    // SQLite strips the offset, so started_at arrives as
    // "2026-12-07T17:58:00" for a 19:58 local start. Reading it as local
    // inflated the badge by the +2 offset (the live-trial bug).
    const appt: ReceptionAppointment = {
      id: 9,
      status: "in_progress",
      started_at: "2026-12-07T17:58:00",
    };
    expect(getWaitMinutes(appt, Date.UTC(2026, 11, 7, 18, 5))).toBe(7);
    expect(parseServerTimestamp("2026-12-07T17:58:00")?.getTime()).toBe(
      Date.UTC(2026, 11, 7, 17, 58),
    );
    expect(parseServerTimestamp("2026-12-07T17:58:00Z")?.getTime()).toBe(
      Date.UTC(2026, 11, 7, 17, 58),
    );
  });

  it("returns null without usable timestamps", () => {
    expect(getWaitMinutes({ id: 5, status: "pending" }, Date.now())).toBeNull();
    expect(getWaitMinutes(null, Date.now())).toBeNull();
  });
});

describe("reception normalizeArabic", () => {
  it("unifies hamza/taa-marbuta/yaa variants for search", () => {
    expect(normalizeArabic("أحمد إبراهيم")).toBe(normalizeArabic("احمد ابراهيم"));
    expect(normalizeArabic("فاطمة")).toBe(normalizeArabic("فاطمه"));
    expect(normalizeArabic("مصطفى")).toBe(normalizeArabic("مصطفي"));
  });
});

describe("reception board virtualization", () => {
  it("windowing starts above 100 cards in one column", () => {
    expect(BOARD_VIRTUALIZE_THRESHOLD).toBe(100);
  });
});

describe("reception board columns", () => {
  it("every column maps to exactly one canonical target status", () => {
    expect(COLUMNS.map((c) => c.key)).toEqual([
      "waiting",
      "in_service",
      "review",
      "cashier",
    ]);
    expect(COLUMNS.map((c) => c.targetStatus)).toEqual([
      "waiting",
      "in_progress",
      "completed",
      "ready_for_payment",
    ]);
  });

  it("waiting column covers the pre-arrival statuses", () => {
    const waiting = COLUMNS.find((c) => c.key === "waiting");
    expect(waiting?.statuses).toEqual(["waiting", "pending", "confirmed"]);
  });

  it("locks the status grouping to the generated backend map", () => {
    // The map is generated from backend/app/services/appointments/status.py;
    // comparing the old hand-written expectation with BOTH the frontend
    // columns and the generated mirror proves the unification changed no
    // grouping and fails loudly on any drift.
    const legacyMap = [
      { key: "waiting", statuses: ["waiting", "pending", "confirmed"] },
      { key: "in_service", statuses: ["in_progress"] },
      { key: "review", statuses: ["completed"] },
      { key: "cashier", statuses: ["ready_for_payment"] },
    ];
    expect(
      COLUMNS.map((column) => ({ key: column.key, statuses: column.statuses })),
    ).toEqual(legacyMap);
    expect(
      legacyMap.map((column) => ({
        key: column.key,
        statuses: [...BOARD_COLUMNS[column.key as keyof typeof BOARD_COLUMNS]],
      })),
    ).toEqual(legacyMap);
  });
});
