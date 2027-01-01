import { createContext, useContext, useMemo, type ReactNode } from "react";
import { usePOSLogic } from "@/features/pos/hooks/usePOSLogic";
import type {
  POSCatalogValue,
  POSQueueValue,
  POSSaleValue,
} from "@/features/pos/types";

/**
 * Three partitioned contexts over the single usePOSLogic hook:
 * - POSCatalogContext — catalogue lists + browsing state (search/category/
 *   filtered grid). Changes only when the catalogue or browsing changes,
 *   so typing a customer phone no longer re-renders the whole grid.
 * - POSQueueContext — ready-session queue. Changes only when the queue does.
 * - POSContext (sale) — the volatile till state (cart/customer/payment).
 * `usePOS()` keeps returning the sale partition for the many consumers
 * that only need till state; grid/queue consumers subscribe narrower.
 */
export const POSCatalogContext = createContext<POSCatalogValue | null>(null);
export const POSQueueContext = createContext<POSQueueValue | null>(null);
export const POSContext = createContext<POSSaleValue | null>(null);

export const POSProvider = ({ children }: { children: ReactNode }) => {
  const value = usePOSLogic();
  const {
    categories, services, products, offers, productOffers, barbers, loading,
    catalogError, itemSearchQuery, setItemSearchQuery, activeCategory,
    setActiveCategory, categoryTabs, filteredItems, saleMode, fetchData,
    addToCart,
  } = value;
  const catalogValue = useMemo<POSCatalogValue>(
    () => ({
      categories, services, products, offers, productOffers, barbers, loading,
      catalogError, itemSearchQuery, setItemSearchQuery, activeCategory,
      setActiveCategory, categoryTabs, filteredItems, saleMode, fetchData,
      addToCart,
    }),
    [
      categories, services, products, offers, productOffers, barbers, loading,
      catalogError, itemSearchQuery, setItemSearchQuery, activeCategory,
      setActiveCategory, categoryTabs, filteredItems, saleMode, fetchData,
      addToCart,
    ],
  );

  const {
    readyAppointments, readyAppointmentsLoading, readyAppointmentsError,
    fetchReadyAppointments, loadSession, activeAppointmentId,
  } = value;
  const queueValue = useMemo<POSQueueValue>(
    () => ({
      readyAppointments, readyAppointmentsLoading, readyAppointmentsError,
      fetchReadyAppointments, loadSession, activeAppointmentId,
    }),
    [
      readyAppointments, readyAppointmentsLoading, readyAppointmentsError,
      fetchReadyAppointments, loadSession, activeAppointmentId,
    ],
  );

  const {
    currentShift, setCurrentShift, isShopOpen, refreshBalance, shiftLoading,
    shiftError, businessSettings, showApprovalModal, setShowApprovalModal,
    isSubmitting, setIsSubmitting, setLastInvoice, lastInvoice,
    completedCustomerName, setCompletedCustomerName, completedBarberName,
    setCompletedBarberName, startSaleMode, startQuickSale, loadCustomerById,
    customerName, setCustomerName, customerPhone, setCustomerPhone,
    customerLookupLoading, customerLookupError, customerMatch, isCustomerLocked,
    customerValidation, validateCustomer, cart, setCart, selectedBarberId,
    setSelectedBarberId, selectedCustomerId, setSelectedCustomerId,
    selectedCustomer, discount, setDiscount, discountReason, setDiscountReason,
    approverUsername, setApproverUsername, approvalToken, setApprovalToken, approvalBinding, setApprovalBinding, heldSales, holdCurrentSale, resumeHeldSale, discardHeldSale,
    discountAllowance, loyaltyDiscount, pointsToRedeem, setPointsToRedeem,
    redemptionDiscount, availableLoyaltyPoints, maxRedeemablePoints,
    redemptionRate, paymentMethod, setPaymentMethod, isSplitPayment,
    setIsSplitPayment, splitLines, setSplitLines, subtotal, finalTotal,
    taxRate, taxAmount, serviceCharge, serviceChargeRate, fetchShift, removeFromCart, resetPOS,
    updateCartItemBarber, updateCartItemQuantity, assignBarberToAll,
    setActiveAppointmentId,
  } = value;
  const saleValue = useMemo<POSSaleValue>(
    () => ({
      currentShift, setCurrentShift, isShopOpen, refreshBalance, shiftLoading,
      shiftError, businessSettings, saleMode, showApprovalModal,
      setShowApprovalModal, isSubmitting, setIsSubmitting, setLastInvoice,
      lastInvoice, completedCustomerName, setCompletedCustomerName,
      completedBarberName, setCompletedBarberName, startSaleMode, startQuickSale,
      loadCustomerById, customerName, setCustomerName, customerPhone,
      setCustomerPhone, customerLookupLoading, customerLookupError,
      customerMatch, isCustomerLocked, customerValidation, validateCustomer,
      cart, setCart, selectedBarberId, setSelectedBarberId, selectedCustomerId,
      setSelectedCustomerId, selectedCustomer, discount, setDiscount,
      discountReason, setDiscountReason, approverUsername, setApproverUsername,
      approvalToken, setApprovalToken, approvalBinding, setApprovalBinding, heldSales, holdCurrentSale, resumeHeldSale, discardHeldSale, discountAllowance, loyaltyDiscount,
      pointsToRedeem, setPointsToRedeem, redemptionDiscount,
      availableLoyaltyPoints, maxRedeemablePoints, redemptionRate,
      paymentMethod, setPaymentMethod, isSplitPayment, setIsSplitPayment,
      splitLines, setSplitLines, subtotal, finalTotal, taxRate, taxAmount,
      serviceCharge, serviceChargeRate,
      fetchShift, removeFromCart, resetPOS, updateCartItemBarber,
      updateCartItemQuantity, assignBarberToAll, setActiveAppointmentId,
    }),
    [
      currentShift, setCurrentShift, isShopOpen, refreshBalance, shiftLoading,
      shiftError, businessSettings, saleMode, showApprovalModal,
      setShowApprovalModal, isSubmitting, setIsSubmitting, setLastInvoice,
      lastInvoice, completedCustomerName, setCompletedCustomerName,
      completedBarberName, setCompletedBarberName, startSaleMode, startQuickSale,
      loadCustomerById, customerName, setCustomerName, customerPhone,
      setCustomerPhone, customerLookupLoading, customerLookupError,
      customerMatch, isCustomerLocked, customerValidation, validateCustomer,
      cart, setCart, selectedBarberId, setSelectedBarberId, selectedCustomerId,
      setSelectedCustomerId, selectedCustomer, discount, setDiscount,
      discountReason, setDiscountReason, approverUsername, setApproverUsername,
      approvalToken, setApprovalToken, approvalBinding, setApprovalBinding, heldSales, holdCurrentSale, resumeHeldSale, discardHeldSale, discountAllowance, loyaltyDiscount,
      pointsToRedeem, setPointsToRedeem, redemptionDiscount,
      availableLoyaltyPoints, maxRedeemablePoints, redemptionRate,
      paymentMethod, setPaymentMethod, isSplitPayment, setIsSplitPayment,
      splitLines, setSplitLines, subtotal, finalTotal, taxRate, taxAmount,
      serviceCharge, serviceChargeRate,
      fetchShift, removeFromCart, resetPOS, updateCartItemBarber,
      updateCartItemQuantity, assignBarberToAll, setActiveAppointmentId,
    ],
  );

  return (
    <POSCatalogContext.Provider value={catalogValue}>
      <POSQueueContext.Provider value={queueValue}>
        <POSContext.Provider value={saleValue}>{children}</POSContext.Provider>
      </POSQueueContext.Provider>
    </POSCatalogContext.Provider>
  );
};

/** Sale/till state (cart, customer, payment, shift). */
export const usePOS = (): POSSaleValue => {
  const context = useContext(POSContext);
  if (!context) throw new Error("usePOS must be used within a POSProvider");
  return context;
};

/** Catalogue + browsing state (grid). Stable across cart/customer typing. */
export const usePOSCatalog = (): POSCatalogValue => {
  const context = useContext(POSCatalogContext);
  if (!context) throw new Error("usePOSCatalog must be used within a POSProvider");
  return context;
};

/** Ready-session queue state. */
export const usePOSQueue = (): POSQueueValue => {
  const context = useContext(POSQueueContext);
  if (!context) throw new Error("usePOSQueue must be used within a POSProvider");
  return context;
};
