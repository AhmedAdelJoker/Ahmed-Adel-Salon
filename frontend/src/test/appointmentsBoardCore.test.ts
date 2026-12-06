import { describe, expect, it } from "vitest";
import {
  toBoardStatusKey,
  toTimelineStatusKey,
} from "@/features/appointments/status";
import {
  appointmentBarberId,
  appointmentMatchesSearch,
  filterAppointmentsBySearchAndBarber,
  normalizeArabicSearch,
} from "@/features/appointments/filtering";
import {
  findSameStartConflictIds,
  getAppointmentDurationMinutes,
  hasSlotConflict,
  timeStringToMinutes,
} from "@/features/appointments/conflicts";

describe("shared status projectors", () => {
  it("board projection groups in-flight states and folds aliases", () => {
    expect(toBoardStatusKey("pending")).toBe("PENDING");
    expect(toBoardStatusKey("in-service")).toBe("ACTIVE_BOARD");
    expect(toBoardStatusKey("in_progress")).toBe("ACTIVE_BOARD");
    expect(toBoardStatusKey("ready_for_pos")).toBe("ACTIVE_BOARD");
    expect(toBoardStatusKey("paid")).toBe("DONE");
    expect(toBoardStatusKey("auto_cancelled")).toBe("CANCELLED");
    expect(toBoardStatusKey("something_custom")).toBe("SOMETHING_CUSTOM");
  });

  it("timeline projection keeps phases distinct and defaults unknown to WAITING", () => {
    expect(toTimelineStatusKey("scheduled")).toBe("WAITING");
    expect(toTimelineStatusKey("in-service")).toBe("IN_PROGRESS");
    expect(toTimelineStatusKey("completed")).toBe("AT_RECEPTION");
    expect(toTimelineStatusKey("ready_for_pos")).toBe("AT_CASHIER");
    expect(toTimelineStatusKey("at_reception")).toBe("AT_RECEPTION");
    expect(toTimelineStatusKey("whatever")).toBe("WAITING");
    expect(toTimelineStatusKey("no_show")).toBe("NO_SHOW");
  });
});

describe("shared search filtering", () => {
  const appt = {
    id: 1,
    customer_name: "أحمد عادل",
    barber_name: "كريم سامي",
    customer_phone: "01001234567",
    notes: "يفضل قصّة هادئة",
    services: [{ service_name_snapshot: "حلاقة ذقن" }],
  };

  it("folds Arabic hamza/taa variants", () => {
    expect(normalizeArabicSearch("أحمد fateحة")).toBe("احمد fateحه");
    expect(appointmentMatchesSearch(appt, "احمد")).toBe(true);
    expect(appointmentMatchesSearch(appt, "قصة")).toBe(false);
  });

  it("extended fields (barber/services/notes) only match when enabled", () => {
    expect(appointmentMatchesSearch(appt, "كريم")).toBe(false);
    expect(appointmentMatchesSearch(appt, "كريم", { extended: true })).toBe(true);
    expect(appointmentMatchesSearch(appt, "ذقن", { extended: true })).toBe(true);
    expect(appointmentMatchesSearch(appt, "هادئة", { extended: true })).toBe(true);
  });

  it("matches phone digits and honors the customer-name override", () => {
    expect(appointmentMatchesSearch(appt, "01001")).toBe(true);
    const unnamed = { id: 2, customer_phone: "01009998888" };
    expect(
      appointmentMatchesSearch(unnamed, "عميل", { customerName: "عميل مجهول" }),
    ).toBe(true);
  });

  it("barber filter accepts either id spelling", () => {
    const list = [
      { id: 1, barber_id: 7, customer_name: "A" },
      { id: 2, employee_id: 8, customer_name: "B" },
      { id: 3, employeeId: 8, customer_name: "C" },
    ];
    expect(appointmentBarberId(list[1])).toBe(8);
    expect(
      filterAppointmentsBySearchAndBarber(list, { barberId: "8" }).map((a) => a.id),
    ).toEqual([2, 3]);
    expect(filterAppointmentsBySearchAndBarber(list, { barberId: "all" })).toHaveLength(3);
  });
});

describe("shared slot conflicts", () => {
  const existing = [
    {
      id: 1,
      barber_id: 7,
      appointment_date: "2026-12-06",
      appointment_time: "14:00",
      status: "waiting",
      services: [{ duration_minutes: 60 }],
    },
    {
      id: 2,
      barber_id: 8,
      appointment_date: "2026-12-06",
      appointment_time: "14:00",
      status: "waiting",
      services: [{ duration_minutes: 60 }],
    },
    {
      id: 3,
      barber_id: 7,
      appointment_date: "2026-12-06",
      appointment_time: "16:00",
      status: "cancelled",
      services: [{ duration_minutes: 60 }],
    },
  ];

  it("parses 24h and Arabic/English 12h clock labels", () => {
    expect(timeStringToMinutes("14:30")).toBe(14 * 60 + 30);
    expect(timeStringToMinutes("2:30 PM")).toBe(14 * 60 + 30);
    expect(timeStringToMinutes("12:00 ص")).toBe(0);
    expect(timeStringToMinutes("")).toBeNull();
  });

  it("duration sums service minutes", () => {
    expect(
      getAppointmentDurationMinutes({
        services: [{ duration_minutes: 30 }, { duration_min: 15 }],
      }),
    ).toBe(45);
    expect(getAppointmentDurationMinutes({ duration_minutes: 20 })).toBe(20);
  });

  it("detects overlap for the same barber only", () => {
    const base = {
      barberId: 7,
      date: "2026-12-06",
      startMinutes: 14 * 60 + 30,
      durationMinutes: 30,
    };
    expect(hasSlotConflict(existing, base)).toBe(true);
    expect(hasSlotConflict(existing, { ...base, barberId: 99 })).toBe(false);
    // Adjacent to the existing 14:00–15:00 block: no overlap.
    expect(
      hasSlotConflict(existing, { ...base, startMinutes: 15 * 60 }),
    ).toBe(false);
    // Cancelled 16:00 booking does not block its slot.
    expect(
      hasSlotConflict(existing, { ...base, startMinutes: 16 * 60 }),
    ).toBe(false);
    // Moving appointment 1 itself is not a self-conflict.
    expect(hasSlotConflict(existing, { ...base, excludeId: 1 })).toBe(false);
  });

  it("flags exact same-start collisions per barber", () => {
    const withDuplicate = [
      ...existing,
      {
        id: 4,
        barber_id: 7,
        appointment_date: "2026-12-06",
        appointment_time: "14:00",
        status: "confirmed",
        services: [],
      },
    ];
    const ids = findSameStartConflictIds(withDuplicate);
    expect(ids.has("1")).toBe(true);
    expect(ids.has("4")).toBe(true);
    // Different barber, same start: not a collision.
    expect(ids.has("2")).toBe(false);
  });
});
