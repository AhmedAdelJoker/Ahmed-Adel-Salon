import { describe, expect, it } from "vitest";

import { computeCheckoutPricing } from "@/features/pos/domain/pricing";
import type { CartItem } from "@/features/pos/types";

const item = (price: number, quantity = 1): CartItem =>
  ({
    id: 1,
    uid: `u-${price}-${quantity}`,
    name: "Cut",
    price,
    quantity,
    type: "service",
    barberId: 1,
    barberName: "Barber",
  }) as CartItem;

const base = {
  cart: [item(100, 2)],
  discount: 0,
  pointsToRedeem: 0,
  businessSettings: null,
  selectedCustomer: null,
};

describe("computeCheckoutPricing", () => {
  it("sums the cart and applies a manual discount before VAT", () => {
    const pricing = computeCheckoutPricing({
      ...base,
      discount: 50,
      businessSettings: { taxRate: 14 },
    });

    expect(pricing.subtotal).toBe(200);
    expect(pricing.taxableBase).toBe(150);
    expect(pricing.taxAmount).toBeCloseTo(21);
    expect(pricing.finalTotal).toBeCloseTo(171);
  });

  it("treats every rate as a percent, matching the server", () => {
    // The server divides by 100 unconditionally; the till used to guess that
    // a rate <= 1 was a fraction and priced 0.14 as 14%.
    const subOne = computeCheckoutPricing({
      ...base,
      businessSettings: { taxRate: 0.14 },
    });
    expect(subOne.taxAmount).toBeCloseTo(0.28);
    expect(subOne.finalTotal).toBeCloseTo(200.28);

    // The audit's exact case: taxRate = 1 is 1%, not 100%.
    const onePercent = computeCheckoutPricing({
      ...base,
      businessSettings: { taxRate: 1 },
    });
    expect(onePercent.taxAmount).toBeCloseTo(2);
    expect(onePercent.finalTotal).toBeCloseTo(202);
  });

  it("adds the service charge and taxes it only when taxable", () => {
    const untaxed = computeCheckoutPricing({
      ...base,
      businessSettings: { taxRate: 10, serviceChargeRate: 5 },
    });
    expect(untaxed.serviceCharge).toBeCloseTo(10);
    expect(untaxed.taxAmount).toBeCloseTo(20);
    expect(untaxed.finalTotal).toBeCloseTo(230);

    const taxed = computeCheckoutPricing({
      ...base,
      businessSettings: {
        taxRate: 10,
        serviceChargeRate: 5,
        serviceChargeTaxable: true,
      },
    });
    expect(taxed.taxAmount).toBeCloseTo(21);
    expect(taxed.finalTotal).toBeCloseTo(231);
  });

  it("applies the loyalty tier discount from visit count", () => {
    const pricing = computeCheckoutPricing({
      ...base,
      businessSettings: {
        loyalty_settings: {
          enabled: true,
          redemption_rate: 0.5,
          tiers: [
            { name: "Bronze", min_visits: 0, discount_percent: 0 },
            { name: "Silver", min_visits: 6, discount_percent: 5 },
          ],
        },
      },
      selectedCustomer: { visits_count: 7, loyalty_points: 40 },
    });

    expect(pricing.loyaltyDiscount).toBeCloseTo(10);
    expect(pricing.availableLoyaltyPoints).toBe(40);
    expect(pricing.finalTotal).toBeCloseTo(190);
  });

  it("caps points redemption by balance and by the payable amount", () => {
    const settings = {
      loyalty_settings: {
        enabled: true,
        redemption_rate: 0.5,
        tiers: [{ name: "Base", min_visits: 0, discount_percent: 0 }],
      },
    };
    const customer = { visits_count: 0, loyalty_points: 100 };

    const byBalance = computeCheckoutPricing({
      ...base,
      businessSettings: settings,
      selectedCustomer: customer,
      pointsToRedeem: 1000,
    });
    expect(byBalance.maxRedeemablePoints).toBe(100);
    expect(byBalance.redemptionDiscount).toBeCloseTo(50);

    const byAmount = computeCheckoutPricing({
      ...base,
      discount: 190,
      businessSettings: settings,
      selectedCustomer: customer,
      pointsToRedeem: 1000,
    });
    expect(byAmount.maxRedeemablePoints).toBeCloseTo(20);
    expect(byAmount.redemptionDiscount).toBeCloseTo(10);
    expect(byAmount.finalTotal).toBe(0);
  });

  it("never lets discounts drive the total negative", () => {
    const pricing = computeCheckoutPricing({ ...base, discount: 9999 });

    expect(pricing.taxableBase).toBe(0);
    expect(pricing.finalTotal).toBe(0);
  });

  it("mirrors the cashier discount allowance from owner settings", () => {
    const percent = computeCheckoutPricing({
      ...base,
      businessSettings: {
        cashierDiscountLimitType: "percent",
        cashierDiscountLimitValue: 10,
      },
    });
    expect(percent.discountAllowance).toMatchObject({ type: "percent", value: 10, allowed: 20 });

    const fixed = computeCheckoutPricing({
      ...base,
      businessSettings: {
        cashierDiscountLimitType: "fixed",
        cashierDiscountLimitValue: 15,
      },
    });
    expect(fixed.discountAllowance).toMatchObject({ type: "fixed", value: 15, allowed: 15 });
  });
});
