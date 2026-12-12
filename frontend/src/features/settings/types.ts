/**
 * Shared types for the owner settings surface.
 *
 * These were previously declared inline in `pages/owner/Settings.tsx`, which
 * made every consumer of a settings field re-declare its own shape. They live
 * here so the shell, the tab panels and their tests agree on one contract.
 */

export type SettingsTabGroupId = "business" | "experience" | "team";

export type SettingsTabId =
  | "shop"
  | "hours"
  | "services"
  | "website"
  | "loyalty"
  | "users"
  | "security";

/** Editable fields of the shop identity form. */
export type ShopField =
  | "salon_name"
  | "legal_name"
  | "tax_id"
  | "business_email"
  | "shop_phone"
  | "shop_whatsapp"
  | "address"
  | "address_country"
  | "address_city"
  | "address_area"
  | "address_street"
  | "address_building"
  | "address_details"
  | "google_maps_url"
  | "receipt_footer"
  | "tax_rate"
  | "currency"
  | "logo_url";

export type ShopFieldErrors = Partial<Record<ShopField, string>>;

export type ShopSaveState = "idle" | "saving" | "saved" | "error";

/**
 * The local editable copy of the shop identity. Every value is a string: the
 * form binds to inputs, so numbers are kept as their input text and only
 * converted when building the API payload.
 */
export interface ShopSettingsState {
  salon_name: string;
  legal_name: string;
  tax_id: string;
  business_email: string;
  shop_phone: string;
  shop_whatsapp: string;
  address: string;
  address_country: string;
  address_city: string;
  address_area: string;
  address_street: string;
  address_building: string;
  address_details: string;
  logo_url: string;
  logoUrl: string;
  google_maps_url: string;
  googleMapsUrl: string;
  receipt_footer: string;
  currency: string;
  tax_rate: string;
  cashier_discount_limit_type: string;
  cashier_discount_limit_value: string;
  monthly_revenue_target: string;
}

/** Persisted receipt preferences (`business_settings.print_settings`). */
export interface PrintSettings {
  paperWidth: 58 | 80;
  showLogo: boolean;
  showTax: boolean;
  autoPrint: boolean;
}

export type SettingsAuditEntry = {
  id: number;
  action: string;
  description: string;
  created_at?: string | null;
  userName?: string | null;
  fields: string[];
  version: number | null;
};

export type SettingsRevisionEntry = {
  id: number;
  version: number;
  actorName?: string | null;
  created_at?: string | null;
  fields: string[];
};

/** One row of the searchable settings destination list. */
export type SettingsSearchDestination = {
  id: string;
  label: string;
  tab: string;
  fieldId: string | null;
  /** Optional sub-section deep link within the tab (e.g. website sections). */
  section?: string;
};
