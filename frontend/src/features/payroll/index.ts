/**
 * The payroll feature's public interface.
 *
 * Everything outside the feature reaches it through this file; the internals
 * (hooks, services, components) stay private to it.
 */
export { usePayroll, PAGE_SIZES, toNumber } from "@/features/payroll/hooks/usePayroll";
export { usePayrollDischarge } from "@/features/payroll/hooks/usePayrollDischarge";
export { default as PayrollHero } from "@/features/payroll/components/PayrollHero";
export { default as PayrollInsights } from "@/features/payroll/components/PayrollInsights";
export { default as StaffSnapshot } from "@/features/payroll/components/StaffSnapshot";
export { default as PayrollTable } from "@/features/payroll/components/PayrollTable";
export { default as PayrollModals } from "@/features/payroll/components/PayrollModals";
export { DischargePanel } from "@/features/payroll/components/DischargePanel";
export { PAYROLL_CARD_SURFACE } from "@/features/payroll/payrollSurface";
export { PayrollStatusBadge } from "@/features/payroll/components/PayrollStatusBadge";
export { PayrollDensityControl } from "@/features/payroll/components/PayrollDensityControl";
export { PayrollPeriodLockControl } from "@/features/payroll/components/PayrollPeriodLockControl";
export { PayrollExportBuilder } from "@/features/payroll/components/PayrollExportBuilder";
export { PayrollAnomalies } from "@/features/payroll/components/PayrollAnomalies";
export { PayrollCurrencyControl } from "@/features/payroll/components/PayrollCurrencyControl";
<<<<<<< Updated upstream
=======
export { default as PayrollSkeleton } from "@/features/payroll/components/PayrollSkeleton";
export { default as EmployeeFilterBanner } from "@/features/payroll/components/EmployeeFilterBanner";
export { default as PayrollQuickLinks } from "@/features/payroll/components/PayrollQuickLinks";
export { default as PayrollHeaderActions } from "@/features/payroll/components/PayrollHeaderActions";
export { default as PayrollAdvancesPanel } from "@/features/payroll/components/PayrollAdvancesPanel";
export { ArchiveKpiStrip } from "@/features/payroll/components/archive/ArchiveKpiStrip";
export { ArchiveDetailDialog } from "@/features/payroll/components/archive/ArchiveDetailDialog";
export { ArchiveStatusChips } from "@/features/payroll/components/archive/ArchiveStatusChips";
export { ArchiveBulkBar } from "@/features/payroll/components/archive/ArchiveBulkBar";
export { ArchiveDeleteDialogs } from "@/features/payroll/components/archive/ArchiveDeleteDialogs";
export { ArchivePager } from "@/features/payroll/components/archive/ArchivePager";
export { ArchiveFilterPanel } from "@/features/payroll/components/archive/ArchiveFilterPanel";
export { ArchiveMobileCards } from "@/features/payroll/components/archive/ArchiveMobileCards";
export { ArchiveDesktopTable } from "@/features/payroll/components/archive/ArchiveDesktopTable";
export type { SortDir, SortKey } from "@/features/payroll/components/archive/ArchiveDesktopTable";
>>>>>>> Stashed changes
export { usePayrollMoney } from "@/features/payroll/hooks/usePayrollMoney";
export { usePayrollArchiveFilters } from "@/features/payroll/hooks/usePayrollArchiveFilters";
export {
  ARCHIVE_LIMITS,
  ARCHIVE_MONTHS,
  ARCHIVE_STATUSES,
  type ArchiveFilters,
} from "@/features/payroll/archiveFilters";
