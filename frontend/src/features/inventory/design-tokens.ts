import { Box, Droplets } from "lucide-react";
import i18n from "@/i18n";

/**
 * Inventory Feature Design Tokens
 * Derived from the global Midnight Gold Luxury design system (src/styles/index.css)
 * Single source of truth for all inventory-specific design decisions.
 */

/**
 * Translates an inventory key, falling back to the Arabic wording when the
 * key is not in the locale file yet.
 *
 * Resolved at CALL time, never at module load: a label frozen at import time
 * would keep speaking the language the app started in.
 */
const tr = (key: string, fallback: string): string => {
  try {
    return i18n.t(`owner:inventory.${key}`, { defaultValue: fallback });
  } catch {
    return fallback;
  }
};

// ─── Helper Functions ───

/**
 * The category tone: an icon plus the token classes that colour it.
 *
 * This is the ONE definition of a category tone in the feature. It used to
 * exist twice -- here (raw CSS-variable strings) and in `useInventoryData`
 * (a typed `{ Icon, badge, iconClass }`) -- and the two disagreed about what a
 * tone is, so the card and the legacy card coloured the same category
 * differently. The survivor is this one: it speaks Tailwind token classes
 * (`bg-info/10 text-info`), never a raw hex or an inline colour string.
 */
export interface CategoryTone {
  Icon: typeof Droplets | typeof Box;
  /** Human label (already translated). */
  badge: string;
  /** The i18n key behind `badge`, for callers that re-translate themselves. */
  badgeKey?: string;
  /** Token classes for the chip/icon wrapper. */
  iconClass: string;
}

export function getCategoryTone(category?: string | null): CategoryTone {
  const normalized = String(category || "").toLowerCase();
  const isOil =
    normalized.includes("زيت") ||
    normalized.includes("serum") ||
    normalized.includes("سيروم") ||
    normalized.includes("oil");

  if (isOil) {
    return {
      Icon: Droplets,
      badgeKey: "inventory.categoryLiquids",
      badge: tr("categoryLiquids", "سوائل وأمصال"),
      iconClass: "bg-info/10 text-info",
    };
  }
  return {
    Icon: Box,
    badgeKey: "inventory.categoryEssentials",
    badge: tr("categoryEssentials", "منتجات أساسية"),
    iconClass: "bg-accent/10 text-accent",
  };
}

// ─── Units ───

export interface UnitOption {
  /** The value the API stores. */
  value: string;
  /** Everything the API may send for this unit. */
  aliases: string[];
  /** i18n key of the long label (the unit picker). */
  labelKey: string;
  /** i18n key of the short label printed next to a quantity. */
  shortLabelKey: string;
  /** Arabic wording, used until the key exists in the locale files. */
  label: string;
  /** Arabic short wording, used until the key exists in the locale files. */
  shortLabel: string;
}

/**
 * The units the catalogue understands.
 *
 * The labels are keys, not words: a unit printed next to a quantity has to
 * speak the interface language, and the three label fields here are only the
 * fallback until the locale file carries the key.
 */
export const UNIT_OPTIONS: UnitOption[] = [
  {
    value: "g",
    aliases: ["g", "gram", "grams", "جرام", "جم"],
    labelKey: "units.gram",
    shortLabelKey: "units.gramShort",
    label: "جرام",
    shortLabel: "جم",
  },
  {
    value: "ml",
    aliases: ["ml", "mL", "milliliter", "millilitre", "مل", "مللي", "مللي لتر"],
    labelKey: "units.milliliter",
    shortLabelKey: "units.milliliterShort",
    label: "مللي لتر",
    shortLabel: "مل",
  },
  {
    value: "piece",
    aliases: ["piece", "pieces", "pcs", "pc", "قطعة"],
    labelKey: "units.piece",
    shortLabelKey: "units.pieceShort",
    label: "قطعة",
    shortLabel: "قطعة",
  },
];

export function normalizeUnit(value?: string | null): string {
  const raw = String(value || "g")
    .trim()
    .toLowerCase();
  const match = UNIT_OPTIONS.find((option) =>
    option.aliases.some((alias) => alias.toLowerCase() === raw),
  );
  return match?.value || raw || "g";
}

export interface UnitMeta {
  /** The normalised unit value. */
  value: string;
  /** The long label (the unit picker). */
  label: string;
  /** The short label printed next to a quantity. */
  shortLabel: string;
}

/**
 * The unit of a row, in the interface language.
 *
 * The short label is what the screen prints next to a quantity, so it must
 * never be the raw unit string the API happens to send ("g" / "ml" / "piece")
 * and never a word frozen in one language.
 */
export function getUnitMeta(value?: string | null): UnitMeta {
  const normalized = normalizeUnit(value);
  const option = UNIT_OPTIONS.find((entry) => entry.value === normalized);
  if (!option) {
    // An unknown unit keeps its own name: inventing a label for it would
    // misreport what is on the shelf.
    const raw = String(value ?? "").trim();
    const fallback = raw || tr("units.generic", "وحدة");
    return { value: normalized, label: fallback, shortLabel: fallback };
  }
  return {
    value: option.value,
    label: tr(option.labelKey, option.label),
    shortLabel: tr(option.shortLabelKey, option.shortLabel),
  };
}

// ─── Numbers ───

/**
 * One number formatter for the whole feature.
 *
 * The screen used to mix two digit systems: the quantities went through an
 * "ar-EG" formatter (Arabic-Indic digits) while every other number on the
 * page went through the app's "en-US" one (Latin digits), so a stock figure
 * and the money beside it looked like two different pages. Everything here is
 * Latin digits with "en-US" grouping.
 */
export function formatCount(value: unknown, maximumFractionDigits = 1): string {
  const num = Number(value ?? 0);
  if (!Number.isFinite(num)) return "—";
  return num.toLocaleString("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits,
  });
}

/** A quantity with its unit label: "1,234.5 جم". */
export function formatQuantity(
  value: unknown,
  unit?: string | null,
  maximumFractionDigits = 1,
): string {
  const unitMeta = getUnitMeta(unit ?? "g");
  return `${formatCount(value, maximumFractionDigits)} ${unitMeta.shortLabel}`;
}

/**
 * A count for an i18next slot, grouped the way the page groups every number.
 *
 * i18next types `count` as a number because it doubles as the pluralisation
 * key, but this page formats its counts itself, so the grouped string is what
 * has to reach the translation. The locale carries no plural variants for
 * these keys, and a numeric and a string count render identically here.
 */
export function countOption(value: number): number {
  return formatCount(value, 0) as unknown as number;
}

// ─── Stock maths ───

export function getAvailablePacks(product) {
  const quantity = Number(product?.quantity || 0);
  const weight = Number(product?.weight || 0);
  if (weight > 0) return quantity / weight;
  return 0;
}

export function getEstimatedUnitCost(product) {
  const costPrice = Number(product?.cost_price || 0);
  const weight = Number(product?.weight || 0);

  if (weight > 0) return costPrice / weight;
  return costPrice > 0 ? costPrice : 0;
}

export function getEstimatedUnitPrice(product) {
  const sellPrice = Number(product?.sell_price || 0);
  const weight = Number(product?.weight || 0);

  if (weight > 0) return sellPrice / weight;
  return sellPrice > 0 ? sellPrice : 0;
}

/**
 * What one row of stock is worth, in money.
 *
 * Convention (the same one the backend uses in `_unit_cost_of`): `quantity`
 * is in BASE units -- grams, millilitres, pieces -- while `sell_price` and
 * `cost_price` are the price of a PACK. So a row is worth
 * `quantity x (price / weight)`, never `quantity x price`: multiplying grams
 * by the price of a 250g pack overstated the shelf by 250x. A product with no
 * pack size keeps its own price, because there one unit is one pack.
 */
export function getStockValue(product): number {
  const quantity = Number(product?.quantity || 0);
  return quantity * getEstimatedUnitPrice(product);
}

/** The same convention as `getStockValue`, but at the cost price. */
export function getStockCost(product): number {
  const quantity = Number(product?.quantity || 0);
  return quantity * getEstimatedUnitCost(product);
}

// ─── Form defaults ───

export const DEFAULT_FORM = {
  name: "",
  sku: "",
  company_name: "",
  description: "",
  sell_price: "",
  cost_price: "",
  weight: "",
  min_quantity_alert: 5,
  category: "زيوت",
  unit: "g",
};

export const DEFAULT_STOCK_FORM = {
  amount: "",
  note: "",
  create_expense: true,
  purchase_price: "",
  invoice_image_url: "",
  newPack: false,
  newPackWeight: "",
  newPackName: "",
};
