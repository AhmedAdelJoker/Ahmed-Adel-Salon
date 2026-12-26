import { describe, expect, it } from "vitest";

import {
  addItemToCart,
  assignBarberToAll,
  updateCartItemQuantity,
} from "@/features/pos/domain/cart";
import type { CartItem } from "@/features/pos/types";

const labels = { itemFallback: "Item", store: "Store", expertFallback: "Expert" };

const barbers = [
  { id: 7, display_name: "Omar" },
  { id: 8, display_name: "Karim" },
];

const product = { id: 10, name_ar: "Serum", sell_price: 50, quantity: 3 };
const service = { id: 20, name: "Cut", price: 100 };

const baseInput = {
  cart: [] as CartItem[],
  saleMode: "session" as const,
  selectedBarberId: "7",
  barbers,
  products: [product],
  labels,
};

describe("addItemToCart", () => {
  it("collapses a repeated product into one line and caps at shelf stock", () => {
    const first = addItemToCart({ ...baseInput, item: product, type: "product" });
    expect(first.status).toBe("added");
    if (first.status !== "added") return;
    expect(first.cart[0]).toMatchObject({ type: "product", price: 50, barberId: null, stock: 3 });

    const second = addItemToCart({
      ...baseInput,
      cart: first.cart,
      item: product,
      type: "product",
      quantity: 2,
    });
    expect(second.status).toBe("qty_updated");
    expect(second.cart).toHaveLength(1);
    expect(second.cart[0].quantity).toBe(3);

    const capped = addItemToCart({
      ...baseInput,
      cart: second.cart,
      item: product,
      type: "product",
    });
    expect(capped.status).toBe("max_stock");
    expect(capped.cart).toBe(second.cart);
  });

  it("refuses a stocked-out product before it hides in the cart", () => {
    const outcome = addItemToCart({
      ...baseInput,
      item: { ...product, quantity: 0 },
      type: "product",
    });
    expect(outcome.status).toBe("out_of_stock");
    expect(outcome.cart).toHaveLength(0);
  });

  it("requires an expert for services and blocks the same service+barber twice", () => {
    const noBarber = addItemToCart({
      ...baseInput,
      item: service,
      type: "service",
      selectedBarberId: "",
    });
    expect(noBarber.status).toBe("pick_expert_first");

    const first = addItemToCart({ ...baseInput, item: service, type: "service" });
    expect(first.status).toBe("added");
    if (first.status !== "added") return;
    expect(first.cart[0]).toMatchObject({ barberId: 7, barberName: "Omar" });

    const dup = addItemToCart({ ...baseInput, cart: first.cart, item: service, type: "service" });
    expect(dup.status).toBe("already_in_cart");

    const otherBarber = addItemToCart({
      ...baseInput,
      cart: first.cart,
      item: service,
      type: "service",
      selectedBarberId: "8",
    });
    expect(otherBarber.status).toBe("added");
    expect(otherBarber.cart).toHaveLength(2);
  });

  it("sells product-only offers as stock with no expert", () => {
    const offer = {
      id: 30,
      name_ar: "Bundle",
      offer_price: 80,
      offer_products: [{ product_id: 10, quantity: 2 }],
      services: [],
    };
    const outcome = addItemToCart({
      ...baseInput,
      item: offer,
      type: "offer",
      saleMode: "products",
    });
    expect(outcome.status).toBe("added");
    if (outcome.status !== "added") return;
    // Shelf count is floor(3 / 2) = 1 whole bundle.
    expect(outcome.cart[0]).toMatchObject({
      type: "offer",
      isProductOffer: true,
      barberId: null,
      stock: 1,
      price: 80,
    });
  });
});

describe("updateCartItemQuantity / assignBarberToAll", () => {
  const cart: CartItem[] = [
    {
      id: 10,
      uid: "p1",
      name: "Serum",
      price: 50,
      quantity: 3,
      type: "product",
      barberId: null,
      barberName: "Store",
      stock: 3,
    },
    {
      id: 20,
      uid: "s1",
      name: "Cut",
      price: 100,
      quantity: 1,
      type: "service",
      barberId: 7,
      barberName: "Omar",
    },
  ];

  it("clamps quantity at the shelf limit and reports it", () => {
    const outcome = updateCartItemQuantity(cart, "p1", 1);
    expect(outcome.cart[0].quantity).toBe(3);
    expect(outcome.exceededStock).toBe(3);

    const down = updateCartItemQuantity(cart, "p1", -5);
    expect(down.cart[0].quantity).toBe(1);
    expect(down.exceededStock).toBeUndefined();
  });

  it("assigns the expert to services only, never to retail lines", () => {
    const next = assignBarberToAll(cart, barbers[1], 8, labels);
    expect(next[0]).toMatchObject({ barberId: null, barberName: "Store" });
    expect(next[1]).toMatchObject({ barberId: 8, barberName: "Karim" });
  });
});
