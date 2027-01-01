/**
 * HR feature barrel.
 */
export {
  JOB_TITLES,
  JOB_TITLE_BLUEPRINTS,
  EMPLOYMENT_TYPES,
  ROLES,
  ASSISTANT_TASKS,
  FORM_TABS,
  defaultForm,
  ARCHIVE_REASON_VALUES,
  FIELD_LABEL_CLASS,
  FIELD_INPUT_CLASS,
  FIELD_TEXTAREA_CLASS,
  FIELD_SELECT_CLASS,
} from "@/features/hr/utils/constants";
export {
  jobTitleLabel,
  employmentTypeLabel,
  blueprintText,
  formatEmployeeDate,
  formatEmployeeMoney,
  currencyLabelForLanguage,
  tenureLabel,
  isCustomJobTitleValue,
  isServiceProviderJobTitle,
  SERVICE_PROVIDER_JOB_TITLES,
  deriveDateOnly,
  normalizeEmployeeRecord,
} from "@/features/hr/utils/helpers";
export type { BlueprintText } from "@/features/hr/utils/helpers";
export type {
  HrStats,
  HrStatusFilter,
  HrViewMode,
  ArchiveForm,
  EmployeeArchiveImpact,
} from "@/features/hr/types";
export { useHrData } from "@/features/hr/hooks/useHrData";
export { useEmployeeForm } from "@/features/hr/hooks/useEmployeeForm";
export { useEmployeeDraft } from "@/features/hr/hooks/useEmployeeDraft";
export { useSavedViews } from "@/features/hr/hooks/useSavedViews";
export {
  useHideSalaries,
  useCanManageSalaryPrivacy,
  readHideSalariesInHr,
} from "@/features/hr/hooks/useHideSalaries";
export { default as BulkArchiveDialog } from "@/features/hr/components/BulkArchiveDialog";
export { default as OnboardingChecklist } from "@/features/hr/components/OnboardingChecklist";
export { useEmployeeDocuments } from "@/features/hr/hooks/useEmployeeDocuments";
export { default as HrStatStrip } from "@/features/hr/components/HrStatStrip";
export type {
  HrStatCell,
  HrStatTone,
} from "@/features/hr/components/HrStatStrip";
export { default as HrStatsGrid } from "@/features/hr/components/HrStatsGrid";
export { default as HrToolbar } from "@/features/hr/components/HrToolbar";
export { default as ArchiveEmployeeDialog } from "@/features/hr/components/ArchiveEmployeeDialog";
export { default as ExpiringDocsAlert } from "@/features/hr/components/ExpiringDocsAlert";
export { default as HrAlertsPanel } from "@/features/hr/components/HrAlertsPanel";
export { default as OnboardingPanel } from "@/features/hr/components/OnboardingPanel";
export { default as EmployeeCardGrid } from "@/features/hr/components/EmployeeCardGrid";
export { default as EmployeeTable } from "@/features/hr/components/EmployeeTable";
export { default as PersonalTab } from "@/features/hr/components/form/PersonalTab";
export { default as WorkTab } from "@/features/hr/components/form/WorkTab";
export { default as SkillsTab } from "@/features/hr/components/form/SkillsTab";
export { default as FinancialTab } from "@/features/hr/components/form/FinancialTab";
export { default as AssistantTab } from "@/features/hr/components/form/AssistantTab";
export { default as SystemTab } from "@/features/hr/components/form/SystemTab";
export { default as DocumentsTab } from "@/features/hr/components/form/DocumentsTab";
export { default as ReviewTab } from "@/features/hr/components/form/ReviewTab";
export { default as MoneyInput } from "@/features/hr/components/form/MoneyInput";
export { default as employeeDocumentService } from "@/features/hr/services/employeeDocumentService";
export {
  listEmployees,
  getEmployeeStats,
  getExpiringContracts,
  getEmployeeActivity,
  getArchiveImpact,
  archiveEmployee,
  restoreEmployee,
  syncEmployeeServices,
  createEmployee,
  updateEmployee,
} from "@/features/hr/api/employees";
export type { EmployeeListParams, ExpiringContract } from "@/features/hr/api/employees";
export { default as EmployeeWizard } from "@/features/hr/components/EmployeeWizard";
