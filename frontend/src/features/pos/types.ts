import type { Dispatch, SetStateAction } from "react";
import type { ID } from "@/types/common";
import type { DiscountAllowance } from "@/features/pos/utils";
import type { WorkingHours } from "@/features/pos/domain/workingHours";

/**
 * Loose record for API payloads whose full contract is owned by the backend.
 *
 * `unknown`, not `any`: a field the UI has not typed yet still cannot be used
 * without narrowing it first. The named views below describe the payloads the
 * POS actually reads; new boundaries should use one of them (or add one)
 * instead of reading arbitrary keys.
 */
export type POSRecord = Record<string, unknown>;

/**
 * Named views over the POS API records that are read most often.
 *
 * Every field is optional because the server envelope varies by endpoint and
 * role; the index signature inherited from POSRecord keeps legacy reads
 * working (as `unknown`) while these names document the fields a screen
 * actually relies on.
 */
export interface LoyaltySettingsRecord extends POSRecord {
  enabled?: boolean;
  redemption_rate?: number;
  redemptionRate?: number;
}

export interface CustomerRecord extends POSRecord {
  customer_id?: ID;
  id?: ID;
  full_name?: string;
  first_name?: string;
  firstName?: string;
  last_name?: string;
  lastName?: string;
  phone?: string;
  second_phone?: string;
  secondPhone?: string;
  loyalty_points?: number;
  loyaltyPoints?: number;
  visits_count?: number;
  visitsCount?: number;
  tier?: string;
  current_tier?: string;
}

export interface ServiceRecord extends POSRecord {
  id?: ID;
  service_id?: ID;
  serviceId?: ID;
  name?: string;
  name_ar?: string;
  nameAr?: string;
  price?: number;
  sell_price?: number;
  category_id?: ID;
  categoryId?: ID;
  duration_minutes?: number;
}

export interface ProductRecord extends POSRecord {
  id?: ID;
  product_id?: ID;
  productId?: ID;
  name?: string;
  name_ar?: string;
  nameAr?: string;
  price?: number;
  sell_price?: number;
  sellPrice?: number;
  stock?: number;
  quantity?: number;
  sku?: string;
  barcode?: string;
  category_id?: ID;
  categoryId?: ID;
}

export interface OfferRecord extends POSRecord {
  id?: ID;
  offer_id?: ID;
  name?: string;
  name_ar?: string;
  nameAr?: string;
  price?: number;
  offer_price?: number;
  offerPrice?: number;
  offer_products?: POSRecord[];
  offer_services?: POSRecord[];
  services?: POSRecord[];
  category_id?: ID;
  categoryId?: ID;
}

export interface CategoryRecord extends POSRecord {
  id?: ID;
  name?: string;
  name_ar?: string;
  nameAr?: string;
}

export interface BarberRecord extends POSRecord {
  id?: ID;
  name?: string;
  full_name?: string;
  fullName?: string;
  display_name?: string;
  displayName?: string;
  serviceIds?: ID[];
  service_ids?: ID[];
}

/**
 * One sellable row of the till catalogue (service, product or offer) as the
 * grid and the cart read it. All three share this view; which invoice line it
 * becomes is decided by the caller, not by the shape.
 */
export interface CatalogItemRecord extends POSRecord {
  id?: ID;
  service_id?: ID;
  serviceId?: ID;
  product_id?: ID;
  productId?: ID;
  offer_id?: ID;
  name?: string;
  name_ar?: string;
  nameAr?: string;
  display_name?: string;
  displayName?: string;
  price?: number;
  sell_price?: number;
  sellPrice?: number;
  offer_price?: number;
  offerPrice?: number;
  original_price?: number;
  originalPrice?: number;
  offer_price_original?: number;
  stock?: number;
  quantity?: number;
  sku?: string;
  barcode?: string;
  duration?: number;
  duration_minutes?: number;
  durationMinutes?: number;
  included_items?: string[];
  includedItems?: string[];
  category?: string;
  category_name?: string;
  categoryName?: string;
  category_id?: ID;
  categoryId?: ID;
  isProductOffer?: boolean;
  offer_products?: CatalogItemRecord[];
  services?: CatalogItemRecord[];
}

export interface AppointmentServiceRecord extends POSRecord {
  id?: ID;
  service_id?: ID;
  serviceId?: ID;
  service_name_snapshot?: string;
  service_name?: string;
  serviceName?: string;
  name?: string;
  price_snapshot?: number;
  price?: number;
  unit_price?: number;
  unitPrice?: number;
  duration_snapshot_minutes?: number;
  durationSnapshotMinutes?: number;
  duration_minutes?: number;
}

export interface ReadyAppointmentRecord extends POSRecord {
  id?: ID;
  appointment_id?: ID;
  appointmentId?: ID;
  customer_id?: ID | null;
  customerId?: ID | null;
  customer_name?: string;
  customerName?: string;
  customer_phone?: string;
  customerPhone?: string;
  appointment_date?: string;
  appointment_time?: string;
  employee_id?: ID;
  employeeId?: ID;
  barber_id?: ID;
  barberId?: ID;
  employee_name?: string;
  barber_name?: string;
  total_estimated_price?: number;
  total_amount?: number;
  services?: AppointmentServiceRecord[];
}

export interface BusinessSettingsRecord extends POSRecord {
  salon_name?: string;
  shop_phone?: string;
  shop_address?: string;
  address?: string;
  tax_rate?: number;
  taxRate?: number;
  vat_rate?: number;
  vatRate?: number;
  service_charge_rate?: number;
  serviceChargeRate?: number;
  service_charge_taxable?: boolean;
  serviceChargeTaxable?: boolean;
  currency?: string;
  default_payment_method?: string;
  defaultPaymentMethod?: string;
  cashierDiscountLimitType?: string;
  cashier_discount_limit_type?: string;
  cashierDiscountLimitValue?: number;
  cashier_discount_limit_value?: number;
  loyalty_settings?: LoyaltySettingsRecord;
  working_hours?: WorkingHours;
}

export interface ShiftUserRecord extends POSRecord {
  id?: ID;
  full_name?: string;
  username?: string;
}

export interface ShiftRecord extends POSRecord {
  id?: ID;
  shift_id?: ID;
  user_id?: ID;
  status?: string;
  opening_cash?: number;
  expected_closing_cash?: number;
  actual_closing_cash?: number;
  total_sales?: number;
  discount_total?: number;
  opened_at?: string;
  closed_at?: string;
  cashier_name?: string;
  user?: ShiftUserRecord | null;
}

export interface InvoiceItemRecord extends POSRecord {
  id?: ID;
  service_name?: string;
  serviceName?: string;
  product_name?: string;
  productName?: string;
  name?: string;
  quantity?: number;
  qty?: number;
  unit_price?: number | string;
  unitPrice?: number | string;
  total_price?: number | string;
  totalPrice?: number | string;
  barber_name?: string;
  barberName?: string;
  employee_name?: string;
  employeeName?: string;
}

export interface InvoiceRecord extends POSRecord {
  id: ID;
  invoice_id?: ID;
  invoiceId?: ID;
  invoice_no?: string;
  invoiceNo?: string;
  number?: string;
  customer_name?: string;
  customerName?: string;
  total_amount?: number | string;
  totalAmount?: number | string;
  is_voided?: boolean;
  created_at?: string;
  createdAt?: string;
  payment_method?: string;
  paymentMethod?: string;
  items?: InvoiceItemRecord[];
  invoice_items?: InvoiceItemRecord[];
}

/** Canonical till instruments. The backend normalises rail spellings
 * (bank_card, vodafone_cash, instapay, mada) to these ids, so the UI never
 * compares case variants or settlement names. */
export type PaymentMethod = "cash" | "card" | "wallet" | "bank_transfer";

/** The four instruments the invoice endpoint accepts inside a split. */
export type SplitMethod = PaymentMethod;

/** A single-method invoice payment, or a split across instruments. */
export type InvoicePaymentMethod = PaymentMethod | "split";

/**
 * What the till is currently selling.
 *
 * - `idle`     nothing started: the session queue is the main surface.
 * - `products` retail care products and product-only offers; no services and
 *              no barber assignment.
 * - `session`  a reception session loaded into the cart.
 *
 * Walk-in service sales deliberately have no mode: services are sold through
 * a reception session, so every manual sale is a product sale.
 */
export type SaleMode = "idle" | "products" | "session";

/** One row of a split payment. Amount stays a string while the cashier
 * types, so the input never fights the cursor with reformatted numbers. */
export interface SplitLine {
  method: SplitMethod;
  amount: string;
}

/** Everything needed to put a parked sale back exactly as it was. */
export interface HeldSaleSnapshot {
  cart: CartItem[];
  saleMode: SaleMode;
  discount: number;
  discountReason: string;
  pointsToRedeem: number;
  paymentMethod: PaymentMethod;
  isSplitPayment: boolean;
  splitLines: SplitLine[];
  customerName: string;
  customerPhone: string;
  selectedCustomerId: string;
  selectedCustomer: CustomerRecord | null;
  customerMatch: CustomerRecord | null;
  selectedBarberId: string;
  activeAppointmentId: ID | null;
}

export interface HeldSale {
  id: string;
  createdAt: string;
  label: string;
  itemCount: number;
  total: number;
  snapshot: HeldSaleSnapshot;
}

export interface CartItem extends POSRecord {
  id: ID;
  uid: string;
  name: string;
  price: number;
  quantity: number;
  type: string;
  barberId: ID | null;
  barberName: string;
  /** A product-only offer: stock-tracked and never attributed to an expert. */
  isProductOffer?: boolean;
  // Display-only (server is source of truth for money):
  stock?: number;
  durationMinutes?: number;
  sku?: string;
  originalPrice?: number;
  includedItems?: string[];
  categoryName?: string;
}

/**
 * Whether the customer block is ready for checkout, and why not when it is
 * not. `isRegistered` means a real customer record is attached (a loaded
 * session or a phone that matched an existing customer), so the record is the
 * authority and the typed name only has to be non-empty.
 */
export interface CustomerValidation {
  valid: boolean;
  message: string | null;
  isRegistered: boolean;
  nameParts: number;
}

export interface POSContextValue {
  categories: CategoryRecord[];
  services: ServiceRecord[];
  products: ProductRecord[];
  offers: OfferRecord[];
  /** Active offers made only of products: sold like retail stock, no expert. */
  productOffers: OfferRecord[];
  barbers: BarberRecord[];
  readyAppointments: ReadyAppointmentRecord[];
  businessSettings: BusinessSettingsRecord | null;
  currentShift: ShiftRecord | null;
  setCurrentShift: Dispatch<SetStateAction<ShiftRecord | null>>;
  isShopOpen: boolean;
  refreshBalance: () => Promise<void>;
  loading: boolean;
  readyAppointmentsLoading: boolean;
  shiftLoading: boolean;
  /** Set when the shift check itself failed, as opposed to no shift being open. */
  shiftError: string | null;
  /** Set when the ready-to-pay queue could not be fetched. */
  readyAppointmentsError: string | null;
  /** Set when the sellable catalogue could not be loaded. */
  catalogError: string | null;
  showApprovalModal: boolean;
  setShowApprovalModal: Dispatch<SetStateAction<boolean>>;
  isSubmitting: boolean;
  setIsSubmitting: Dispatch<SetStateAction<boolean>>;
  setLastInvoice: Dispatch<SetStateAction<InvoiceRecord | null>>;
  lastInvoice: InvoiceRecord | null;
  completedCustomerName: string;
  setCompletedCustomerName: Dispatch<SetStateAction<string>>;
  completedBarberName: string;
  setCompletedBarberName: Dispatch<SetStateAction<string>>;
  itemSearchQuery: string;
  setItemSearchQuery: Dispatch<SetStateAction<string>>;
  /** Which kind of sale the till is preparing. */
  saleMode: SaleMode;
  /** Reset the sale and start the product-only manual sale. */
  startSaleMode: (mode: "products", options?: { silent?: boolean }) => void;
  /** Start a product-only quick sale (services only via reception sessions). */
  startQuickSale: () => void;
  /** Load an existing customer's record into the till (from customer file). */
  loadCustomerById: (customerId: ID) => void;
  /** Reset cart/customer state and load a reception session. */
  loadSession: (
    appointment: ReadyAppointmentRecord,
    options?: { notify?: boolean },
  ) => void;
  /** The customer's full name as typed at the till. */
  customerName: string;
  setCustomerName: Dispatch<SetStateAction<string>>;
  /** Optional mobile number used to resolve/attach an existing customer. */
  customerPhone: string;
  setCustomerPhone: Dispatch<SetStateAction<string>>;
  customerLookupLoading: boolean;
  customerLookupError: string | null;
  /** Existing customer resolved from the typed phone, if any. */
  customerMatch: CustomerRecord | null;
  /** Session sales carry the reception customer; their fields are read-only. */
  isCustomerLocked: boolean;
  /** Live validation of the customer block (name + optional phone). */
  customerValidation: CustomerValidation;
  /** Human-readable reason checkout cannot proceed, or null when it can. */
  validateCustomer: () => string | null;
  activeCategory: string;
  setActiveCategory: Dispatch<SetStateAction<string>>;
  categoryTabs: string[];
  filteredItems: CatalogItemRecord[];
  cart: CartItem[];
  setCart: Dispatch<SetStateAction<CartItem[]>>;
  selectedBarberId: string;
  setSelectedBarberId: Dispatch<SetStateAction<string>>;
  selectedCustomerId: string;
  setSelectedCustomerId: Dispatch<SetStateAction<string>>;
  /** An attached customer record (session buyer or phone match). */
  selectedCustomer: CustomerRecord | null;
  discount: number;
  setDiscount: Dispatch<SetStateAction<number>>;
  /** Required by the owner's `requireDiscountReason` rule when discount > 0. */
  discountReason: string;
  setDiscountReason: Dispatch<SetStateAction<string>>;
  /** Manager username typed in the approval dialog (input only). */
  approverUsername: string;
  setApproverUsername: Dispatch<SetStateAction<string>>;
  /**
   * Short-lived, purpose-bound approval token exchanged from the manager's
   * credentials. The password itself never enters POS state or a payload.
   */
  approvalToken: string;
  setApprovalToken: Dispatch<SetStateAction<string>>;
  /**
   * The Idempotency-Key of the sale being submitted. The manager approval
   * token is pinned to it, so one approval can only authorise THIS sale --
   * not a later, larger one within its five-minute window.
   */
  approvalBinding: string;
  setApprovalBinding: Dispatch<SetStateAction<string>>;
  /** The discount a cashier may apply without a manager's approval. */
  discountAllowance: DiscountAllowance;
  loyaltyDiscount: number;
  pointsToRedeem: number;
  setPointsToRedeem: Dispatch<SetStateAction<number>>;
  redemptionDiscount: number;
  availableLoyaltyPoints: number;
  maxRedeemablePoints: number;
  redemptionRate: number;
  paymentMethod: PaymentMethod;
  setPaymentMethod: Dispatch<SetStateAction<PaymentMethod>>;
  activeAppointmentId: ID | null;
  setActiveAppointmentId: Dispatch<SetStateAction<ID | null>>;
  /** Parked sales (hold/resume), newest first. */
  heldSales: HeldSale[];
  /** Park the current sale and start a fresh one. False when cart empty. */
  holdCurrentSale: () => boolean;
  /** Restore a parked sale (auto-holding the current one if needed). */
  resumeHeldSale: (id: string) => boolean;
  discardHeldSale: (id: string) => void;
  isSplitPayment: boolean;
  setIsSplitPayment: Dispatch<SetStateAction<boolean>>;
  /** Dynamic split rows — the till can spread one total across any
   * combination of cash / card / wallet / bank transfer. */
  splitLines: SplitLine[];
  setSplitLines: Dispatch<SetStateAction<SplitLine[]>>;
  subtotal: number;
  finalTotal: number;
  taxRate: number;
  taxAmount: number;
  serviceCharge: number;
  serviceChargeRate: number;
  fetchReadyAppointments: () => Promise<void>;
  fetchShift: () => Promise<void>;
  fetchData: () => Promise<void>;
  addToCart: (item: CatalogItemRecord, type: string) => void;
  removeFromCart: (uid: string) => void;
  resetPOS: (options?: { silent?: boolean; park?: boolean }) => void;
  updateCartItemBarber: (uid: string, newBarberId: ID) => void;
  updateCartItemQuantity: (uid: string, delta: number) => void;
  assignBarberToAll: (barberId: ID) => void;
}

/**
 * Split contexts (perf): the single POSContext value used to be a fresh
 * object on every hook render, so typing a customer phone re-rendered the
 * whole catalogue grid and vice versa. The provider now publishes three
 * memoized partitions — catalogue browsing (changes only on catalog/search/
 * category/mode), the ready-session queue, and the volatile sale state.
 * `saleMode` intentionally lives in both catalog and sale partitions:
 * the header needs it with the sale, the grid needs it with the catalogue.
 */
export type POSCatalogValue = Pick<
  POSContextValue,
  | "categories"
  | "services"
  | "products"
  | "offers"
  | "productOffers"
  | "barbers"
  | "loading"
  | "catalogError"
  | "itemSearchQuery"
  | "setItemSearchQuery"
  | "activeCategory"
  | "setActiveCategory"
  | "categoryTabs"
  | "filteredItems"
  | "saleMode"
  | "fetchData"
  | "addToCart"
>;

export type POSQueueValue = Pick<
  POSContextValue,
  | "readyAppointments"
  | "readyAppointmentsLoading"
  | "readyAppointmentsError"
  | "fetchReadyAppointments"
  | "loadSession"
  | "activeAppointmentId"
>;

export type POSSaleValue = Omit<
  POSContextValue,
  | "categories"
  | "services"
  | "products"
  | "offers"
  | "productOffers"
  | "barbers"
  | "loading"
  | "catalogError"
  | "itemSearchQuery"
  | "setItemSearchQuery"
  | "activeCategory"
  | "setActiveCategory"
  | "categoryTabs"
  | "filteredItems"
  | "fetchData"
  | "addToCart"
  | "readyAppointments"
  | "readyAppointmentsLoading"
  | "readyAppointmentsError"
  | "fetchReadyAppointments"
  | "loadSession"
  | "activeAppointmentId"
>;
