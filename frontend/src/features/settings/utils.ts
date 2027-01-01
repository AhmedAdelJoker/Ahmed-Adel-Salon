import { DEFAULT_PRINT_SETTINGS } from "./constants";
import type { PrintSettings, ShopField } from "./types";

/**
 * Reads the shop identity from an API payload, accepting both the snake_case
 * names the backend persists and the camelCase aliases older responses used.
 * The fallback keeps fields the payload omitted (e.g. when only a logo was
 * updated) instead of blanking them.
 */
export const normalizeShopSettings = (
  data: Record<string, any> = {},
  fallback: Record<string, any> = {},
): Record<string, string> => ({
  salon_name: data.salon_name ?? data.salonName ?? fallback.salon_name ?? "",
  legal_name: data.legal_name ?? data.legalName ?? fallback.legal_name ?? "",
  tax_id: data.tax_id ?? data.taxId ?? fallback.tax_id ?? "",
  business_email: data.business_email ?? data.businessEmail ?? data.email ?? fallback.business_email ?? "",
  shop_phone: data.shop_phone ?? data.shopPhone ?? fallback.shop_phone ?? "",
  shop_whatsapp:
    data.shop_whatsapp ?? data.shopWhatsApp ?? fallback.shop_whatsapp ?? "",
  address: data.address ?? fallback.address ?? "",
  address_country: data.address_country ?? data.addressCountry ?? fallback.address_country ?? "",
  address_city: data.address_city ?? data.addressCity ?? fallback.address_city ?? "",
  address_area: data.address_area ?? data.addressArea ?? fallback.address_area ?? "",
  address_street: data.address_street ?? data.addressStreet ?? fallback.address_street ?? "",
  address_building: data.address_building ?? data.addressBuilding ?? fallback.address_building ?? "",
  address_details: data.address_details ?? data.addressDetails ?? fallback.address_details ?? "",
  logo_url: data.logo_url ?? data.logoUrl ?? fallback.logo_url ?? "",
  logoUrl: data.logoUrl ?? data.logo_url ?? fallback.logoUrl ?? "",
  google_maps_url:
    data.google_maps_url ?? data.googleMapsUrl ?? fallback.google_maps_url ?? "",
  googleMapsUrl:
    data.googleMapsUrl ?? data.google_maps_url ?? fallback.googleMapsUrl ?? "",
  receipt_footer:
    data.receipt_footer ?? data.receiptFooter ?? fallback.receipt_footer ?? "",
  currency: data.currency ?? fallback.currency ?? "EGP",
  // VAT percentage (0–100). Normalized to a string so the number input and
  // the dirty-check both compare consistently; 0 means no tax line.
  tax_rate: String(
    data.tax_rate ?? data.taxRate ?? fallback.tax_rate ?? "0",
  ),
  // Cashier discount limit (read-only here; editable only by the owner's
  // back-office flow). Kept as strings for consistent dirty-check display.
  cashier_discount_limit_type:
    data.cashier_discount_limit_type ??
    data.cashierDiscountLimitType ??
    fallback.cashier_discount_limit_type ??
    "percent",
  cashier_discount_limit_value: String(
    data.cashier_discount_limit_value ??
      data.cashierDiscountLimitValue ??
      fallback.cashier_discount_limit_value ??
      "0",
  ),
  // Monthly sales target (reference only, read-only in this view).
  monthly_revenue_target: String(
    data.monthly_revenue_target ??
      data.monthlyRevenueTarget ??
      fallback.monthly_revenue_target ??
      "0",
  ),
});

export const normalizePrintSettings = (value: unknown): PrintSettings => {
  const raw = (value ?? {}) as Record<string, unknown>;
  return {
    paperWidth: Number(raw.paper_width ?? raw.paperWidth) === 58 ? 58 : 80,
    showLogo: (raw.show_logo ?? raw.showLogo ?? DEFAULT_PRINT_SETTINGS.showLogo) as boolean,
    showTax: (raw.show_tax ?? raw.showTax ?? DEFAULT_PRINT_SETTINGS.showTax) as boolean,
    autoPrint: (raw.auto_print ?? raw.autoPrint ?? DEFAULT_PRINT_SETTINGS.autoPrint) as boolean,
  };
};

/** Mirrors the backend `compose_address` so the preview is what will be saved. */
export const composeAddress = (parts: Record<string, string>): string => {
  const street = (parts.address_street || "").trim();
  const building = (parts.address_building || "").trim();
  const first = [street, building].filter(Boolean).join(" ");
  return [first, parts.address_area, parts.address_city, parts.address_country, parts.address_details]
    .map((value) => String(value || "").trim())
    .filter(Boolean)
    .join("، ");
};

/**
 * Maps an API field name (`shop_phone`, `shopPhone`, …) onto the form field it
 * belongs to, so server validation errors land on the right input.
 */
export const normalizeServerField = (field: string | undefined): ShopField | null => {
  if (!field) return null;
  const compact = field.toLowerCase().replace(/[^a-z]/g, "");
  const map: Record<string, ShopField> = {
    salonname: "salon_name",
    legalname: "legal_name",
    taxid: "tax_id",
    businessemail: "business_email",
    shopphone: "shop_phone",
    shopwhatsapp: "shop_whatsapp",
    address: "address",
    addresscountry: "address_country",
    addresscity: "address_city",
    addressarea: "address_area",
    addressstreet: "address_street",
    addressbuilding: "address_building",
    addressdetails: "address_details",
    logourl: "logo_url",
    googlemapsurl: "google_maps_url",
    receiptfooter: "receipt_footer",
    currency: "currency",
    taxrate: "tax_rate",
  };
  return map[compact] ?? null;
};
