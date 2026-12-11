// Inventory Feature Components - Barrel Export
//
// The order matters: the pure helpers come first, so a module that reaches
// back through this barrel for one of them finds an initialized binding rather
// than a module that is still evaluating.
export {
  getCategoryTone,
  getUnitMeta,
  getAvailablePacks,
  getEstimatedUnitCost,
  getEstimatedUnitPrice,
  getStockValue,
  getStockCost,
  countOption,
  formatCount,
  formatQuantity,
  UNIT_OPTIONS,
  normalizeUnit,
  DEFAULT_FORM,
  DEFAULT_STOCK_FORM,
} from "@/features/inventory/design-tokens";
export type {
  CategoryTone,
  UnitMeta,
  UnitOption,
} from "@/features/inventory/design-tokens";
export * from "@/features/inventory/insights";
export { useInventoryData } from "@/features/inventory/hooks/useInventoryData";
export type { InventoryStats } from "@/features/inventory/hooks/useInventoryData";
export type { InventoryLogRow, InventoryProduct } from "@/features/inventory/types";
export { useInventoryForm } from "@/features/inventory/hooks/useInventoryForm";
export type {
  ProductFormData,
  StockFormData,
} from "@/features/inventory/hooks/useInventoryForm";
export { useInventoryInsights } from "@/features/inventory/hooks/useInventoryInsights";
export { StockBar } from "@/features/inventory/components/StockBar";
export { CategoryChip } from "@/features/inventory/components/CategoryChip";
export { ProductThumb } from "@/features/inventory/components/ProductThumb";
export {
  NATIVE_SELECT_CLASS,
  TEXTAREA_CLASS,
} from "@/features/inventory/components/inventoryClasses";
export { InventorySubNav } from "@/features/inventory/components/InventorySubNav";
export { InventoryHero } from "@/features/inventory/components/InventoryHero";
export { InsightsPanel } from "@/features/inventory/components/InsightsPanel";
export { CategoryChips } from "@/features/inventory/components/CategoryChips";
export { InventoryCard } from "@/features/inventory/components/InventoryCard";
export { InventoryTable } from "@/features/inventory/components/InventoryTable";
export { BulkActionBar } from "@/features/inventory/components/BulkActionBar";
export {
  InventoryCardSkeleton,
  InventoryTableSkeleton,
} from "@/features/inventory/components/Skeletons";
export { FormField } from "@/features/inventory/components/FormField";
export type { FormFieldProps } from "@/features/inventory/components/FormField";
export { ProductFormModal } from "@/features/inventory/components/ProductFormModal";
export type { ProductFormModalProps } from "@/features/inventory/components/ProductFormModal";
export { StockSupplyModal } from "@/features/inventory/components/StockSupplyModal";
export type { StockSupplyModalProps } from "@/features/inventory/components/StockSupplyModal";
export { HistoryModal } from "@/features/inventory/components/HistoryModal";
export type { HistoryModalProps } from "@/features/inventory/components/HistoryModal";
export { ProductDetailsModal } from "@/features/inventory/components/ProductDetailsModal";
export type { ProductDetailsModalProps } from "@/features/inventory/components/ProductDetailsModal";
export {
  printInventoryDocument,
  buildInventoryPrintHtml,
  printPurchaseOrderDocument,
  buildPurchaseOrderHtml,
} from "@/features/inventory/print";
export type {
  InventoryPrintLabels,
  InventoryPrintPayload,
  InventoryPrintRow,
  InventoryPrintStatus,
  PurchaseOrderLabels,
  PurchaseOrderPayload,
  PurchaseOrderRow,
} from "@/features/inventory/print";
