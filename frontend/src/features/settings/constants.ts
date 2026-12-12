import {
  Clock,
  Globe,
  Lock,
  Scissors,
  Store,
  Trophy,
  Users,
  type LucideIcon,
} from "lucide-react";

import type {
  PrintSettings,
  SettingsTabGroupId,
  SettingsTabId,
  ShopField,
} from "./types";

export const SETTINGS_TAB_GROUPS: Array<{ id: SettingsTabGroupId; labelKey: string }> = [
  { id: "business", labelKey: "settings.groupBusiness" },
  { id: "experience", labelKey: "settings.groupExperience" },
  { id: "team", labelKey: "settings.groupTeam" },
];

export type SettingsTabDef = {
  id: SettingsTabId;
  key: string;
  icon: LucideIcon;
  group: SettingsTabGroupId;
};

export const SETTINGS_TABS: SettingsTabDef[] = [
  { id: "shop", key: "settings.tabShop", icon: Store, group: "business" },
  { id: "hours", key: "settings.tabHours", icon: Clock, group: "business" },
  { id: "services", key: "settings.tabServices", icon: Scissors, group: "experience" },
  { id: "website", key: "settings.tabWebsite", icon: Globe, group: "business" },
  { id: "loyalty", key: "settings.tabLoyalty", icon: Trophy, group: "experience" },
  { id: "users", key: "settings.tabUsers", icon: Users, group: "team" },
  { id: "security", key: "settings.tabSecurity", icon: Lock, group: "team" },
];

/** Field order drives validation order, error-summary order and focus targets. */
export const SHOP_FIELD_KEYS: ShopField[] = [
  "salon_name",
  "legal_name",
  "tax_id",
  "business_email",
  "shop_phone",
  "shop_whatsapp",
  "address",
  "address_country",
  "address_city",
  "address_area",
  "address_street",
  "address_building",
  "address_details",
  "google_maps_url",
  "receipt_footer",
  "tax_rate",
  "currency",
  "logo_url",
];

/**
 * Shop fields that participate in the server-side safe merge. Keys are the
 * persisted (snake_case) names used by the backend merge contract.
 */
export const SHOP_MERGE_BASE_FIELDS: ShopField[] = [
  "salon_name",
  "legal_name",
  "tax_id",
  "business_email",
  "shop_phone",
  "shop_whatsapp",
  "address",
  "address_country",
  "address_city",
  "address_area",
  "address_street",
  "address_building",
  "address_details",
  "logo_url",
  "google_maps_url",
  "receipt_footer",
  "currency",
  "tax_rate",
];

/** Structured address inputs: [field, label key, max length]. */
export const ADDRESS_FIELD_PARTS: Array<[ShopField, string, number]> = [
  ["address_country", "settings.addressPart.country", 100],
  ["address_city", "settings.addressPart.city", 100],
  ["address_area", "settings.addressPart.area", 100],
  ["address_street", "settings.addressPart.street", 200],
  ["address_building", "settings.addressPart.building", 50],
  ["address_details", "settings.addressPart.details", 500],
];

/**
 * Translation keys for field labels, shared by the conflict banner and the
 * validation error summary so one field never has two names on screen.
 */
export const SHOP_FIELD_LABEL_KEYS: Partial<Record<ShopField, string>> = {
  salon_name: "settings.tradeName",
  legal_name: "settings.legalName",
  tax_id: "settings.taxId",
  business_email: "settings.businessEmail",
  shop_phone: "settings.contactLabel",
  shop_whatsapp: "settings.whatsappLabel",
  address: "settings.addressLabel",
  address_country: "settings.addressPart.country",
  address_city: "settings.addressPart.city",
  address_area: "settings.addressPart.area",
  address_street: "settings.addressPart.street",
  address_building: "settings.addressPart.building",
  address_details: "settings.addressPart.details",
  logo_url: "settings.logoTitle",
  google_maps_url: "settings.mapsLabel",
  receipt_footer: "settings.footerLabel",
  currency: "settings.currencyLabel",
};

export const DEFAULT_PRINT_SETTINGS: PrintSettings = {
  paperWidth: 80,
  showLogo: true,
  showTax: true,
  autoPrint: false,
};

export const SHOP_DRAFT_STORAGE_KEY = "salonpro:shop-draft:v1";

/** DOM id of a shop field's control, used for labels, errors and focus. */
export const shopFieldDomId = (field: ShopField): string =>
  field === "google_maps_url"
    ? "settings-maps-url"
    : `settings-${field.replace(/_/g, "-")}`;
