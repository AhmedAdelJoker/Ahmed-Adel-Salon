/**
 * Service-category filtering for the quick-client dialog.
 *
 * The selected category used to be stored as its *translated* label, so
 * switching language while the dialog was open made the comparison fail and
 * the list went empty. The selection is now a stable id ("all" or the
 * category's id) and the label is only resolved when rendering.
 */
import type { ServiceCategoryOption, ServiceOption } from "@/features/reception/types";

export const ALL_SERVICES_CATEGORY = "all";

export interface ServiceCategoryChip {
  value: string;
  label: string;
}

export function serviceCategoryChips(
  categories: ServiceCategoryOption[],
  allLabel: string,
): ServiceCategoryChip[] {
  return [
    { value: ALL_SERVICES_CATEGORY, label: allLabel },
    ...(categories || []).map((category) => ({
      value: String(category.id),
      label: category.name,
    })),
  ];
}

export function filterServicesByCategory(
  services: ServiceOption[],
  activeCategory: string,
  categories: ServiceCategoryOption[] = [],
): ServiceOption[] {
  if (!activeCategory || activeCategory === ALL_SERVICES_CATEGORY) {
    return services;
  }
  const category = categories.find(
    (item) => String(item.id) === String(activeCategory),
  );
  return services.filter(
    (service) =>
      String(service.category_id) === String(activeCategory) ||
      (category?.name != null && service.category_name === category.name),
  );
}
