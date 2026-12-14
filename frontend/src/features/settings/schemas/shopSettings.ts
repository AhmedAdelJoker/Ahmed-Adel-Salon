import { z } from "zod";

import { composeAddress } from "@/features/settings/utils";
import type { ShopSettingsState } from "@/features/settings/types";

type Translate = (key: string, options?: Record<string, unknown>) => string;

/**
 * Zod schema for the shop identity form — the single validation contract
 * shared by the React Hook Form resolver (submit-time) and any future
 * per-field validation. Rules mirror the hand-written validator they
 * replaced, including the exact i18n messages, so error summaries, focus
 * order and toasts stay identical; the composed-address length check is a
 * cross-field refinement (`address_details` carries the issue, as before).
 */
export function buildShopSettingsSchema(t: Translate, ot: Translate) {
  const tooLong = (labelKey: string, max: number) =>
    ot("settings.vFieldTooLong", { field: ot(labelKey), max });

  const mapUrlIsHttp = (value: string) =>
    value.trim() === "" || /^https?:\/\//i.test(value.trim());
  const mapUrlLengthOk = (value: string) => value.trim().length <= 1000;

  const taxRateOk = (value: string) => {
    if (value.trim() === "") return true;
    const tax = Number(value);
    return Number.isFinite(tax) && tax >= 0 && tax <= 100;
  };

  return z
    .object({
      salon_name: z
        .string()
        .trim()
        .min(1, ot("settings.vNameRequired"))
        .max(255, ot("settings.vNameTooLong")),
      legal_name: z.string().max(255, tooLong("settings.legalName", 255)).default(""),
      tax_id: z.string().max(100, tooLong("settings.taxId", 100)).default(""),
      business_email: z
        .string()
        .max(255, ot("settings.vEmail"))
        .refine(
          (value) =>
            value.trim() === "" || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()),
          ot("settings.vEmail"),
        )
        .default(""),
      shop_phone: z.string().max(30, ot("settings.vPhoneTooLong")).default(""),
      shop_whatsapp: z.string().max(30, ot("settings.vWhatsappTooLong")).default(""),
      address: z.string().max(500, ot("settings.vAddressTooLong")).default(""),
      address_country: z
        .string()
        .max(100, tooLong("settings.addressPart.country", 100))
        .default(""),
      address_city: z
        .string()
        .max(100, tooLong("settings.addressPart.city", 100))
        .default(""),
      address_area: z
        .string()
        .max(100, tooLong("settings.addressPart.area", 100))
        .default(""),
      address_street: z
        .string()
        .max(200, tooLong("settings.addressPart.street", 200))
        .default(""),
      address_building: z
        .string()
        .max(50, tooLong("settings.addressPart.building", 50))
        .default(""),
      address_details: z
        .string()
        .max(500, tooLong("settings.addressPart.details", 500))
        .default(""),
      logo_url: z.string().default(""),
      logoUrl: z.string().default(""),
      google_maps_url: z
        .string()
        .refine(mapUrlIsHttp, ot("settings.vMapUrl"))
        .refine(mapUrlLengthOk, ot("settings.vMapTooLong"))
        .default(""),
      googleMapsUrl: z.string().default(""),
      receipt_footer: z.string().max(500, ot("settings.vFooterTooLong")).default(""),
      currency: z.string().max(10).default("EGP"),
      tax_rate: z
        .string()
        .refine(taxRateOk, t("pos:settings_tax.invalid"))
        .default("0"),
      cashier_discount_limit_type: z.string().default("percent"),
      cashier_discount_limit_value: z.string().default("0"),
      monthly_revenue_target: z.string().default("0"),
    })
    .superRefine((values, ctx) => {
      const composed = composeAddress(values as unknown as Record<string, string>);
      if (composed.length > 500) {
        ctx.addIssue({
          code: "custom",
          path: ["address_details"],
          message: ot("settings.vAddressTooLong"),
        });
      }
    });
}

export type ShopSettingsFormValues = z.infer<
  ReturnType<typeof buildShopSettingsSchema>
> &
  ShopSettingsState;
