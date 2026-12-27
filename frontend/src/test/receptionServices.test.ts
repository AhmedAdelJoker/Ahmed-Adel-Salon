import { describe, expect, it } from "vitest";
import {
  ALL_SERVICES_CATEGORY,
  filterServicesByCategory,
  serviceCategoryChips,
} from "@/features/reception/utils/services";
import type { ServiceCategoryOption, ServiceOption } from "@/features/reception/types";

const services: ServiceOption[] = [
  { id: 1, name: "قص", category_id: 10, category_name: "Hair" },
  { id: 2, name: "صبغة", category_id: 20, category_name: "Color" },
  { id: 3, name: "تنظيف", category_name: "Hair" },
];
const categories: ServiceCategoryOption[] = [
  { id: 10, name: "Hair" },
  { id: 20, name: "Color" },
];

describe("quick-client service category filter", () => {
  it("returns every service for the stable 'all' sentinel", () => {
    expect(filterServicesByCategory(services, ALL_SERVICES_CATEGORY, categories)).toBe(
      services,
    );
  });

  it("filters by category id, not by the translated label", () => {
    expect(filterServicesByCategory(services, "10", categories).map((s) => s.id)).toEqual([
      1, 3,
    ]);
    expect(filterServicesByCategory(services, "20", categories).map((s) => s.id)).toEqual([
      2,
    ]);
  });

  it("keeps the selection when the interface language changes", () => {
    // The active value is an id; only the chip label is translated.
    const arabic = serviceCategoryChips(categories, "الكل");
    const english = serviceCategoryChips(categories, "All");
    expect(arabic.map((c) => c.value)).toEqual(english.map((c) => c.value));
    expect(arabic[0].value).toBe(ALL_SERVICES_CATEGORY);
    expect(arabic[1].label).toBe("Hair");
    // A service without category_id still matches through its category name.
    expect(filterServicesByCategory(services, "10", categories)).toContainEqual(
      services[2],
    );
  });

  it("returns nothing for an unknown category instead of everything", () => {
    expect(filterServicesByCategory(services, "999", categories)).toEqual([]);
  });
});
