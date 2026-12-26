import { describe, expect, it } from "vitest";
import {
  findAppointmentVersion,
  patchAppointmentInCacheData,
} from "@/features/bookings/utils/optimistic";

const LIST = [
  { id: 1, status: "pending", barber_id: 7 },
  { id: 2, status: "waiting", barber_id: 7 },
];

describe("patchAppointmentInCacheData", () => {
  it("patches one appointment inside a list and leaves siblings untouched", () => {
    const next = patchAppointmentInCacheData(LIST, 2, { status: "cancelled" }) as typeof LIST;
    expect(next).not.toBe(LIST);
    expect(next[1].status).toBe("cancelled");
    expect(next[0]).toBe(LIST[0]);
    expect(LIST[1].status).toBe("waiting"); // input not mutated
  });

  it("returns the same reference when no appointment matches", () => {
    expect(patchAppointmentInCacheData(LIST, 999, { status: "done" })).toBe(LIST);
  });

  it("matches ids across string/number spellings (route params are strings)", () => {
    const next = patchAppointmentInCacheData(LIST, "1", { barber_id: 9 }) as typeof LIST;
    expect(next[0].barber_id).toBe(9);
  });

  it("patches a single detail object", () => {
    const detail = { id: 5, status: "pending" };
    const next = patchAppointmentInCacheData(detail, 5, { status: "done" });
    expect(next).toEqual({ id: 5, status: "done" });
  });

  it("finds the version inside list and detail shapes", () => {
    const versioned = [
      { id: 1, version: 3 },
      { id: 2, version: 7 },
    ];
    expect(findAppointmentVersion(versioned, 2)).toBe(7);
    expect(findAppointmentVersion(versioned, "1")).toBe(3);
    expect(findAppointmentVersion({ id: 2, version: 7 }, 2)).toBe(7);
    expect(findAppointmentVersion(versioned, 999)).toBeUndefined();
    expect(findAppointmentVersion([{ id: 1 }], 1)).toBeUndefined();
    expect(findAppointmentVersion(undefined, 1)).toBeUndefined();
  });

  it("leaves detail objects for other appointments and foreign shapes alone", () => {
    const other = { id: 6, status: "pending" };
    expect(patchAppointmentInCacheData(other, 5, { status: "done" })).toBe(other);
    expect(patchAppointmentInCacheData(undefined, 5, { status: "done" })).toBeUndefined();
    expect(patchAppointmentInCacheData("nope", 5, {})).toBe("nope");
    expect(patchAppointmentInCacheData(null, 5, {})).toBeNull();
  });
});
