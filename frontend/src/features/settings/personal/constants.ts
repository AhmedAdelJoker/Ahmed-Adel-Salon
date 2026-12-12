import { Lock, Palette, User, type LucideIcon } from "lucide-react";

/** Tabs of the personal settings surface (`/settings`), shared by every role. */
export const PERSONAL_SETTINGS_TABS = [
  { id: "profile", label: "personalSettings.tabProfile", icon: User, desc: "personalSettings.descProfile" },
  { id: "security", label: "personalSettings.tabSecurity", icon: Lock, desc: "personalSettings.descSecurity" },
  { id: "preferences", label: "personalSettings.tabPreferences", icon: Palette, desc: "personalSettings.descPreferences" },
] as const;

export type PersonalTabId = (typeof PERSONAL_SETTINGS_TABS)[number]["id"];

export type PersonalSettingsTabDef = {
  id: PersonalTabId;
  label: string;
  desc: string;
  icon: LucideIcon;
};

export const PERSONAL_ROLE_LABEL_KEYS: Record<string, string> = {
  OWNER: "personalSettings.roleOwner",
  ADMIN: "personalSettings.roleAdmin",
  MANAGER: "personalSettings.roleManager",
  CASHIER: "personalSettings.roleCashier",
  BARBER: "personalSettings.roleBarber",
  ACCOUNTANT: "personalSettings.roleAccountant",
};

export interface ProfileFormState {
  fullName: string;
  username: string;
  email: string;
  displayName: string;
  bioAr: string;
  profileImageUrl: string;
}

export interface PasswordFormState {
  oldPassword: string;
  newPassword: string;
  confirmPassword: string;
}
