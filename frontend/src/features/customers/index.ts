/**
 * Customers feature barrel.
 */
export {
  EMPTY_CUSTOMER_FORM,
  CUSTOMERS_PAGE_SIZE,
  CUSTOMER_FILTER_TABS,
  CUSTOMER_SEGMENTS,
  normalizeCustomerSegment,
} from "@/features/customers/constants";
export type { CustomerSegment } from "@/features/customers/constants";
export {
  customerId,
  getInitials,
  customerName,
  secondPhone,
  getTierInfo,
  normalizeTier,
} from "@/features/customers/utils/customer";
export type {
  Customer,
  CustomerActivityLog,
  CustomerAppointmentLike,
  CustomerDeletedBy,
  CustomerInvoiceSummary,
  CustomerRecordLike,
} from "@/features/customers/types";
export { useCustomersList } from "@/features/customers/hooks/useCustomersList";
export { useCustomerDialogs } from "@/features/customers/hooks/useCustomerDialogs";
export { useCustomerDetailPage } from "@/features/customers/hooks/useCustomerDetailPage";
export { default as CustomerOverviewTab } from "@/features/customers/components/CustomerOverviewTab";
export { default as CustomerAppointmentsTab } from "@/features/customers/components/CustomerAppointmentsTab";
export { default as CustomerInvoicesTab } from "@/features/customers/components/CustomerInvoicesTab";
export { default as CustomerEditDialog } from "@/features/customers/components/CustomerEditDialog";
export { default as BookingModal } from "@/features/customers/components/BookingModal";
export { default as CustomerMiniStat } from "@/features/customers/components/CustomerMiniStat";
export { default as CustomerHeader } from "@/features/customers/components/CustomerHeader";
export { default as CustomerKpis } from "@/features/customers/components/CustomerKpis";
export { default as DuplicatesAlert } from "@/features/customers/components/DuplicatesAlert";
export { default as MergeCustomersDialog } from "@/features/customers/components/MergeCustomersDialog";
export { default as CustomerScopeTabs } from "@/features/customers/components/CustomerScopeTabs";
export { default as CustomerToolbar } from "@/features/customers/components/CustomerToolbar";
export { default as CustomerTable } from "@/features/customers/components/CustomerTable";
export { default as CustomerCards } from "@/features/customers/components/CustomerCards";
export { default as CustomerPagination } from "@/features/customers/components/CustomerPagination";
export { default as CustomerDetailsDialog } from "@/features/customers/components/CustomerDetailsDialog";
export { default as CustomerFormDialog } from "@/features/customers/components/CustomerFormDialog";
export { default as CustomerDeleteDialog } from "@/features/customers/components/CustomerDeleteDialog";
export { importService } from "@/features/customers/services/importService";
