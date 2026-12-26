import { describe, expect, it } from "vitest";
import type { TranslateFn } from "@/i18n";

import { buildShopSettingsSchema } from "@/features/settings/schemas/shopSettings";
import type { ShopSettingsState } from "@/features/settings/types";

const ot = ((key: string, options?: Record<string, unknown>) =>
  options?.field ? `${key}|${options.field}|${options.max}` : key) as unknown as TranslateFn;
const t = ((key: string) => key) as unknown as TranslateFn;

const schema = buildShopSettingsSchema(t, ot);

const valid: ShopSettingsState = {
  salon_name: "صالون الأناقة",
  legal_name: "",
  tax_id: "",
  business_email: "shop@example.com",
  shop_phone: "01000000000",
  shop_whatsapp: "",
  address: "",
  address_country: "مصر",
  address_city: "الإسكندرية",
  address_area: "",
  address_street: "شارع البحر",
  address_building: "",
  address_details: "",
  logo_url: "",
  logoUrl: "",
  google_maps_url: "https://maps.app.goo.gl/abc",
  googleMapsUrl: "",
  receipt_footer: "شكراً لزيارتكم",
  currency: "EGP",
  tax_rate: "14",
  cashier_discount_limit_type: "percent",
  cashier_discount_limit_value: "10",
  monthly_revenue_target: "500000",
};

const issueFor = (result: ReturnType<typeof schema.safeParse>, path: string) =>
  result.success
    ? undefined
    : result.error.issues.find((issue) => issue.path.join(".") === path);

describe("shopSettingsSchema", () => {
  it("accepts a complete valid form", () => {
    expect(schema.safeParse(valid).success).toBe(true);
  });

  it("requires the trade name with the localized message", () => {
    const result = schema.safeParse({ ...valid, salon_name: "  " });
    expect(issueFor(result, "salon_name")?.message).toBe("settings.vNameRequired");
  });

  it("rejects a malformed business email", () => {
    const result = schema.safeParse({ ...valid, business_email: "not-an-email" });
    expect(issueFor(result, "business_email")?.message).toBe("settings.vEmail");
  });

  it("rejects a tax rate outside 0–100", () => {
    const result = schema.safeParse({ ...valid, tax_rate: "150" });
    expect(issueFor(result, "tax_rate")?.message).toBe("pos:settings_tax.invalid");
  });

  it("rejects a non-http map link", () => {
    const result = schema.safeParse({ ...valid, google_maps_url: "ftp://example.com" });
    expect(issueFor(result, "google_maps_url")?.message).toBe("settings.vMapUrl");
  });

  it("flags a composed address over 500 chars on address_details", () => {
    const result = schema.safeParse({
      ...valid,
      address_country: "X".repeat(100),
      address_city: "Y".repeat(100),
      address_area: "Z".repeat(100),
      address_street: "S".repeat(200),
      address_building: "B".repeat(50),
      address_details: "D".repeat(500),
    });
    expect(result.success).toBe(false);
    const messages = result.success
      ? []
      : result.error.issues
          .filter((issue) => issue.path.join(".") === "address_details")
          .map((issue) => issue.message);
    expect(messages).toContain("settings.vAddressTooLong");
  });
});
