import type { CatalogItemRecord } from "@/features/pos/types";

/**
 * Barcode/SKU lookup for scanner input.
 *
 * Scanners act as keyboards: the POS hook detects a fast burst ending in
 * Enter, and this pure matcher resolves the code against the loaded
 * catalogue. Matching is exact after normalization (trim, uppercase,
 * strip separators), products first because `sku` is unique there.
 */

export type ScannableKind = "product" | "offer";

export interface ScannableMatch {
  kind: ScannableKind;
  item: CatalogItemRecord;
}

const CODE_FIELDS = ["sku", "barcode", "ean", "code", "product_code"] as const;

export function normalizeScanCode(value: unknown): string {
  return String(value ?? "")
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, "");
}

export function scanCodesOf(item: CatalogItemRecord): string[] {
  return CODE_FIELDS.map((field) => normalizeScanCode(item[field])).filter(Boolean);
}

export function findScannableItem(
  products: CatalogItemRecord[],
  productOffers: CatalogItemRecord[],
  rawCode: string,
): ScannableMatch | null {
  const code = normalizeScanCode(rawCode);
  if (!code) return null;

  const product = products.find((item) => scanCodesOf(item).includes(code));
  if (product) return { kind: "product", item: product };

  const offer = productOffers.find((item) => scanCodesOf(item).includes(code));
  if (offer) return { kind: "offer", item: offer };

  return null;
}

/**
 * True when key intervals look like scanner output rather than typing:
 * at least two intervals averaging under 80ms (scanners typically burst
 * at 10–40ms per character; fast human typing rarely sustains <80ms).
 */
export function isScanBurst(intervalsMs: number[]): boolean {
  if (intervalsMs.length < 2) return false;
  const total = intervalsMs.reduce((sum, value) => sum + value, 0);
  return total / intervalsMs.length < 80;
}
