import { describe, it, expect } from "vitest";
import { buildEmployeePayload } from "@/features/hr/utils/payload";
import type { EmployeeRecord } from "@/types/employee";

const base = {
  fullName: "Test Person",
  phonePrimary: "01012345678",
  jobTitle: "barber",
  showInBooking: true,
  role: "barber",
} as unknown as EmployeeRecord;

describe("buildEmployeePayload", () => {
  it("turns empty optional dates and contacts into nulls", () => {
    const payload = buildEmployeePayload(
      { ...base, birthDate: "", hireDate: "   ", contractEndDate: "", email: "" } as EmployeeRecord,
      { nationalIdDigits: "", isEditing: false },
    );
    expect(payload.birthDate).toBeNull();
    expect(payload.hireDate).toBeNull();
    expect(payload.contractEndDate).toBeNull();
    expect(payload.email).toBeNull();
    expect(payload.nationalId).toBeNull();
    expect(payload.assistantOfBarberId).toBeNull();
  });

  it("trims the email and contract end date it does keep", () => {
    const payload = buildEmployeePayload(
      { ...base, email: "  a@b.com ", contractEndDate: " 2027-01-01 " } as unknown as EmployeeRecord,
      { nationalIdDigits: "30001010123451", isEditing: false },
    );
    expect(payload.email).toBe("a@b.com");
    expect(payload.contractEndDate).toBe("2027-01-01");
    expect(payload.nationalId).toBe("30001010123451");
  });

  it("normalizes money fields to numbers, empty to zero", () => {
    const payload = buildEmployeePayload(
      { ...base, baseSalary: "6500", commissionRate: "", fixedBonus: undefined } as unknown as EmployeeRecord,
      { nationalIdDigits: "", isEditing: false },
    );
    expect(payload.baseSalary).toBe(6500);
    expect(payload.commissionRate).toBe(0);
    expect(payload.fixedBonus).toBe(0);
  });

  it("keeps the booking switch only for service-provider titles", () => {
    const cashier = buildEmployeePayload(
      { ...base, jobTitle: "cashier", showInBooking: true } as EmployeeRecord,
      { nationalIdDigits: "", isEditing: false },
    );
    expect(cashier.showInBooking).toBe(false);

    const barber = buildEmployeePayload(base, { nationalIdDigits: "", isEditing: false });
    expect(barber.showInBooking).toBe(true);
  });

  it("drops an unrecognised role instead of failing the whole save", () => {
    const payload = buildEmployeePayload(
      { ...base, role: "superuser" } as unknown as EmployeeRecord,
      { nationalIdDigits: "", isEditing: false },
    );
    expect(payload.role).toBeNull();
  });

  it("omits an empty password on edit but keeps one on create", () => {
    const editing = buildEmployeePayload(
      { ...base, password: "   " } as unknown as EmployeeRecord,
      { nationalIdDigits: "", isEditing: true },
    );
    expect("password" in editing).toBe(false);

    const creating = buildEmployeePayload(
      { ...base, password: "NewPass1" } as unknown as EmployeeRecord,
      { nationalIdDigits: "", isEditing: false },
    );
    expect(creating.password).toBe("NewPass1");

    const rotating = buildEmployeePayload(
      { ...base, password: "NewPass1" } as unknown as EmployeeRecord,
      { nationalIdDigits: "", isEditing: true },
    );
    expect(rotating.password).toBe("NewPass1");
  });

  it("stores the phone as English digits whatever keyboard typed it", () => {
    const payload = buildEmployeePayload(
      { ...base, phonePrimary: "٠١٠١٢٣٤٥٦٧٨" } as unknown as EmployeeRecord,
      { nationalIdDigits: "", isEditing: false },
    );
    expect(payload.phonePrimary).toBe("01012345678");
  });
});
