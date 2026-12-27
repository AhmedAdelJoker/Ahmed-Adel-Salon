import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "react-hot-toast";

import api, { staticURL } from "@/services/api";
import { adaptObject } from "@/services/apiAdapter";
import { useAuth } from "@/context/AuthContext";
import { validateImageSize } from "@/lib/media/upload";
import { needsTwoFactorEnrollment } from "@/lib/auth/twoFactorEnrollment";
import {
  PERSONAL_ROLE_LABEL_KEYS,
  PERSONAL_SETTINGS_TABS,
  type PasswordFieldErrors,
  type PasswordFormState,
  type PersonalTabId,
  type ProfileFormState,
} from "@/features/settings/personal/constants";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type UsePersonalSettingsFormOptions = {
  requestedTab: PersonalTabId | null;
  /**
   * Called after a successful password change. The server rotated
   * `token_version`, so this session's token is already invalid; the page
   * uses this to explain that and land on login instead of a surprise 401.
   */
  onPasswordChanged?: () => void;
};

/**
 * Owns the personal-settings state: profile fetch/save, avatar upload,
 * password change, two-factor enrollment gating and dirty tracking. The
 * `/settings` page shell renders it through the personal tab components and
 * reuses the same dirty-guard pattern as the business settings surface.
 */
export function usePersonalSettingsForm({
  requestedTab,
  onPasswordChanged,
}: UsePersonalSettingsFormOptions) {
  const { t } = useTranslation("common");
  const { user, refreshUser } = useAuth();

  // Default differs by state: normally the profile tab, but an enrolment-only
  // session cannot open it, so falling back to "profile" would render a tab the
  // user is not allowed to use. Resolve the fallback against what is reachable.
  const defaultTab: PersonalTabId = needsTwoFactorEnrollment() ? "security" : "profile";
  const isVisible = (id: string | null): id is PersonalTabId =>
    (PERSONAL_SETTINGS_TABS as readonly { id: string }[]).some((t) => t.id === id) &&
    (needsTwoFactorEnrollment() ? id === "security" : true);
  // Falls back for a missing tab *and* for one this session may not open -- a
  // stale `?tab=profile` in the URL, or a bookmark from before the block.
  const activeTab: PersonalTabId = isVisible(requestedTab) ? requestedTab : defaultTab;

  const [loading, setLoading] = useState(false);
  const [avatarLoading, setAvatarLoading] = useState(false);
  const [initialLoading, setInitialLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // While enrolment is pending the session may read nothing but the two 2FA
  // endpoints, so every other tab is a form that submits into a guaranteed 403
  // -- uploading an avatar, saving a name, changing a password. Showing them
  // would invite the user into failures that look like bugs. Restricting the
  // list is the honest rendering of what the account can actually do.
  const enrollmentPending = needsTwoFactorEnrollment();
  const visibleTabs = enrollmentPending
    ? PERSONAL_SETTINGS_TABS.filter((t) => t.id === "security")
    : PERSONAL_SETTINGS_TABS;

  const [profileData, setProfileData] = useState<ProfileFormState>({
    fullName: "",
    username: "",
    email: "",
    displayName: "",
    bioAr: "",
    profileImageUrl: "",
    address: "",
    commissionRate: null,
  });

  const [passwordData, setPasswordData] = useState<PasswordFormState>({
    oldPassword: "",
    newPassword: "",
    confirmPassword: "",
  });

  const [passwordErrors, setPasswordErrors] = useState<PasswordFieldErrors>({});
  const clearPasswordError = (field: keyof PasswordFormState) => {
    setPasswordErrors((prev) =>
      prev[field] ? { ...prev, [field]: undefined } : prev,
    );
  };

  const emailError =
    profileData.email.trim() &&
    !EMAIL_PATTERN.test(profileData.email.trim())
      ? t("personalSettings.emailInvalid")
      : null;

  const [profileInitial, setProfileInitial] =
    useState<ProfileFormState | null>(null);

  const roleKey = String(user?.role || "").toUpperCase();
  const roleLabel = PERSONAL_ROLE_LABEL_KEYS[roleKey] ? t(PERSONAL_ROLE_LABEL_KEYS[roleKey]) : user?.role || "—";

  const getAvatarUrl = (): string | undefined => {
    if (!profileData.profileImageUrl) return undefined;
    if (profileData.profileImageUrl.startsWith("http")) return profileData.profileImageUrl;
    return `${staticURL}${profileData.profileImageUrl}`;
  };


  const isBarber = roleKey === "BARBER";
  const isOwnerLike = ["OWNER", "ADMIN"].includes(roleKey);

  // The meter is explainable only if its checks are named, so: full name, an
  // avatar and an email count for everyone. Barbers have one extra check --
  // either a public display name or a bio -- while for other roles that
  // fourth slot is always satisfied, so both roles show the same denominator.
  const profileCompleteness = useMemo(() => {
    const checks = [
      Boolean(profileData.fullName.trim()),
      Boolean(profileData.profileImageUrl),
      Boolean(profileData.email.trim()),
      isBarber ? Boolean(profileData.displayName.trim() || profileData.bioAr.trim()) : true,
    ];
    return { done: checks.filter(Boolean).length, total: checks.length };
  }, [profileData, isBarber]);

  const fetchProfile = async () => {
    // Nothing to fetch while enrolling: /profile is one of the endpoints the
    // restricted session cannot read, and the panel that unblocks the account
    // does not depend on any of it.
    if (needsTwoFactorEnrollment()) {
      setInitialLoading(false);
      return;
    }
    try {
      setInitialLoading(true);
      setLoadError(null);
      const res = await api.get("/profile");
      const data = adaptObject(res, {}) as Record<string, unknown>;
      const readRate = (value: unknown): number | null => {
        if (value == null || value === "") return null;
        const parsed = Number(value);
        return Number.isFinite(parsed) ? parsed : null;
      };
      const next = {
        fullName: String(data.full_name || data.fullName || ""),
        username: String(data.username || ""),
        email: String(data.email || ""),
        displayName: String(data.display_name || (data as Record<string, unknown>).displayName || ""),
        bioAr: String(data.bio_ar || (data as Record<string, unknown>).bioAr || ""),
        profileImageUrl: String(data.profile_image_url || (data as Record<string, unknown>).profileImageUrl || ""),
        address: String(data.address || ""),
        commissionRate: readRate(data.commission_rate),
      };
      setProfileData(next);
      setProfileInitial(next);
    } catch {
      // An enrolment-only session cannot read /profile, and this page is where
      // the enrolment panel lives. Treating that 403 as a fatal load error
      // replaced the whole page with "could not load your account", so the user
      // was shown a retry button for the one endpoint that can never succeed --
      // and never got to the panel that would unblock them. The rest of the page
      // renders fine without profile data; the 2FA tab is self-contained.
      if (needsTwoFactorEnrollment()) return;
      setLoadError(t("personalSettings.loadErrorBody"));
    } finally {
      setInitialLoading(false);
    }
  };

  useEffect(() => {
    fetchProfile();
  }, []);

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // The input is hidden behind a tab that is not rendered while enrolling, so
    // this cannot normally be reached -- but a stale file input can survive a
    // state change, and a guaranteed 403 plus a misleading toast is worse than
    // saying why.
    if (!file || needsTwoFactorEnrollment()) return;
    if (!validateImageSize(file)) return;
    const fd = new FormData();
    fd.append("file", file);
    setAvatarLoading(true);
    try {
      const res = await api.post("/profile/avatar", fd, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      const data = adaptObject(res, {}) as Record<string, unknown>;
      const url = String(data.profile_image_url || (data as Record<string, unknown>).profileImageUrl || "");
      setProfileData((prev) => ({ ...prev, profileImageUrl: url }));
      await refreshUser();
      toast.success(t("personalSettings.avatarUpdated"));
    } catch {
      toast.error(t("personalSettings.avatarFailed"));
    } finally {
      setAvatarLoading(false);
      e.target.value = "";
    }
  };

  const handleProfileSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profileData.fullName.trim()) {
      toast.error(t("personalSettings.fullNameRequired"));
      return;
    }
    if (emailError) {
      toast.error(emailError);
      return;
    }
    setLoading(true);
    try {
          await api.put("/profile", {
            // `|| null` matches the two fields below: an optional field left
            // blank must be sent as null, because `""` is not a valid email
            // and the backend answered 422 for an untouched optional field.
            full_name: profileData.fullName.trim() || null,
            email: profileData.email.trim() || null,
            ...(isBarber && {
              display_name: profileData.displayName.trim() || null,
              bio_ar: profileData.bioAr.trim() || null,
              // Employee-linked address. The commission rate is NOT sent:
              // /profile is a personal surface and the rate is a payroll
              // input (HR-only), so the form shows it read-only.
              address: profileData.address.trim() || null,
            }),
          });
      await refreshUser();
      setProfileInitial({
        ...profileData,
        fullName: profileData.fullName.trim(),
        email: profileData.email.trim(),
        displayName: profileData.displayName.trim(),
        bioAr: profileData.bioAr.trim(),
        address: profileData.address.trim(),
      });
      toast.success(t("personalSettings.profileUpdated"));
    } catch (err) {
      const d = (err as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail;
      toast.error(typeof d === "string" ? d : t("personalSettings.profileUpdateFailed"));
    } finally {
      setLoading(false);
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const nextErrors: PasswordFieldErrors = {};
    if (!passwordData.oldPassword) {
      nextErrors.oldPassword = t("personalSettings.currentRequired");
    }
    // Mirror the server's policy (core.security.validate_password_strength):
    // 8+ chars, upper, lower, digit. A weaker client check only produced a
    // rejection toast after submit.
    const newPassword = passwordData.newPassword;
    if (newPassword.length < 8) {
      nextErrors.newPassword = t("personalSettings.passwordTooShort");
    } else if (!/[A-Z]/.test(newPassword)) {
      nextErrors.newPassword = t("personalSettings.passwordNeedsUpper");
    } else if (!/[a-z]/.test(newPassword)) {
      nextErrors.newPassword = t("personalSettings.passwordNeedsLower");
    } else if (!/\d/.test(newPassword)) {
      nextErrors.newPassword = t("personalSettings.passwordNeedsDigit");
    }
    if (passwordData.newPassword !== passwordData.confirmPassword) {
      nextErrors.confirmPassword = t("personalSettings.passwordMismatch");
    }
    if (Object.keys(nextErrors).length > 0) {
      setPasswordErrors(nextErrors);
      return;
    }
    setPasswordErrors({});
    setLoading(true);
    try {
      // The single audited password endpoint (strength policy + token
      // invalidation + audit). The former /profile duplicate route is gone.
      await api.post("/auth/change-password", {
        current_password: passwordData.oldPassword,
        new_password: passwordData.newPassword,
      });
      toast.success(t("personalSettings.passwordChanged"));
      setPasswordData({ oldPassword: "", newPassword: "", confirmPassword: "" });
      onPasswordChanged?.();
    } catch (err) {
      const d = (err as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail;
      toast.error(typeof d === "string" ? d : t("personalSettings.passwordChangeFailed"));
    } finally {
      setLoading(false);
    }
  };

  const profileDirty =
    profileInitial !== null &&
    JSON.stringify(profileData) !== JSON.stringify(profileInitial);
  const passwordDirty = Boolean(
    passwordData.oldPassword || passwordData.newPassword || passwordData.confirmPassword,
  );

  return {
    activeTab,
    visibleTabs,
    enrollmentPending,
    initialLoading,
    loadError,
    fetchProfile,
    loading,
    avatarLoading,
    profileData,
    setProfileData,
    passwordData,
    setPasswordData,
    passwordErrors,
    clearPasswordError,
    emailError,
    roleLabel,
    isBarber,
    isOwnerLike,
    profileCompleteness,
    getAvatarUrl,
    handleAvatarUpload,
    handleProfileSubmit,
    handlePasswordSubmit,
    profileDirty,
    passwordDirty,
    isDirty: profileDirty || passwordDirty,
  };
}
