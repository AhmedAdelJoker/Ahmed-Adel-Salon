import {
  useState,
  useEffect,
  useCallback,
  useMemo,
  useRef,
  type SetStateAction,
} from "react";
import { useTranslation } from "react-i18next";
import { toast } from "react-hot-toast";
import { useSocket } from "@/context/SocketContext";
import { useSalon } from "@/context/SalonContext";
import { useAuth } from "@/context/AuthContext";
import { digitsOnly } from "@/features/hr/utils/digits";
import {
  appointmentToCartItems,
  isProductOnlyOffer,
  offerAvailableUnits,
} from "@/features/pos/utils";
import {
  computeCheckoutPricing,
  ownerDefaultPaymentMethod,
} from "@/features/pos/domain/pricing";
import { isWithinWorkingHours } from "@/features/pos/domain/workingHours";
import {
  addItemToCart,
  assignBarberToAll as assignBarberToAllInCart,
  updateCartItemQuantity as updateCartItemQuantityInCart,
} from "@/features/pos/domain/cart";
import { usePOSCatalogQuery } from "@/features/pos/hooks/usePOSCatalogQuery";
import { usePOSCustomerLookup } from "@/features/pos/hooks/usePOSCustomerLookup";
import { usePOSCatalogSearch } from "@/features/pos/hooks/usePOSCatalogSearch";
import { usePOSQueueQuery } from "@/features/pos/hooks/usePOSQueueQuery";
import { usePOSShiftQuery } from "@/features/pos/hooks/usePOSShiftQuery";
import type { ID } from "@/types/common";
import type {
  CatalogItemRecord,
  CustomerRecord,
  InvoiceRecord,
  CartItem,
  CustomerValidation,
  HeldSale,
  HeldSaleSnapshot,
  POSContextValue,
  PaymentMethod,
  ReadyAppointmentRecord,
  SaleMode,
  SplitLine,
} from "@/features/pos/types";

/** Digits only: the phone matcher must not care about spaces or dashes, and
 * Arabic-Indic numerals typed on an Arabic keyboard are the same number. */
const digitsOf = (value: unknown): string => digitsOnly(String(value ?? ""));

export function usePOSLogic(): POSContextValue {
  const { t } = useTranslation("pos");
  const socketContext = useSocket();
  const socket = socketContext?.socket || null;
  const { refreshBalance } = useSalon();
  const { user } = useAuth();

  // Server state via React Query (catalogue / ready queue / open shift).
  // Failure is surfaced in dedicated error fields below so a dead API never
  // reads as an empty till.
  const catalog = usePOSCatalogQuery(t);
  const {
    categories,
    services,
    products,
    offers,
    barbers,
    businessSettings,
    loading,
    catalogError,
    fetchData,
  } = catalog;
  const queue = usePOSQueueQuery(t);
  const {
    readyAppointments,
    readyAppointmentsLoading,
    readyAppointmentsError,
    fetchReadyAppointments,
  } = queue;
  const shift = usePOSShiftQuery(t);
  const { currentShift, setCurrentShift, shiftLoading, shiftError, fetchShift } = shift;

  // UI State
  const [showApprovalModal, setShowApprovalModal] = useState(false);
  const [discountReason, setDiscountReason] = useState("");
  const [approverUsername, setApproverUsername] = useState("");
  const [approvalToken, setApprovalToken] = useState("");
  const [approvalBinding, setApprovalBinding] = useState("");

  // Search & Filtering State
  const [itemSearchQuery, setItemSearchQuery] = useState("");
  // Canonical ids, not display strings: "all"/"offers"/"products" are the
  // three fixed tabs, anything else is a category id from the catalogue.
  // Rendering translates the fixed ones; comparisons below match ids, so the
  // filter survives a language switch (it used to break mid-session when the
  // Arabic literals changed under it).
  const [activeCategory, setActiveCategory] = useState("all");

  // Sale mode decides what the till can sell. Starting or loading a sale
  // always resets the catalogue filter, so the cashier never lands on a tab
  // that does not exist in the new mode (e.g. a product category while a
  // session's services are being sold).
  const [saleMode, setSaleMode] = useState<SaleMode>("idle");

  // Customer block: a mandatory name plus an optional mobile. There is no
  // customer typeahead any more — the phone number is the identity key, and
  // the server resolves it the same way the till previews it here.
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerMatch, setCustomerMatch] = useState<CustomerRecord | null>(null);
  const [customerLookupLoading, setCustomerLookupLoading] = useState(false);
  const [customerLookupError, setCustomerLookupError] = useState<string | null>(
    null,
  );
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerRecord | null>(
    null,
  );
  const [selectedCustomerId, setSelectedCustomerId] = useState("walk_in");

  // Guards the async session-customer fetch: switching sessions quickly must
  // not leave the older response in `selectedCustomer`. (Ref lives in
  // usePOSCustomerLookup; clearSaleState/loadSession bump it via the
  // returned handle below.)

  // Cart/Checkout State
  const [cart, setCart] = useState<CartItem[]>([]);
  const [selectedBarberId, setSelectedBarberId] = useState("");
  const [discount, setDiscount] = useState(0);
  const [pointsToRedeem, setPointsToRedeem] = useState(0);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("cash");

  // Owner default tender preselect: until the cashier picks a method
  // themselves, the till follows business_settings.defaultPaymentMethod
  // (mirrored from the financial rules). The ref keeps the latest
  // settings readable inside the stable reset callbacks below.
  const paymentMethodTouchedRef = useRef(false);
  const businessSettingsRef = useRef(businessSettings);
  useEffect(() => {
    businessSettingsRef.current = businessSettings;
  }, [businessSettings]);
  const getOwnerDefaultPaymentMethod = useCallback(
    () => ownerDefaultPaymentMethod(businessSettingsRef.current),
    [],
  );
  const handleSetPaymentMethod = useCallback(
    (action: SetStateAction<PaymentMethod>) => {
      paymentMethodTouchedRef.current = true;
      setPaymentMethod(action);
    },
    [],
  );
  useEffect(() => {
    if (!paymentMethodTouchedRef.current) {
      setPaymentMethod(ownerDefaultPaymentMethod(businessSettings));
    }
  }, [businessSettings]);
  const [activeAppointmentId, setActiveAppointmentId] =
    useState<ID | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Split Payment State — rows across any combination of the four accepted
  // instruments (cash / card / wallet / bank_transfer), not just cash+card.
  const [isSplitPayment, setIsSplitPayment] = useState(false);
  const [splitLines, setSplitLines] = useState<SplitLine[]>([]);

  // Parked sales, persisted per signed-in user: localStorage is shared by
  // every cashier on the terminal, and one cashier's held sale must never
  // surface under another's session (same lesson as the offline queue).
  const heldStorageKey = (() => {
    const owner = user?.id ?? user?.user_id;
    return owner ? `pos.heldSales.v1:${owner}` : null;
  })();
  const [heldSales, setHeldSales] = useState<HeldSale[]>([]);
  const [heldHydratedKey, setHeldHydratedKey] = useState<string | null>(null);
  useEffect(() => {
    if (!heldStorageKey || heldHydratedKey === heldStorageKey) return;
    try {
      const raw = window.localStorage.getItem(heldStorageKey);
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      setHeldSales(Array.isArray(parsed) ? (parsed as HeldSale[]) : []);
    } catch {
      setHeldSales([]);
    }
    setHeldHydratedKey(heldStorageKey);
  }, [heldStorageKey, heldHydratedKey]);
  useEffect(() => {
    if (!heldStorageKey || heldHydratedKey !== heldStorageKey) return;
    try {
      window.localStorage.setItem(heldStorageKey, JSON.stringify(heldSales));
    } catch {
      // Storage full/blocked: held sales stay in memory for this session.
    }
  }, [heldSales, heldStorageKey, heldHydratedKey]);

  const isCustomerLocked = saleMode === "session";

  const customerLookup = usePOSCustomerLookup({
    customerPhone,
    isCustomerLocked,
    setCustomerMatch,
    setSelectedCustomer,
    setSelectedCustomerId,
    setCustomerName,
    setCustomerPhone,
    setCustomerLookupLoading,
    setCustomerLookupError,
  });
  const { hydrateSessionCustomer, loadCustomerById, sessionCustomerRequest } =
    customerLookup;

  const nameParts = useMemo(
    () => customerName.trim().split(/\s+/).filter(Boolean).length,
    [customerName],
  );

  const isRegisteredBuyer = isCustomerLocked || Boolean(customerMatch);

  const customerValidation = useMemo<CustomerValidation>(() => {
    const name = customerName.trim();
    const phone = customerPhone.trim();

    if (!name) {
      return {
        valid: false,
        message: t("customer.errors.name_required"),
        isRegistered: isRegisteredBuyer,
        nameParts,
      };
    }

    if (phone && digitsOf(phone).length < 7) {
      return {
        valid: false,
        message: t("customer.errors.phone_invalid"),
        isRegistered: isRegisteredBuyer,
        nameParts,
      };
    }

    // A guest/new buyer is identified by name alone, so the name has to carry
    // first / father / family. A loaded session or a matched phone already has
    // an authoritative customer row; the typed name only has to be non-empty.
    if (!isRegisteredBuyer && nameParts < 3) {
      return {
        valid: false,
        message: t("customer.errors.name_three_parts"),
        isRegistered: false,
        nameParts,
      };
    }

    return {
      valid: true,
      message: null,
      isRegistered: isRegisteredBuyer,
      nameParts,
    };
  }, [customerName, customerPhone, isRegisteredBuyer, nameParts, t]);

  const validateCustomer = useCallback(
    () => customerValidation.message,
    [customerValidation.message],
  );

  // Derived Values
  const categoryTabs = useMemo(() => {
    // The manual sale is one catalogue: retail products and product-only
    // offers. Service categories have no meaning here and must not be offered.
    if (saleMode === "products") return ["all", "products", "offers"];
    return [
      "all",
      "offers",
      "products",
      ...categories
        .map((c) => c.name_ar || c.name)
        .filter((name): name is string => Boolean(name)),
    ];
  }, [categories, saleMode]);

  // Product-only offers are retail stock in everything but name: they bundle
  // products, carry no service and no expert, and the invoice still records
  // them as an offer line with the offer price.
  const productOffers = useMemo(
    () =>
      offers
        .filter((offer) => isProductOnlyOffer(offer))
        .map((offer) => ({
          ...offer,
          isProductOffer: true,
          stock: offerAvailableUnits(offer, products),
        })),
    [offers, products],
  );

  const localFilteredItems = useMemo(() => {
    const query = itemSearchQuery.trim().toLowerCase();
    const matches = (item: CatalogItemRecord) =>
      String(item.name_ar || item.nameAr || item.name || "")
        .toLowerCase()
        .includes(query);

    // Manual sale: products and product-only offers, never a service.
    if (saleMode === "products") {
      const collection =
        activeCategory === "offers"
          ? productOffers
          : activeCategory === "products"
            ? products
            : [...products, ...productOffers];
      return collection.filter(matches);
    }

    if (activeCategory === "offers") {
      // Session sales may still add an offer. Product-only offers keep their
      // derived shelf count so the cashier cannot oversell the components.
      return offers
        .map((offer) =>
          isProductOnlyOffer(offer)
            ? {
                ...offer,
                isProductOffer: true,
                stock: offerAvailableUnits(offer, products),
              }
            : offer,
        )
        .filter(matches);
    }

    if (activeCategory === "products") {
      return products.filter(matches);
    }

    // Default to services
    let baseServices = services;

    // Filter by barber if selected
    if (selectedBarberId) {
      const barber = barbers.find(
        (b) => String(b.id) === String(selectedBarberId),
      );
      const barberServiceIds = barber?.serviceIds ?? barber?.service_ids;
      if (barber && barberServiceIds && barberServiceIds.length > 0) {
        baseServices = services.filter((s) =>
          s.id != null && barberServiceIds.includes(s.id),
        );
      }
    }

    return baseServices.filter((s) => {
      const nameMatch = (s.name || s.name_ar || s.nameAr || "")
        .toLowerCase()
        .includes(query);
      if (!nameMatch) return false;
      if (activeCategory === "all") return true;

      const cat = categories.find(
        (c) =>
          c.name === activeCategory ||
          c.name_ar === activeCategory ||
          c.nameAr === activeCategory,
      );
      return String(s.category_id || s.categoryId) === String(cat?.id);
    });
  }, [
    saleMode,
    activeCategory,
    itemSearchQuery,
    services,
    products,
    offers,
    productOffers,
    categories,
    selectedBarberId,
    barbers,
  ]);

  // Server-side search once the query is real (≥2 chars, debounced);
  // shorter queries keep filtering the locally loaded catalogue instantly.
  const catalogSearch = usePOSCatalogSearch({
    query: itemSearchQuery,
    saleMode,
    activeCategory,
    loadedProducts: products,
    categories,
    barbers,
    selectedBarberId,
  });
  const filteredItems =
    catalogSearch.isSearchActive && catalogSearch.results
      ? catalogSearch.results
      : localFilteredItems;

  // Actions — pure cart rules live in domain/cart; the hook only maps
  // outcomes to localized toasts and applies the resulting cart.
  const addToCart = useCallback(
    (item: CatalogItemRecord, type: string, quantity: number = 1) => {
      const outcome = addItemToCart({
        cart,
        item,
        type,
        quantity,
        saleMode,
        selectedBarberId,
        barbers,
        products,
        labels: {
          itemFallback: t("logic.item_fallback"),
          store: t("cart.store"),
          expertFallback: t("cart.expert_fallback"),
        },
      });
      switch (outcome.status) {
        case "added":
          setCart(outcome.cart);
          toast.success(t("logic.added"));
          break;
        case "qty_updated":
          setCart(outcome.cart);
          toast.success(t("logic.qty_updated"));
          break;
        case "pick_expert_first":
          toast.error(t("logic.pick_expert_first"));
          break;
        case "out_of_stock":
          toast.error(t("logic.out_of_stock"));
          break;
        case "max_stock":
          toast.error(t("logic.max_stock", { count: outcome.count }));
          break;
        case "already_in_cart":
          toast.error(t("logic.already_in_cart"));
          break;
      }
    },
    [saleMode, selectedBarberId, barbers, cart, products, t],
  );

  const updateCartItemBarber = useCallback(
    (uid: string, newBarberId: ID) => {
      const barber = barbers.find((b) => String(b.id) === String(newBarberId));
      setCart((prev) =>
        prev.map((item) =>
          item.uid === uid
            ? {
                ...item,
                barberId: newBarberId,
                barberName:
                  barber?.display_name ||
                  barber?.displayName ||
                  barber?.full_name ||
                  barber?.fullName ||
                  t("cart.expert_fallback"),
              }
            : item,
        ),
      );
    },
    [barbers, t],
  );

  const updateCartItemQuantity = useCallback((uid: string, delta: number) => {
    setCart((prev) => {
      const outcome = updateCartItemQuantityInCart(prev, uid, delta);
      if (outcome.exceededStock) {
        toast.error(t("logic.max_stock", { count: outcome.exceededStock }));
      }
      return outcome.cart;
    });
  }, [t]);

  const assignBarberToAll = useCallback(
    (barberId: ID) => {
      if (!barberId) return;
      const barber = barbers.find((b) => String(b.id) === String(barberId));
      if (!barber) return;

      setCart((prev) =>
        assignBarberToAllInCart(prev, barber, barberId, {
          store: t("cart.store"),
          expertFallback: t("cart.expert_fallback"),
        }),
      );
      toast.success(
        t("logic.assigned_all", {
          name: barber.displayName || barber.display_name || t("cart.expert_fallback"),
        }),
      );
    },
    [barbers, t],
  );

  const removeFromCart = useCallback((uid: string) => {
    setCart((prev) => prev.filter((item) => item.uid !== uid));
  }, []);

  /**
   * Wipe every sale-scoped field.
   *
   * One implementation for all three entry points (reset, product sale,
   * quick sale). They used to be three copy-pasted blocks, and the quick
   * sale copy had drifted: it kept the previous discount reason, redeemed
   * points and manager credentials, so a credential entered for one sale
   * was still in context for the next.
   */
  const clearSaleState = useCallback(() => {
    setCart([]);
    setDiscount(0);
    setPointsToRedeem(0);
    setDiscountReason("");
    setApproverUsername("");
    setApprovalToken("");
    setApprovalBinding("");
    setSelectedBarberId("");
    setSelectedCustomerId("walk_in");
    setSelectedCustomer(null);
    setCustomerName("");
    setCustomerPhone("");
    setCustomerMatch(null);
    setCustomerLookupError(null);
    paymentMethodTouchedRef.current = false;
    setPaymentMethod(getOwnerDefaultPaymentMethod());
    setIsSplitPayment(false);
    setSplitLines([]);
    setActiveAppointmentId(null);
    setItemSearchQuery("");
    setActiveCategory("all");
    sessionCustomerRequest.current += 1;
  }, [getOwnerDefaultPaymentMethod]);







  // WebSocket Integration
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      try {
        const msg = JSON.parse(event.data);
        if (
          msg.event === "appointment_ready_for_payment" ||
          msg.event === "appointment_status_changed"
        ) {
          fetchReadyAppointments();
          if (msg.event === "appointment_ready_for_payment") {
            toast.success(t("logic.new_session"));
          }
        }
      } catch (err) {
        console.error("WS Parse Error in POS", err);
      }
    };

    socket?.addEventListener("message", handleMessage);
    return () => socket?.removeEventListener("message", handleMessage);
  }, [socket, fetchReadyAppointments, t]);

  const [lastInvoice, setLastInvoice] = useState<InvoiceRecord | null>(null);
  const [completedCustomerName, setCompletedCustomerName] = useState("");
  const [completedBarberName, setCompletedBarberName] = useState("");

  // Derived — preview pricing only; the server recomputes every figure.
  const pricing = useMemo(
    () =>
      computeCheckoutPricing({
        cart,
        discount,
        pointsToRedeem,
        businessSettings,
        selectedCustomer,
      }),
    [cart, discount, pointsToRedeem, businessSettings, selectedCustomer],
  );
  const {
    subtotal,
    loyaltyDiscount,
    availableLoyaltyPoints,
    redemptionRate,
    redemptionDiscount,
    maxRedeemablePoints,
    taxRate,
    taxAmount,
    serviceCharge,
    serviceChargeRate,
    finalTotal,
    discountAllowance,
  } = pricing;

  useEffect(() => {
    setPointsToRedeem(0);
  }, [selectedCustomerId]);

  useEffect(() => {
    setPointsToRedeem((prev) => {
      const max = Math.max(0, Number(maxRedeemablePoints || 0));
      return prev > max ? max : prev;
    });
  }, [maxRedeemablePoints]);

  // ── Held sales (park / resume) ──────────────────────────────────────────
  const takeSaleSnapshot = useCallback((): HeldSaleSnapshot => {
    const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
    return {
      cart: clone(cart),
      saleMode,
      discount,
      discountReason,
      pointsToRedeem,
      paymentMethod,
      isSplitPayment,
      splitLines: clone(splitLines),
      customerName,
      customerPhone,
      selectedCustomerId,
      selectedCustomer: clone(selectedCustomer),
      customerMatch: clone(customerMatch),
      selectedBarberId,
      activeAppointmentId,
    };
  }, [
    cart,
    saleMode,
    discount,
    discountReason,
    pointsToRedeem,
    paymentMethod,
    isSplitPayment,
    splitLines,
    customerName,
    customerPhone,
    selectedCustomerId,
    selectedCustomer,
    customerMatch,
    selectedBarberId,
    activeAppointmentId,
  ]);

  const buildHeldSale = useCallback(
    (snapshot: HeldSaleSnapshot): HeldSale => ({
      id:
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      createdAt: new Date().toISOString(),
      label: snapshot.customerName.trim() || t("checkout.generic_customer"),
      itemCount: snapshot.cart.reduce((sum, item) => sum + Number(item.quantity || 1), 0),
      total: finalTotal,
      snapshot,
    }),
    [finalTotal, t],
  );

  /** Park the sale in progress (if any) without touching the till state. */
  const parkCurrentSale = useCallback((): HeldSale | null => {
    if (cart.length === 0) return null;
    const sale = buildHeldSale(takeSaleSnapshot());
    setHeldSales((prev) => [sale, ...prev]);
    return sale;
  }, [cart.length, buildHeldSale, takeSaleSnapshot]);

  const holdCurrentSale = useCallback((): boolean => {
    if (!parkCurrentSale()) return false;
    clearSaleState();
    setSaleMode("products");
    toast.success(t("held.held_toast"));
    return true;
  }, [parkCurrentSale, clearSaleState, t]);

  const resumeHeldSale = useCallback(
    (id: string): boolean => {
      const target = heldSales.find((sale) => sale.id === id);
      if (!target) return false;

      // Never silently drop the sale in progress: park it first.
      parkCurrentSale();
      setHeldSales((prev) => prev.filter((sale) => sale.id !== id));

      const s = target.snapshot;
      setCart(s.cart);
      setDiscount(s.discount);
      setDiscountReason(s.discountReason);
      setPointsToRedeem(s.pointsToRedeem);
      paymentMethodTouchedRef.current = true;
      setPaymentMethod(s.paymentMethod);
      setIsSplitPayment(s.isSplitPayment);
      setSplitLines(s.splitLines);
      setCustomerName(s.customerName);
      setCustomerPhone(s.customerPhone);
      setSelectedCustomerId(s.selectedCustomerId);
      setSelectedCustomer(s.selectedCustomer);
      setCustomerMatch(s.customerMatch);
      setSelectedBarberId(s.selectedBarberId);
      setActiveAppointmentId(s.activeAppointmentId);
      setSaleMode(s.saleMode === "idle" ? "products" : s.saleMode);
      toast.success(t("held.resumed_toast"));
      return true;
    },
    [heldSales, parkCurrentSale, t],
  );

  const discardHeldSale = useCallback(
    (id: string) => {
      setHeldSales((prev) => prev.filter((sale) => sale.id !== id));
      toast.success(t("held.discarded_toast"));
    },
    [t],
  );

  /**
   * Start a sale mode.
   *
   * A cart already in progress is parked first -- the same never-drop-a-sale
   * policy as startQuickSale/resumeHeldSale. It used to be wiped silently
   * when the cashier switched to the products tab or opened a session.
   */
  const startSaleMode = useCallback(
    (mode: "products", options?: { silent?: boolean }) => {
      const parked = parkCurrentSale();
      clearSaleState();
      setSaleMode(mode);
      if (parked) toast.success(t("held.auto_held_toast"));
      if (!options?.silent) toast.success(t("products_sale.started"));
    },
    [parkCurrentSale, clearSaleState, t],
  );

  /**
   * Load a reception session into the till.
   *
   * The appointment owns the buyer: the name and phone are prefilled from it
   * and shown read-only. The loyalty record is fetched separately because the
   * appointment payload only carries the id and the snapshot name.
   *
   * A different sale in progress is parked first (never silently dropped);
   * re-clicking the session already on the till is a no-op so its in-cart
   * edits survive.
   */
  const loadSession = useCallback(
    (appointment: ReadyAppointmentRecord, options?: { notify?: boolean }) => {
      if (!appointment) return;
      const appointmentId =
        appointment.appointment_id ||
        appointment.appointmentId ||
        appointment.id;
      if (
        activeAppointmentId != null &&
        String(activeAppointmentId) === String(appointmentId)
      ) {
        return;
      }
      const appointmentBarberId =
        appointment.employee_id ||
        appointment.employeeId ||
        appointment.barber_id ||
        appointment.barberId ||
        "";
      const customerId =
        appointment.customer_id ?? appointment.customerId ?? null;
      const snapshotName = String(
        appointment.customer_name ?? appointment.customerName ?? "",
      ).trim();
      const unknownName = t("sessions.unknown_customer");
      const phone = String(
        appointment.customer_phone ?? appointment.customerPhone ?? "",
      ).trim();

      const parked = parkCurrentSale();
      sessionCustomerRequest.current += 1;
      const requestId = sessionCustomerRequest.current;

      setCart(appointmentToCartItems(appointment, barbers, appointmentBarberId));
      setActiveAppointmentId(appointmentId ?? null);
      setSelectedBarberId(appointmentBarberId ? String(appointmentBarberId) : "");
      setSelectedCustomerId(customerId ? String(customerId) : "walk_in");
      setSelectedCustomer(null);
      setCustomerMatch(null);
      setCustomerName(
        snapshotName && snapshotName !== unknownName ? snapshotName : "",
      );
      setCustomerPhone(phone);
      setCustomerLookupError(null);
      setDiscount(0);
      paymentMethodTouchedRef.current = false;
      setPaymentMethod(getOwnerDefaultPaymentMethod());
      setIsSplitPayment(false);
      setSplitLines([]);
      setItemSearchQuery("");
      setActiveCategory("all");
      setSaleMode("session");

      if (customerId) {
        void hydrateSessionCustomer(customerId, requestId);
      }
      if (parked) toast.success(t("held.auto_held_toast"));
      if (options?.notify !== false) {
        toast.success(t("sessions.loaded"));
      }
    },
    [activeAppointmentId, barbers, hydrateSessionCustomer, parkCurrentSale, t],
  );

  /**
   * Wipe every sale-scoped field. Mode returns to the session queue.
   *
   * `park: true` keeps a cart in progress as a held sale first (used when a
   * tab switch abandons the sale); the default is a hard reset after a
   * committed (or queued) sale.
   */
  const resetPOS = useCallback(
    (options?: { silent?: boolean; park?: boolean }) => {
      const parked = options?.park ? parkCurrentSale() : null;
      clearSaleState();
      setSaleMode("idle");
      if (parked) toast.success(t("held.auto_held_toast"));
      if (!options?.silent) toast.success(t("logic.pos_reset"));
    },
    [parkCurrentSale, clearSaleState, t],
  );

  /**
   * Quick sale = product-only sale, no appointment involved.
   *
   * Services are only ever sold through a reception session (which locks
   * the customer and requires an expert per line); the quick path sells
   * shelf stock to whoever is at the till. If a sale is already in
   * progress it is parked (hold) instead of being wiped.
   */
  const startQuickSale = useCallback(() => {
    if (cart.length > 0) {
      holdCurrentSale();
      return;
    }
    clearSaleState();
    setSaleMode("products");
    toast.success(t("logic.quick_sale_started"));
  }, [cart.length, holdCurrentSale, clearSaleState, t]);

  const isShopOpen = useMemo(
    () => isWithinWorkingHours(businessSettings?.working_hours),
    [businessSettings],
  );

  const value: POSContextValue = {
    // Data
    categories,
    services,
    products,
    offers,
    productOffers,
    barbers,
    readyAppointments,
    businessSettings,
    currentShift,
    setCurrentShift,
    isShopOpen,
    refreshBalance,
    // UI State
    loading,
    readyAppointmentsLoading,
    shiftLoading,
    shiftError,
    readyAppointmentsError,
    catalogError,
    showApprovalModal,
    setShowApprovalModal,
    isSubmitting,
    setIsSubmitting,
    setLastInvoice,
    lastInvoice,
    completedCustomerName,
    setCompletedCustomerName,
    completedBarberName,
    setCompletedBarberName,
    itemSearchQuery,
    setItemSearchQuery,
    saleMode,
    startSaleMode,
    startQuickSale,
    loadCustomerById,
    loadSession,
    customerName,
    setCustomerName,
    customerPhone,
    setCustomerPhone,
    customerLookupLoading,
    customerLookupError,
    customerMatch,
    isCustomerLocked,
    customerValidation,
    validateCustomer,
    activeCategory,
    setActiveCategory,
    categoryTabs,
    filteredItems,
    // Cart State
    cart,
    setCart,
    selectedBarberId,
    setSelectedBarberId,
    selectedCustomerId,
    setSelectedCustomerId,
    selectedCustomer,
    discount,
    setDiscount,
    discountReason,
    setDiscountReason,
    approverUsername,
    setApproverUsername,
    approvalToken,
    setApprovalToken,
    approvalBinding,
    setApprovalBinding,
    loyaltyDiscount,
    pointsToRedeem,
    setPointsToRedeem,
    redemptionDiscount,
    availableLoyaltyPoints,
    maxRedeemablePoints,
    redemptionRate,
    paymentMethod,
    setPaymentMethod: handleSetPaymentMethod,
    activeAppointmentId,
    setActiveAppointmentId,
    heldSales,
    holdCurrentSale,
    resumeHeldSale,
    discardHeldSale,
    isSplitPayment,
    setIsSplitPayment,
    splitLines,
    setSplitLines,
    // Derived
    subtotal,
    finalTotal,
    taxRate,
    taxAmount,
    serviceCharge,
    serviceChargeRate,
    discountAllowance,
    // Actions
    fetchReadyAppointments,
    fetchShift,
    fetchData,
    addToCart,
    removeFromCart,
    resetPOS,
    updateCartItemBarber,
    updateCartItemQuantity,
    assignBarberToAll,
  };

  return value;
}

// Alias for task alternative naming
export const usePOSData = usePOSLogic;
