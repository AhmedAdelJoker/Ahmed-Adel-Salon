import {
  cashierDiscountAllowance,
  resolveCustomerTier,
  type DiscountAllowance,
} from "@/features/pos/utils";
import type {
  BusinessSettingsRecord,
  CartItem,
  CustomerRecord,
  PaymentMethod,
} from "@/features/pos/types";

/**
 * Pure checkout pricing for the till preview.
 *
 * The server recomputes every figure at sale time (it is the source of
 * truth for money); this function only mirrors the same arithmetic so the
 * cashier sees the amount that will be charged. It lives outside React so
 * the rules — loyalty tier discount, points redemption caps, service
 * charge, VAT base — can be unit-tested without rendering the POS.
 */

export interface CheckoutPricingInput {
  cart: CartItem[];
  discount: number;
  pointsToRedeem: number;
  businessSettings: BusinessSettingsRecord | null | undefined;
  selectedCustomer: CustomerRecord | null | undefined;
}

export interface CheckoutPricing {
  subtotal: number;
  loyaltyDiscount: number;
  availableLoyaltyPoints: number;
  redemptionRate: number;
  redemptionDiscount: number;
  maxRedeemablePoints: number;
  taxRate: number;
  taxAmount: number;
  serviceCharge: number;
  serviceChargeRate: number;
  taxableBase: number;
  finalTotal: number;
  discountAllowance: DiscountAllowance;
}

const finiteOrZero = (value: unknown): number => {
  const raw = Number(value);
  return Number.isFinite(raw) ? raw : 0;
};

export function computeCheckoutPricing(input: CheckoutPricingInput): CheckoutPricing {
  const { cart, pointsToRedeem, selectedCustomer } = input;
  const businessSettings = input.businessSettings ?? null;
  const manualDiscount = Math.max(0, finiteOrZero(input.discount));

  const subtotal = cart.reduce(
    (sum, item) => sum + Number(item.price || 0) * Number(item.quantity || 1),
    0,
  );

  const taxRate = finiteOrZero(
    businessSettings?.tax_rate ??
      businessSettings?.taxRate ??
      businessSettings?.vat_rate ??
      businessSettings?.vatRate ??
      0,
  );

  const loyaltyEnabled = Boolean(businessSettings?.loyalty_settings?.enabled);

  // A guest sale has no customer record, so there is no tier to apply. The
  // server computes the same discount from the resolved customer id.
  let loyaltyDiscount = 0;
  if (loyaltyEnabled && selectedCustomer) {
    // The tier comes from the visit count, so the badge and the price
    // always agree — and a customer whose stored tier name is stale still
    // gets the discount they actually qualify for.
    const tier = resolveCustomerTier(
      selectedCustomer,
      businessSettings?.loyalty_settings,
    );
    if (tier?.discount_percent) {
      loyaltyDiscount = (subtotal * Number(tier.discount_percent)) / 100;
    }
  }

  const availableLoyaltyPointsRaw = Number(
    selectedCustomer?.loyalty_points ?? selectedCustomer?.loyaltyPoints ?? 0,
  );
  const availableLoyaltyPoints =
    Number.isFinite(availableLoyaltyPointsRaw) && availableLoyaltyPointsRaw > 0
      ? availableLoyaltyPointsRaw
      : 0;

  const redemptionRate = loyaltyEnabled
    ? finiteOrZero(
        businessSettings?.loyalty_settings?.redemption_rate ??
          businessSettings?.loyalty_settings?.redemptionRate ??
          0,
      )
    : 0;

  const maxByAmount = Math.max(0, subtotal - manualDiscount - loyaltyDiscount);

  let redemptionDiscount = 0;
  let maxRedeemablePoints = 0;
  if (loyaltyEnabled && selectedCustomer && redemptionRate > 0) {
    maxRedeemablePoints = Math.max(
      0,
      Math.min(
        availableLoyaltyPoints,
        Number((maxByAmount / redemptionRate).toFixed(2)),
      ),
    );
    const requested = Math.max(0, finiteOrZero(pointsToRedeem));
    if (requested > 0) {
      const value = Math.min(
        requested * redemptionRate,
        maxByAmount,
        availableLoyaltyPoints * redemptionRate,
      );
      redemptionDiscount = value > 0 ? Number(value.toFixed(2)) : 0;
    }
  }

  // Service charge (owner financial rule, mirrored to business_settings so
  // the till can price it): % of the post-discount amount.
  const serviceChargeRateRaw = finiteOrZero(
    businessSettings?.service_charge_rate ??
      businessSettings?.serviceChargeRate ??
      0,
  );
  const serviceChargeRate = serviceChargeRateRaw > 0 ? serviceChargeRateRaw : 0;
  const serviceChargeTaxable = Boolean(
    businessSettings?.service_charge_taxable ??
      businessSettings?.serviceChargeTaxable ??
      false,
  );

  const taxableBase = Math.max(
    0,
    subtotal - manualDiscount - loyaltyDiscount - redemptionDiscount,
  );
  // Rates are percentages, always: the server divides by 100 without any
  // heuristic (pos_checkout_service.calculate_totals). The old "<= 1 means a
  // fraction" guess turned a 1% rate into 100% here while the server charged
  // 1%, so the preview and the quote disagreed on the same sale.
  const serviceChargeRateFraction = serviceChargeRate / 100;
  const serviceCharge = taxableBase * serviceChargeRateFraction;

  const taxRateFraction = taxRate / 100;
  const taxAmount =
    (taxableBase + (serviceChargeTaxable ? serviceCharge : 0)) * taxRateFraction;

  const finalTotal = Math.max(
    0,
    subtotal - manualDiscount - loyaltyDiscount - redemptionDiscount + taxAmount + serviceCharge,
  );

  return {
    subtotal,
    loyaltyDiscount,
    availableLoyaltyPoints,
    redemptionRate,
    redemptionDiscount,
    maxRedeemablePoints,
    taxRate,
    taxAmount,
    serviceCharge,
    serviceChargeRate,
    taxableBase,
    finalTotal,
    discountAllowance: cashierDiscountAllowance(businessSettings, subtotal),
  };
}

/**
 * The owner's default tender (financial_rules.defaultPaymentMethod,
 * mirrored to business_settings.defaultPaymentMethod) mapped into the
 * till's payment vocabulary: mada settles on the card rail and instapay
 * is the bank-transfer rail, mirroring the backend aliases. Anything
 * unknown falls back to cash — the preselect must never break checkout.
 */
export function normalizeDefaultPaymentMethod(
  value: unknown,
): PaymentMethod {
  const method = String(value ?? "").trim().toLowerCase();
  if (method === "card" || method === "mada" || method === "bank_card") {
    return "card";
  }
  if (method === "wallet" || method === "vodafone_cash") return "wallet";
  if (method === "instapay" || method === "bank_transfer") {
    return "bank_transfer";
  }
  return "cash";
}

/** Read the mirrored default tender off a business-settings payload. */
export function ownerDefaultPaymentMethod(
  businessSettings: BusinessSettingsRecord | null | undefined,
): PaymentMethod {
  return normalizeDefaultPaymentMethod(
    businessSettings?.default_payment_method ??
      businessSettings?.defaultPaymentMethod,
  );
}
