import { Bell, Lock, Palette, User, type LucideIcon } from "lucide-react";

/** Groups of the personal settings surface, rendered as rail sections. */
export const PERSONAL_SETTINGS_GROUPS = [
  { id: "account", label: "personalSettings.groupAccount" },
  { id: "experience", label: "personalSettings.groupExperience" },
] as const;

export type PersonalTabGroupId = (typeof PERSONAL_SETTINGS_GROUPS)[number]["id"];

/**
 * Tabs of the personal settings surface (`/settings`), shared by every role.
 *
 * Appearance is a first-class tab rather than a separate page: the same panel
 * used to be mounted twice (/appearance and the preferences tab), and two
 * entries in the rail for one surface is a navigation bug, not a feature.
 */
export const PERSONAL_SETTINGS_TABS = [
  {
    id: "profile",
    label: "personalSettings.tabProfile",
    icon: User,
    desc: "personalSettings.descProfile",
    group: "account",
  },
  {
    id: "security",
    label: "personalSettings.tabSecurity",
    icon: Lock,
    desc: "personalSettings.descSecurity",
    group: "account",
  },
  {
    id: "appearance",
    label: "personalSettings.tabAppearance",
    icon: Palette,
    desc: "personalSettings.descAppearance",
    group: "experience",
  },
  {
    id: "preferences",
    label: "personalSettings.tabPreferences",
    icon: Bell,
    desc: "personalSettings.descPreferences",
    group: "experience",
  },
] as const;

export type PersonalTabId = (typeof PERSONAL_SETTINGS_TABS)[number]["id"];

export type PersonalSettingsTabDef = {
  id: PersonalTabId;
  label: string;
  desc: string;
  icon: LucideIcon;
  group: PersonalTabGroupId;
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
  /** Barber (employee-linked) contact address, from `/profile`. */
  address: string;
  /**
   * The employee's configured commission rate, displayed read-only for the
   * BARBER role. `null` = not applicable or not loaded; 0 is a real rate.
   */
  commissionRate: number | null;
}

export interface PasswordFormState {
  oldPassword: string;
  newPassword: string;
  confirmPassword: string;
}

/** Field-level password errors, set on submit and cleared on edit. */
export type PasswordFieldErrors = Partial<
  Record<keyof PasswordFormState, string>
>;
