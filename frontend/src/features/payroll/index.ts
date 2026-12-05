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
