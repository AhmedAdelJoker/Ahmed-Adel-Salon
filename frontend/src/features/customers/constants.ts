/** Customer constants (moved from Customers page). */
export const EMPTY_CUSTOMER_FORM = {
  name: "",
  phone: "",
  phone2: "",
};
export const CUSTOMERS_PAGE_SIZE = 10;

/**
 * Stable filter identity used by state, the URL (`segment=`) and saved views.
 * Display labels come from i18n (`filterTabs.*`) at render time only, so
 * changing a translation or the language never changes what is filtered.
 */
export type CustomerSegment = "all" | "vip" | "regular" | "new";

export const CUSTOMER_SEGMENTS: CustomerSegment[] = [
  "all",
  "vip",
  "regular",
  "new",
];

/** Filter tabs in display order. Values are the stable enum, not labels. */
export const CUSTOMER_FILTER_TABS: CustomerSegment[] = CUSTOMER_SEGMENTS;

// Saved views and bookmarked URLs created before the enum used the Arabic
// display label as the segment value. Keep reading them instead of silently
// dropping a user's saved filter.
const LEGACY_SEGMENT_ALIASES: Record<string, CustomerSegment> = {
  "الكل": "all",
  "منتظم": "regular",
  "جديد": "new",
};

/**
 * Fold a raw segment (URL param, saved-view payload or legacy Arabic label)
 * onto the stable enum. Unknown values fall back to "all" rather than
 * filtering by an arbitrary string.
 */
export function normalizeCustomerSegment(value: unknown): CustomerSegment {
  if (typeof value !== "string") return "all";
  const raw = value.trim();
  const lowered = raw.toLowerCase();
  if ((CUSTOMER_SEGMENTS as string[]).includes(lowered)) {
    return lowered as CustomerSegment;
  }
  // "VIP" is both the legacy label and the enum value (case-folded above).
  return LEGACY_SEGMENT_ALIASES[raw] ?? "all";
}
