import { describe, expect, it } from "vitest";
import {
  DEFAULT_FINANCIAL_RULES,
  FIELD_META,
  bracketsAreInvalid,
  diffRuleKeys,
  normalizePayrollEffectiveFrom,
  sanitizeFinancialRules,
  sensitiveRulesChanged,
  validateRulesForSave,
} from "@/features/financial-rules";

describe("sanitizeFinancialRules", () => {
  it("returns the backend-matching defaults for empty input", () => {
    const rules = sanitizeFinancialRules({});
    expect(rules.taxRate).toBe(0);
    expect(rules.cashierDiscountLimit).toBe(50);
    expect(rules.payrollTaxEnabled).toBe(false);
    expect(rules.incomeTaxBrackets).toHaveLength(7);
    expect(rules.enabledPaymentMethods).toEqual({
      cash: true,
      card: true,
      wallet: true,
      instapay: true,
      mada: false,
    });
  });

  it("clamps percent fields into 0..100 and negatives to 0", () => {
    const rules = sanitizeFinancialRules({
      taxRate: 140,
      cashierDiscountLimit: -5,
      socialInsuranceMonthlyCap: -100,
    });
    expect(rules.taxRate).toBe(100);
    expect(rules.cashierDiscountLimit).toBe(0);
    expect(rules.socialInsuranceMonthlyCap).toBe(0);
  });

  it('coerces the string "false" to false (the bool("false") trap)', () => {
    const rules = sanitizeFinancialRules({
      requireDiscountReason: "false",
      payrollTaxEnabled: "true",
    });
    expect(rules.requireDiscountReason).toBe(false);
    expect(rules.payrollTaxEnabled).toBe(true);
  });

  it("merges partial payment methods over the defaults", () => {
    const rules = sanitizeFinancialRules({
      enabledPaymentMethods: { card: false },
    });
    expect(rules.enabledPaymentMethods.card).toBe(false);
    expect(rules.enabledPaymentMethods.cash).toBe(true);
    expect(rules.enabledPaymentMethods.mada).toBe(false);
  });

  it("normalizes payrollEffectiveFrom to the first of its month", () => {
    expect(normalizePayrollEffectiveFrom("2026-06-15")).toBe("2026-06-01");
    expect(normalizePayrollEffectiveFrom("2026-06")).toBe("2026-06-01");
    expect(normalizePayrollEffectiveFrom("2026-13-01")).toBeNull();
    expect(normalizePayrollEffectiveFrom("2026-02-30")).toBeNull();
    expect(normalizePayrollEffectiveFrom("garbage")).toBeNull();
    expect(normalizePayrollEffectiveFrom(null)).toBeNull();
    expect(
      sanitizeFinancialRules({ payrollEffectiveFrom: "2027-01-20" })
        .payrollEffectiveFrom,
    ).toBe("2027-01-01");
  });

  it("restores default brackets when the list is emptied", () => {
    const rules = sanitizeFinancialRules({ incomeTaxBrackets: [] });
    expect(rules.incomeTaxBrackets).toEqual(
      DEFAULT_FINANCIAL_RULES.incomeTaxBrackets,
    );
  });
});

describe("sensitiveRulesChanged / diffRuleKeys", () => {
  const saved = sanitizeFinancialRules({});

  it("flags a tax-rate change as sensitive", () => {
    expect(sensitiveRulesChanged({ ...saved, taxRate: 14 }, saved)).toBe(true);
  });

  it("flags a brackets change as sensitive", () => {
    const draft = {
      ...saved,
      incomeTaxBrackets: [{ upTo: null, rate: 30 }],
    };
    expect(sensitiveRulesChanged(draft, saved)).toBe(true);
  });

  it("does not flag a non-sensitive shift change", () => {
    expect(
      sensitiveRulesChanged({ ...saved, autoLockShiftHours: 48 }, saved),
    ).toBe(false);
  });

  it("diffRuleKeys lists exactly the changed top-level keys", () => {
    const draft = { ...saved, taxRate: 14, autoLockShiftHours: 48 };
    expect(diffRuleKeys(draft, saved).sort()).toEqual([
      "autoLockShiftHours",
      "taxRate",
    ]);
    expect(diffRuleKeys(saved, saved)).toEqual([]);
  });
});

describe("bracketsAreInvalid", () => {
  it("accepts the statutory ladder", () => {
    expect(bracketsAreInvalid(DEFAULT_FINANCIAL_RULES.incomeTaxBrackets)).toBe(
      false,
    );
  });

  it("rejects unordered thresholds", () => {
    expect(
      bracketsAreInvalid([
        { upTo: 50000, rate: 10 },
        { upTo: 40000, rate: 15 },
        { upTo: null, rate: 20 },
      ]),
    ).toBe(true);
  });

  it("rejects more than one open-ended bracket and out-of-range rates", () => {
    expect(
      bracketsAreInvalid([
        { upTo: null, rate: 10 },
        { upTo: null, rate: 20 },
      ]),
    ).toBe(true);
    expect(bracketsAreInvalid([{ upTo: null, rate: 150 }])).toBe(true);
  });
});

describe("validateRulesForSave", () => {
  const valid = sanitizeFinancialRules({});

  it("accepts the defaults", () => {
    expect(validateRulesForSave(valid)).toEqual([]);
  });

  it("blocks an unordered bracket ladder while payroll is on", () => {
    const draft = {
      ...valid,
      payrollTaxEnabled: true,
      incomeTaxBrackets: [
        { upTo: 50000, rate: 10 },
        { upTo: 40000, rate: 15 },
        { upTo: null, rate: 20 },
      ],
    };
    expect(validateRulesForSave(draft)).toEqual(["finRules.bracketsInvalid"]);
  });

  it("does not block on payroll values while the engine is off", () => {
    const draft = {
      ...valid,
      payrollTaxEnabled: false,
      incomeTaxBrackets: [
        { upTo: 50000, rate: 10 },
        { upTo: 40000, rate: 15 },
      ],
      socialInsuranceMonthlyMin: 5000,
      socialInsuranceMonthlyCap: 1000,
    };
    expect(validateRulesForSave(draft)).toEqual([]);
  });

  it("blocks social min above a real cap", () => {
    const draft = {
      ...valid,
      payrollTaxEnabled: true,
      socialInsuranceMonthlyMin: 5000,
      socialInsuranceMonthlyCap: 1000,
    };
    expect(validateRulesForSave(draft)).toEqual([
      "finRules.socialRangeInvalid",
    ]);
  });

  it("treats cap 0 as 'no cap', never below the minimum", () => {
    const draft = {
      ...valid,
      payrollTaxEnabled: true,
      socialInsuranceMonthlyMin: 2700,
      socialInsuranceMonthlyCap: 0,
    };
    expect(validateRulesForSave(draft)).toEqual([]);
  });

  it("blocks all payment channels off on a full save only", () => {
    const draft = {
      ...valid,
      enabledPaymentMethods: {
        cash: false,
        card: false,
        wallet: false,
        instapay: false,
        mada: false,
      },
    };
    expect(validateRulesForSave(draft)).toEqual([
      "finRules.allChannelsDisabled",
    ]);
    expect(validateRulesForSave(draft, ["allowNegativeInventory"])).toEqual(
      [],
    );
  });
});

describe("feature parity guards", () => {
  it("every default rule key has FIELD_META coverage for chips/diffs", () => {
    for (const key of Object.keys(DEFAULT_FINANCIAL_RULES)) {
      expect(FIELD_META[key], `FIELD_META missing ${key}`).toBeDefined();
    }
  });

  it("sanitize output keeps exactly the default key set", () => {
    expect(Object.keys(sanitizeFinancialRules({})).sort()).toEqual(
      Object.keys(DEFAULT_FINANCIAL_RULES).sort(),
    );
  });
});
