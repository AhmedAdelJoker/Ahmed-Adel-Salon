import { describe, expect, it } from "vitest";

import {
  findScannableItem,
  isScanBurst,
  normalizeScanCode,
} from "@/features/pos/domain/barcode";

const products = [
  { id: 1, name: "Serum", sku: "SER-001" },
  { id: 2, name: "Wax", sku: "6221001234567" },
];
const offers = [{ id: 9, name: "Bundle", sku: "BND-9" }];

describe("findScannableItem", () => {
  it("matches SKUs case-insensitively, ignoring separators", () => {
    expect(findScannableItem(products, offers, "ser-001")?.kind).toBe("product");
    expect(findScannableItem(products, offers, " SER001 ")?.kind).toBe("product");
    expect(findScannableItem(products, offers, "6221001234567")?.item.id).toBe(2);
  });

  it("falls back to product-only offers", () => {
    const match = findScannableItem(products, offers, "bnd-9");
    expect(match?.kind).toBe("offer");
    expect(match?.item.id).toBe(9);
  });

  it("returns null for unknown or empty codes", () => {
    expect(findScannableItem(products, offers, "NOPE")).toBeNull();
    expect(findScannableItem(products, offers, "  ")).toBeNull();
    expect(normalizeScanCode(" ab-c 1 ")).toBe("ABC1");
  });
});

describe("isScanBurst", () => {
  it("accepts scanner-speed bursts and rejects human typing", () => {
    expect(isScanBurst([12, 18, 9, 22])).toBe(true);
    expect(isScanBurst([140, 210, 90])).toBe(false);
    expect(isScanBurst([30])).toBe(false);
    expect(isScanBurst([])).toBe(false);
  });
});
