import { describe, expect, it } from "vitest";

import {
  convertPayrollAmount,
  formatPayrollMoney,
} from "@/features/payroll/hooks/usePayrollMoney";

const RATES = { USD: 50, EUR: 40, SAR: 13.5 };

describe("payroll display currency conversion", () => {
  it("passes EGP amounts through untouched", () => {
    expect(convertPayrollAmount(1000, "EGP", RATES)).toBe(1000);
    expect(formatPayrollMoney(1000, "EGP", RATES)).toBe("1,000 ج.م");
  });

  it("divides by the EGP-per-unit rate for foreign currencies", () => {
    expect(convertPayrollAmount(1000, "USD", RATES)).toBe(20);
    expect(formatPayrollMoney(1000, "USD", RATES)).toBe("20.00 $");
  });

  it("keeps the amount at the default rate when a currency has none", () => {
    expect(convertPayrollAmount(1000, "KWD", RATES)).toBe(1000);
  });

  it("preserves negatives through conversion", () => {
    expect(convertPayrollAmount(-500, "EUR", RATES)).toBe(-12.5);
  });
});
