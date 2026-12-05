/**
 * POS feature barrel.
 * Re-exports types, hook logic and context provider.
 */
export * from "@/features/pos/types";
export { usePOSLogic, usePOSData } from "@/features/pos/hooks/usePOSLogic";
export {
  POSContext,
  POSCatalogContext,
  POSQueueContext,
  POSProvider,
  usePOS,
  usePOSCatalog,
  usePOSQueue,
} from "@/features/pos/POSContext";
export {
  triggerSuccessEffect,
  isOpenShiftStatus,
  appointmentToCartItems,
  isProductOnlyOffer,
  offerAvailableUnits,
  cartLineNeedsExpert,
} from "@/features/pos/utils";
export * from "@/features/pos/components";
