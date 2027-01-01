import { describe, expect, it, vi } from "vitest";

import { searchCatalogItems } from "@/features/pos/hooks/usePOSCatalogSearch";

const loadedProducts = [
  { id: 10, name: "Serum", sku: "SER-1", sell_price: 50, quantity: 10 },
];

const base = {
  query: "ser",
  saleMode: "products" as const,
  activeCategory: "all",
  loadedProducts,
  categories: [],
  barbers: [],
  selectedBarberId: "",
};

describe("searchCatalogItems", () => {
  it("products mode 'all' combines product hits and product-only offers", async () => {
    const fetchJson = vi.fn(async (path: string) => {
      if (path === "/products") return { data: loadedProducts };
      if (path === "/offers/active") {
        return {
          data: [
            {
              id: 30,
              name_ar: "باقة",
              offer_price: 80,
              offer_products: [{ product_id: 10, quantity: 1 }],
              services: [],
            },
            {
              id: 31,
              name_ar: "عرض خدمة",
              offer_price: 90,
              offer_products: [],
              services: [{ service_id: 1 }],
            },
          ],
        };
      }
      return { data: [] };
    });

    const results = await searchCatalogItems(fetchJson, base);

    expect(results).toHaveLength(2);
    expect(results[0]).toMatchObject({ id: 10, price: 50 });
    expect(results[1]).toMatchObject({ id: 30, isProductOffer: true, stock: 10 });
    expect(fetchJson).toHaveBeenCalledWith("/products", { q: "ser", limit: 50 });
    expect(fetchJson).toHaveBeenCalledWith("/offers/active", { q: "ser", limit: 50 });
  });

  it("session mode filters services by selected barber skills", async () => {
    const fetchJson = vi.fn(async () => ({
      data: [
        { id: 1, name: "Cut", category_id: 5 },
        { id: 2, name: "Color", category_id: 5 },
      ],
    }));

    const results = await searchCatalogItems(fetchJson, {
      ...base,
      query: "c",
      saleMode: "session",
      barbers: [{ id: 7, service_ids: [2] }],
      selectedBarberId: "7",
    });

    expect(results.map((r) => r.id)).toEqual([2]);
  });

  it("session mode filters services by active category name", async () => {
    const fetchJson = vi.fn(async () => ({
      data: [
        { id: 1, name: "Cut", category_id: 5 },
        { id: 2, name: "Color", category_id: 6 },
      ],
    }));

    const results = await searchCatalogItems(fetchJson, {
      ...base,
      query: "c",
      saleMode: "session",
      activeCategory: "شعر",
      categories: [{ id: 6, name_ar: "شعر" }],
    });

    expect(results.map((r) => r.id)).toEqual([2]);
  });
});
