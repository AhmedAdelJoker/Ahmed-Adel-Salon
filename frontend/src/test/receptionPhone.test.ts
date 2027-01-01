import { describe, expect, it } from "vitest";
import {
  normalizeSalonPhone,
  salonPhoneError,
} from "@/features/reception/utils/phone";

/**
 * The quick-client phone field must accept exactly what the server accepts:
 * `AppointmentFastWalkinCreate.phone` folds +20/0020 to a leading 0 and then
 * applies the shared 8–15 digit rules. The old narrow Egyptian regex rejected
 * a number the customer search could still find.
 */
describe("reception phone normalization", () => {
  it("folds the Egyptian country prefix to a leading 0", () => {
    expect(normalizeSalonPhone("+201001234567")).toBe("01001234567");
    expect(normalizeSalonPhone("00201001234567")).toBe("01001234567");
    expect(normalizeSalonPhone("201001234567")).toBe("01001234567");
  });

  it("keeps digits only from formatted input", () => {
    expect(normalizeSalonPhone("0100 123 4567")).toBe("01001234567");
    expect(normalizeSalonPhone("(010) 123-4567")).toBe("0101234567");
    expect(normalizeSalonPhone("")).toBe("");
    expect(normalizeSalonPhone(null)).toBe("");
  });

  it("accepts the international form the server normalizes", () => {
    expect(salonPhoneError("+201001234567")).toBeNull();
    expect(salonPhoneError("01001234567")).toBeNull();
    expect(salonPhoneError("447700900123")).toBeNull();
  });

  it("rejects the same shapes the server rejects", () => {
    expect(salonPhoneError("")).not.toBeNull();
    expect(salonPhoneError("0101234")).not.toBeNull();
    expect(salonPhoneError("0100123456789012")).not.toBeNull();
    expect(salonPhoneError("01111111111")).not.toBeNull();
    expect(salonPhoneError("0101234567")).not.toBeNull();
    expect(salonPhoneError("01")).not.toBeNull();
  });
});
