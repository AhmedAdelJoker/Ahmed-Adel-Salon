/**
 * Public API of the settings feature.
 *
 * Pages import from `@/features/settings` only; internals stay private so the
 * folder can be reorganised without touching consumers.
 */
export * from "./types";
export * from "./constants";
export * from "./utils";
export { SettingsField } from "./components/SettingsField";
export type { SettingsFieldRenderProps } from "./components/SettingsField";
export { ErrorSummary } from "./components/ErrorSummary";
export type { ErrorSummaryItem } from "./components/ErrorSummary";
export { SettingsSearch } from "./components/SettingsSearch";
export { SettingsSection } from "./components/SettingsSection";
export { LogoCropDialog } from "./components/LogoCropDialog";
export { SettingsSidebar } from "./components/SettingsSidebar";
export type { SettingsNavGroup } from "./components/SettingsSidebar";
export { SaveBar } from "./components/SaveBar";
export { useUnsavedChangesBlocker } from "./hooks/useUnsavedChangesBlocker";
export { useShopSettingsForm } from "./hooks/useShopSettingsForm";
export type { UseShopSettingsFormOptions } from "./hooks/useShopSettingsForm";
export { usePersonalSettingsForm } from "./hooks/usePersonalSettingsForm";
export type { UsePersonalSettingsFormOptions } from "./hooks/usePersonalSettingsForm";
export { AccountHero } from "./personal/AccountHero";
export { AppearanceTab } from "./personal/AppearanceTab";
export { ProfileTab } from "./personal/ProfileTab";
export { SecurityTab } from "./personal/SecurityTab";
export { PreferencesTab } from "./personal/PreferencesTab";
export {
  PERSONAL_SETTINGS_GROUPS,
  PERSONAL_SETTINGS_TABS,
  PERSONAL_ROLE_LABEL_KEYS,
} from "./personal/constants";
export type {
  PasswordFieldErrors,
  PasswordFormState,
  PersonalSettingsTabDef,
  PersonalTabGroupId,
  PersonalTabId,
  ProfileFormState,
} from "./personal/constants";
export { PrintSettingsCard } from "./tabs/shop/PrintSettingsCard";
export { ReceiptPreviewCard } from "./tabs/shop/ReceiptPreviewCard";
export { ShopAuditTrail } from "./tabs/shop/ShopAuditTrail";
export { ShopTab } from "./tabs/shop/ShopTab";
export type { ShopTabProps } from "./tabs/shop/ShopTab";
