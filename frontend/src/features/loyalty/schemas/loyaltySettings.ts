import { z } from "zod";

import { LOYALTY_LIMITS } from "@/features/loyalty/utils/loyaltyHelpers";

type Translate = (key: string, options?: Record<string, unknown>) => string;

/**
 * Zod schema for the loyalty settings form. Rules and messages mirror
 * `validateLoyaltySettings` (the legacy hand-written validator) exactly:
 * tier name/uniqueness/ordering checks are cross-field, so they live in
 * `superRefine` with the same localized messages the toast showed before.
 */
export function buildLoyaltySettingsSchema(t: Translate) {
  const inRange = (min: number, max: number) => (value: number) =>
    Number.isFinite(value) && value >= min && value <= max;

  return z
    .object({
      enabled: z.boolean(),
      points_per_egp: z
        .number()
        .refine(
          inRange(LOYALTY_LIMITS.pointsPerEgpMin, LOYALTY_LIMITS.pointsPerEgpMax),
          t("loyalty.validation.earnRateRange", {
            min: LOYALTY_LIMITS.pointsPerEgpMin,
            max: LOYALTY_LIMITS.pointsPerEgpMax,
          }),
        ),
      redemption_rate: z
        .number()
        .refine(
          inRange(LOYALTY_LIMITS.redemptionMin, LOYALTY_LIMITS.redemptionMax),
          t("loyalty.validation.redeemRange", {
            min: LOYALTY_LIMITS.redemptionMin,
            max: LOYALTY_LIMITS.redemptionMax,
          }),
        ),
      points_expiry_months: z
        .number()
        .refine(
          (value) =>
            Number.isFinite(Math.floor(value)) &&
            Math.floor(value) >= 0 &&
            Math.floor(value) <= LOYALTY_LIMITS.expiryMonthsMax,
          t("loyalty.validation.expiryRange", { max: LOYALTY_LIMITS.expiryMonthsMax }),
        ),
      tiers: z
        .array(
          z.object({
            name: z
              .string()
              .trim()
              .min(1, t("loyalty.validation.nameRequired"))
              .max(
                LOYALTY_LIMITS.tierNameMax,
                t("loyalty.validation.nameTooLong", { max: LOYALTY_LIMITS.tierNameMax }),
              ),
            min_visits: z.number(),
            discount_percent: z.number(),
            color: z.string(),
          }),
        )
        .min(1, t("loyalty.validation.tierRequired"))
        .max(LOYALTY_LIMITS.tiersMax, t("loyalty.maxTiersReached")),
    })
    .superRefine((settings, ctx) => {
      const seen = new Set<string>();
      let prevVisits = -1;
      settings.tiers.forEach((tier, index) => {
        const name = tier.name.trim();
        if (name && seen.has(name)) {
          ctx.addIssue({
            code: "custom",
            path: ["tiers", index, "name"],
            message: t("loyalty.validation.duplicateName", { name }),
          });
        }
        seen.add(name);

        const visits = Math.floor(Number(tier.min_visits));
        if (!Number.isFinite(visits) || visits < 0) {
          ctx.addIssue({
            code: "custom",
            path: ["tiers", index, "min_visits"],
            message: t("loyalty.validation.visitsInvalid", { name }),
          });
          return;
        }
        if (visits <= prevVisits) {
          ctx.addIssue({
            code: "custom",
            path: ["tiers", index, "min_visits"],
            message: t("loyalty.validation.visitsOrder", {
              name,
              visits,
              prev: prevVisits,
            }),
          });
        }
        prevVisits = visits;

        const discount = Number(tier.discount_percent);
        if (!inRange(0, LOYALTY_LIMITS.discountMax)(discount)) {
          ctx.addIssue({
            code: "custom",
            path: ["tiers", index, "discount_percent"],
            message: t("loyalty.validation.discountRange", {
              name,
              max: LOYALTY_LIMITS.discountMax,
            }),
          });
        }
      });
    });
}
