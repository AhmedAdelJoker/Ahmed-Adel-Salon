import { describe, expect, it } from "vitest";

import { parsePayrollStatusParam } from "@/features/payroll/hooks/usePayrollFilters";
import { parsePeriodParam } from "@/features/payroll/hooks/usePayrollPeriod";

describe("payroll URL state parsers", () => {
  it("parses ?period=YYYY-MM", () => {
    expect(parsePeriodParam("2026-03")).toEqual({ month: 3, year: 2026 });
    expect(parsePeriodParam("2026-12")).toEqual({ month: 12, year: 2026 });
  });

  it("rejects malformed periods instead of guessing", () => {
    expect(parsePeriodParam(null)).toBeNull();
    expect(parsePeriodParam("")).toBeNull();
    expect(parsePeriodParam("2026-13")).toBeNull();
    expect(parsePeriodParam("2026-00")).toBeNull();
    expect(parsePeriodParam("03-2026")).toBeNull();
    expect(parsePeriodParam("next-month")).toBeNull();
  });

  it("parses ?status= against the real payroll statuses", () => {
    expect(parsePayrollStatusParam("paid")).toBe("paid");
    expect(parsePayrollStatusParam("audited")).toBe("audited");
    expect(parsePayrollStatusParam("all")).toBe("all");
    expect(parsePayrollStatusParam(null)).toBe("all");
    expect(parsePayrollStatusParam("bogus")).toBe("all");
  });
});
