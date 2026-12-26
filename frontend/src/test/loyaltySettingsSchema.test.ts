import { describe, expect, it } from "vitest";
import type { TranslateFn } from "@/i18n";

import { buildLoyaltySettingsSchema } from "@/features/loyalty/schemas/loyaltySettings";
import type { LoyaltySettings } from "@/types/loyalty";

const t = ((key: string, options?: Record<string, unknown>) =>
  options?.name ? `${key}|${options.name}` : key) as unknown as TranslateFn;
const schema = buildLoyaltySettingsSchema(t);

const valid: LoyaltySettings = {
  enabled: true,
  points_per_egp: 0.1,
  redemption_rate: 0.5,
  points_expiry_months: 12,
  tiers: [
    { name: "برونزي", min_visits: 0, discount_percent: 0, color: "bg-orange-600" },
    { name: "ذهبي", min_visits: 10, discount_percent: 10, color: "bg-warning" },
  ],
};

const messagesAt = (result: ReturnType<typeof schema.safeParse>, path: string) =>
  result.success
    ? []
    : result.error.issues
        .filter((issue) => issue.path.join(".") === path)
        .map((issue) => issue.message);

describe("loyaltySettingsSchema", () => {
  it("accepts a valid configuration", () => {
    expect(schema.safeParse(valid).success).toBe(true);
  });

  it("requires at least one tier", () => {
    const result = schema.safeParse({ ...valid, tiers: [] });
    expect(messagesAt(result, "tiers")).toContain("loyalty.validation.tierRequired");
  });

  it("flags duplicate tier names on the later row", () => {
    const result = schema.safeParse({
      ...valid,
      tiers: [valid.tiers[0], { ...valid.tiers[1], name: "برونزي" }],
    });
    expect(messagesAt(result, "tiers.1.name")).toContain(
      "loyalty.validation.duplicateName|برونزي",
    );
  });

  it("flags non-increasing visit thresholds", () => {
    const result = schema.safeParse({
      ...valid,
      tiers: [
        { ...valid.tiers[0], min_visits: 10 },
        { ...valid.tiers[1], min_visits: 10 },
      ],
    });
    expect(messagesAt(result, "tiers.1.min_visits")[0]).toContain(
      "loyalty.validation.visitsOrder",
    );
  });

  it("flags an out-of-range discount with the tier name", () => {
    const result = schema.safeParse({
      ...valid,
      tiers: [{ ...valid.tiers[0], discount_percent: 45 }, valid.tiers[1]],
    });
    expect(messagesAt(result, "tiers.0.discount_percent")).toContain(
      "loyalty.validation.discountRange|برونزي",
    );
  });

  it("flags earn/redemption rates outside the allowed bands", () => {
    const earn = schema.safeParse({ ...valid, points_per_egp: 5 });
    expect(messagesAt(earn, "points_per_egp")[0]).toBe(
      "loyalty.validation.earnRateRange",
    );
    const redeem = schema.safeParse({ ...valid, redemption_rate: 0.01 });
    expect(messagesAt(redeem, "redemption_rate")[0]).toBe(
      "loyalty.validation.redeemRange",
    );
  });
});
