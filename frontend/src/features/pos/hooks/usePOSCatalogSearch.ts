import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";

import api from "@/services/api";
import { adaptList } from "@/services/apiAdapter";
import { posQueryKeys } from "@/features/pos/api/posQueryKeys";
import { isProductOnlyOffer, offerAvailableUnits } from "@/features/pos/utils";
import type {
  BarberRecord,
  CatalogItemRecord,
  CategoryRecord,
  ProductRecord,
  SaleMode,
} from "@/features/pos/types";

/**
 * Server-side catalogue search for the till.
 *
 * The initial catalogue load stays bounded (first 1000 rows) for instant
 * browsing, but once the cashier types a real query (≥2 chars, debounced
 * 300ms) the search goes to the server: products by name/SKU/category,
 * services and offers by name. Results replace the client-side filter;
 * below 2 characters the locally loaded catalogue filters as before, so
 * short queries never wait on the network. A shop that outgrows the
 * initial 1000-row window stays fully searchable this way.
 */

export interface CatalogSearchOptions {
  query: string;
  saleMode: SaleMode;
  activeCategory: string;
  /** Initially loaded products, used to derive offer shelf counts. */
  loadedProducts: ProductRecord[];
  categories: CategoryRecord[];
  barbers: BarberRecord[];
  selectedBarberId: string;
}

type FetchJson = (path: string, params: Record<string, unknown>) => Promise<unknown>;

const SEARCH_LIMIT = 50;

export async function searchCatalogItems(
  fetchJson: FetchJson,
  options: CatalogSearchOptions,
): Promise<CatalogItemRecord[]> {
  const q = options.query.trim();
  const { saleMode, activeCategory, loadedProducts, categories, barbers, selectedBarberId } =
    options;

  const fetchProducts = async (): Promise<CatalogItemRecord[]> =>
    adaptList(await fetchJson("/products", { q, limit: SEARCH_LIMIT })).map(
      (p: CatalogItemRecord) => ({ ...p, price: p.sell_price ?? p.price ?? 0 }),
    );

  const fetchOffers = async (): Promise<CatalogItemRecord[]> =>
    adaptList(await fetchJson("/offers/active", { q, limit: SEARCH_LIMIT }));

  const withOfferStock = (offer: CatalogItemRecord): CatalogItemRecord =>
    isProductOnlyOffer(offer)
      ? { ...offer, isProductOffer: true, stock: offerAvailableUnits(offer, loadedProducts) }
      : offer;

  if (saleMode === "products") {
    if (activeCategory === "offers") {
      const offers = await fetchOffers();
      return offers.filter(isProductOnlyOffer).map(withOfferStock);
    }
    if (activeCategory === "products") {
      return fetchProducts();
    }
    const [products, offers] = await Promise.all([fetchProducts(), fetchOffers()]);
    return [
      ...products,
      ...offers.filter(isProductOnlyOffer).map(withOfferStock),
    ];
  }

  if (activeCategory === "offers") {
    const offers = await fetchOffers();
    return offers.map(withOfferStock);
  }
  if (activeCategory === "products") {
    return fetchProducts();
  }

  let services = adaptList(
    await fetchJson("/services", { q, limit: SEARCH_LIMIT }),
  ) as CatalogItemRecord[];

  if (selectedBarberId) {
    const barber = barbers.find((b) => String(b.id) === String(selectedBarberId));
    const barberServiceIds = barber?.serviceIds ?? barber?.service_ids;
    if (barber && Array.isArray(barberServiceIds) && barberServiceIds.length > 0) {
      services = services.filter(
        (s) => s.id != null && barberServiceIds.includes(s.id),
      );
    }
  }

  if (activeCategory !== "all") {
    const category = categories.find(
      (c) =>
        c.name === activeCategory ||
        c.name_ar === activeCategory ||
        c.nameAr === activeCategory,
    );
    services = services.filter(
      (s) => String(s.category_id || s.categoryId) === String(category?.id),
    );
  }

  return services;
}

export function usePOSCatalogSearch(options: CatalogSearchOptions) {
  const [debouncedQuery, setDebouncedQuery] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(options.query.trim()), 300);
    return () => clearTimeout(timer);
  }, [options.query]);

  const isSearchActive = debouncedQuery.length >= 2;

  const searchQuery = useQuery({
    queryKey: posQueryKeys.catalogSearch(
      options.saleMode,
      options.activeCategory,
      debouncedQuery,
    ),
    queryFn: () =>
      searchCatalogItems(
        (path, params) => api.get(path, { params }),
        { ...options, query: debouncedQuery },
      ),
    enabled: isSearchActive,
    staleTime: 30_000,
    retry: false,
  });

  return {
    isSearchActive,
    results: searchQuery.data ?? null,
    isSearching: searchQuery.isFetching,
  };
}
