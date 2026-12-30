import {
  isProductOnlyOffer,
  offerAvailableUnits,
} from "@/features/pos/utils";
import type {
  BarberRecord,
  CartItem,
  CatalogItemRecord,
  SaleMode,
} from "@/features/pos/types";

/**
 * Pure cart mutations for the till.
 *
 * The hook used to interleave these decisions with toasts and React state,
 * which made the dedup/stock rules untestable without rendering the POS.
 * Each function returns the next cart plus a small outcome the hook maps
 * to localized feedback. Money rules are unchanged: retail lines
 * (products, product-only offers) collapse and carry no expert; services
 * are per-barber lines; service offers collapse.
 */

export interface CartLabels {
  itemFallback: string;
  store: string;
  expertFallback: string;
}

export type AddToCartOutcome =
  | { status: "added"; cart: CartItem[] }
  | { status: "qty_updated"; cart: CartItem[] }
  | { status: "pick_expert_first"; cart: CartItem[] }
  | { status: "out_of_stock"; cart: CartItem[] }
  | { status: "max_stock"; cart: CartItem[]; count: number }
  | { status: "already_in_cart"; cart: CartItem[] };

export interface AddToCartInput {
  cart: CartItem[];
  item: CatalogItemRecord;
  type: string;
  quantity?: number;
  saleMode: SaleMode;
  selectedBarberId: string;
  barbers: BarberRecord[];
  products: CatalogItemRecord[];
  labels: CartLabels;
}

const barberDisplayName = (barber: BarberRecord | undefined, fallback: string): string =>
  barber?.display_name ||
  barber?.displayName ||
  barber?.full_name ||
  barber?.fullName ||
  fallback;

export function addItemToCart(input: AddToCartInput): AddToCartOutcome {
  const { cart, item, type, saleMode, selectedBarberId, barbers, products, labels } = input;
  const quantity = input.quantity ?? 1;

  const isProductOffer = type === "offer" && isProductOnlyOffer(item);
  const itemType =
    saleMode === "products" ? (isProductOffer ? "offer" : "product") : type;
  const isStocked = itemType === "product" || isProductOffer;

  if ((itemType === "service" || itemType === "offer") && !isProductOffer) {
    if (!selectedBarberId) {
      return { status: "pick_expert_first", cart };
    }
  }

  const id =
    item.id ||
    item.service_id ||
    item.productId ||
    item.product_id ||
    item.offer_id ||
    "";

  const stock = isProductOffer
    ? offerAvailableUnits(item, products)
    : Number(item.quantity ?? item.stock ?? 0);
  const reqQty = Math.max(1, Math.floor(Number(quantity) || 1));

  if (isStocked) {
    if (stock <= 0) return { status: "out_of_stock", cart };
    if (reqQty > stock) return { status: "max_stock", cart, count: Math.floor(stock) };
  }

  const barber = barbers.find((b) => String(b.id) === String(selectedBarberId));

  const unitPrice = Number(
    item.price || item.sell_price || item.sellPrice || item.offer_price || item.offerPrice || 0,
  );

  const name =
    item.name_ar ||
    item.nameAr ||
    item.name ||
    item.display_name ||
    item.displayName ||
    labels.itemFallback;

  if (isStocked) {
    const existing = cart.find(
      (c) => String(c.id) === String(id) && c.type === itemType,
    );
    if (existing) {
      const newQty = (existing.quantity || 1) + reqQty;
      if (newQty > stock) {
        return { status: "max_stock", cart, count: Math.floor(stock) };
      }
      return {
        status: "qty_updated",
        cart: cart.map((c) => (c.uid === existing.uid ? { ...c, quantity: newQty } : c)),
      };
    }
  } else if (itemType === "service") {
    const dup = cart.find(
      (c) =>
        String(c.id) === String(id) &&
        c.type === itemType &&
        String(c.barberId) === String(barber?.id ?? ""),
    );
    if (dup) return { status: "already_in_cart", cart };
  } else if (cart.some((c) => String(c.id) === String(id) && c.type === itemType)) {
    return { status: "already_in_cart", cart };
  }

  return {
    status: "added",
    cart: [
      ...cart,
      {
        id,
        uid: `${itemType}-${id}-${Date.now()}`,
        name,
        price: unitPrice,
        quantity: reqQty,
        type: itemType,
        isProductOffer: isProductOffer || undefined,
        barberId: isStocked ? null : barber?.id || null,
        barberName: isStocked ? labels.store : barberDisplayName(barber, labels.store),
        stock: isStocked ? stock : undefined,
        durationMinutes:
          item.duration_minutes || item.durationMinutes || item.duration || undefined,
        sku: item.sku || undefined,
        originalPrice:
          item.original_price || item.originalPrice || item.offer_price_original || undefined,
        includedItems: item.included_items || item.includedItems || undefined,
        categoryName: item.category || item.category_name || item.categoryName || undefined,
      },
    ],
  };
}

export interface QuantityOutcome {
  cart: CartItem[];
  /** Shelf limit hit while stepping up, when the quantity was clamped. */
  exceededStock?: number;
}

export function updateCartItemQuantity(
  cart: CartItem[],
  uid: string,
  delta: number,
): QuantityOutcome {
  let exceededStock: number | undefined;
  const nextCart = cart.map((item) => {
    if (item.uid !== uid) return item;
    const stock = Number(item.stock ?? 0);
    const current = Number(item.quantity || 1);
    let next = current + delta;
    if (next < 1) next = 1;
    const isStocked = item.type === "product" || item.isProductOffer;
    if (isStocked && stock > 0 && next > stock) {
      exceededStock = Math.floor(stock);
      next = stock;
    }
    return { ...item, quantity: next };
  });
  return { cart: nextCart, exceededStock };
}

export function assignBarberToAll(
  cart: CartItem[],
  barber: BarberRecord,
  barberId: CartItem["barberId"],
  labels: Pick<CartLabels, "store" | "expertFallback">,
): CartItem[] {
  const expertName = barberDisplayName(barber, labels.expertFallback);
  return cart.map((item) => {
    // Products and product-only offers never carry an expert; assigning
    // one must not make a retail line look like a service.
    const retail = item.type === "product" || item.isProductOffer;
    return {
      ...item,
      barberId: retail ? null : barberId,
      barberName: retail ? labels.store : expertName,
    };
  });
}
