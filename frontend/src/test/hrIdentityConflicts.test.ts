import { describe, it, expect, vi, beforeEach } from "vitest";
import api from "@/services/api";
import { findIdentityConflicts } from "@/features/hr/api/employees";

vi.mock("@/services/api", () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));

const ROW = {
  id: 9,
  fullName: "Other Person",
  phonePrimary: "01012345678",
  nationalId: "30001010123451",
};

const mockedGet = () => (api as unknown as { get: ReturnType<typeof vi.fn> }).get;

beforeEach(() => {
  vi.clearAllMocks();
  mockedGet().mockResolvedValue({ data: [ROW] });
});

describe("findIdentityConflicts", () => {
  it("finds both conflicts against another employee", async () => {
    const result = await findIdentityConflicts({
      phone: "01012345678",
      nationalIdDigits: "30001010123451",
    });
    expect(result.phoneConflict?.name).toBe("Other Person");
    expect(result.nationalIdConflict?.name).toBe("Other Person");
  });

  it("excludes the employee being edited", async () => {
    const result = await findIdentityConflicts({
      phone: "01012345678",
      nationalIdDigits: "30001010123451",
      excludeId: 9,
    });
    expect(result.phoneConflict).toBeNull();
    expect(result.nationalIdConflict).toBeNull();
  });

  it("skips the searches entirely when there is nothing to check", async () => {
    const result = await findIdentityConflicts({ phone: "", nationalIdDigits: "" });
    expect(result).toEqual({ phoneConflict: null, nationalIdConflict: null });
    expect(mockedGet()).not.toHaveBeenCalled();
  });
});
