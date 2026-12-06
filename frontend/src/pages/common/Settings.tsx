import React, { useState, useEffect, useMemo } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import {
  User,
  Lock,
  ChevronRight,
  ShieldCheck,
  Settings as SettingsIcon,
  Bell,
  Palette,
  Languages,
  Camera,
  Upload,
  Activity,
  Sparkles,
  Store,
  Clock,
} from "lucide-react";
import { motion } from "framer-motion";
import { toast } from "react-hot-toast";
import api, { staticURL } from "@/services/api";
import { adaptObject } from "@/services/apiAdapter";
import { useAuth } from "@/context/AuthContext";
import { usePreferences } from "@/context/PreferencesContext";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/core/utils";
import { validateImageSize } from "@/lib/media/upload";
import { PageHeader, PremiumCard, ContentPanel, SkeletonCard } from "@/components/shared/PremiumUI";
import { AppearancePanel } from "@/components/shared/AppearancePanel";
import { TwoFactorPanel } from "@/features/security";
import { needsTwoFactorEnrollment } from "@/lib/auth/twoFactorEnrollment";
import { AnimatePresence } from "framer-motion";
import { useTranslation } from "react-i18next";

const SETTINGS_TABS = [
  { id: "profile", label: "personalSettings.tabProfile", icon: User, desc: "personalSettings.descProfile" },
  { id: "security", label: "personalSettings.tabSecurity", icon: Lock, desc: "personalSettings.descSecurity" },
  { id: "preferences", label: "personalSettings.tabPreferences", icon: Palette, desc: "personalSettings.descPreferences" },
] as const;

type TabId = (typeof SETTINGS_TABS)[number]["id"];

const ROLE_LABEL: Record<string, string> = {
  OWNER: "personalSettings.roleOwner",
  ADMIN: "personalSettings.roleAdmin",
  MANAGER: "personalSettings.roleManager",
  CASHIER: "personalSettings.roleCashier",
  BARBER: "personalSettings.roleBarber",
  ACCOUNTANT: "personalSettings.roleAccountant",
};

export default function Settings() {
  const { t } = useTranslation("common");
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user, refreshUser } = useAuth();
  const {
    preferences,
    updatePreferences,
    setLanguage,
    saving: preferencesSaving,
  } = usePreferences();

  const requestedTab = searchParams.get("tab") as TabId | null;
  // Default differs by state: normally the profile tab, but an enrolment-only
  // session cannot open it, so falling back to "profile" would render a tab the
  // user is not allowed to use. Resolve the fallback against what is reachable.
  const defaultTab: TabId = needsTwoFactorEnrollment() ? "security" : "profile";
  const isVisible = (id: string | null): id is TabId =>
    (SETTINGS_TABS as readonly { id: string }[]).some((t) => t.id === id) &&
    (needsTwoFactorEnrollment() ? id === "security" : true);
  // Falls back for a missing tab *and* for one this session may not open -- a
  // stale `?tab=profile` in the URL, or a bookmark from before the block.
  const activeTab: TabId = isVisible(requestedTab) ? requestedTab : defaultTab;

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
    ? SETTINGS_TABS.filter((t) => t.id === "security")
    : SETTINGS_TABS;

  const [profileData, setProfileData] = useState({
    fullName: "",
    username: "",
    email: "",
    displayName: "",
    bioAr: "",
    profileImageUrl: "",
  });

  const [passwordData, setPasswordData] = useState({
    oldPassword: "",
    newPassword: "",
    confirmPassword: "",
  });

  const roleKey = String(user?.role || "").toUpperCase();
  const roleLabel = ROLE_LABEL[roleKey] ? t(ROLE_LABEL[roleKey]) : user?.role || "—";

  const getAvatarUrl = (): string | undefined => {
    if (!profileData.profileImageUrl) return undefined;
    if (profileData.profileImageUrl.startsWith("http")) return profileData.profileImageUrl;
    return `${staticURL}${profileData.profileImageUrl}`;
  };

  const getInitials = () => {
    const src = profileData.fullName || profileData.username || "??";
    return src
      .split(" ")
      .map((n) => n[0])
      .join("")
      .toUpperCase()
      .substring(0, 2);
  };

  const isBarber = roleKey === "BARBER";
  const isOwnerLike = ["OWNER", "ADMIN"].includes(roleKey);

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
      setProfileData({
        fullName: String(data.full_name || data.fullName || ""),
        username: String(data.username || ""),
        email: String(data.email || ""),
        displayName: String(data.display_name || (data as Record<string, unknown>).displayName || ""),
        bioAr: String(data.bio_ar || (data as Record<string, unknown>).bioAr || ""),
        profileImageUrl: String(data.profile_image_url || (data as Record<string, unknown>).profileImageUrl || ""),
      });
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

  const setActiveTab = (tab: string) => setSearchParams({ tab });

  // Roving-tabindex arrow navigation (APG tabs pattern), RTL-aware.
  const handleTabKeyDown = (e: React.KeyboardEvent, currentId: string) => {
    const ids = visibleTabs.map((tab) => tab.id);
    const idx = ids.indexOf(currentId as TabId);
    if (idx < 0) return;
    const rtl = document.documentElement.dir === "rtl";
    let nextIdx: number | null = null;
    if (e.key === "ArrowDown" || (e.key === "ArrowRight" && !rtl) || (e.key === "ArrowLeft" && rtl)) {
      nextIdx = (idx + 1) % ids.length;
    } else if (e.key === "ArrowUp" || (e.key === "ArrowRight" && rtl) || (e.key === "ArrowLeft" && !rtl)) {
      nextIdx = (idx - 1 + ids.length) % ids.length;
    } else if (e.key === "Home") {
      nextIdx = 0;
    } else if (e.key === "End") {
      nextIdx = ids.length - 1;
    }
    if (nextIdx === null) return;
    e.preventDefault();
    const nextId = ids[nextIdx];
    setActiveTab(nextId);
    requestAnimationFrame(() => {
      document.getElementById(`account-tab-${nextId}`)?.focus();
    });
  };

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
            }),
          });
      await refreshUser();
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
    if (!passwordData.oldPassword) {
      toast.error(t("personalSettings.currentRequired"));
      return;
    }
    if (passwordData.newPassword.length < 6) {
      toast.error(t("personalSettings.passwordTooShort"));
      return;
    }
    if (passwordData.newPassword !== passwordData.confirmPassword) {
      toast.error(t("personalSettings.passwordMismatch"));
      return;
    }
    setLoading(true);
    try {
      await api.post("/profile/change-password", {
        current_password: passwordData.oldPassword,
        new_password: passwordData.newPassword,
      });
      toast.success(t("personalSettings.passwordChanged"));
      setPasswordData({ oldPassword: "", newPassword: "", confirmPassword: "" });
    } catch (err) {
      const d = (err as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail;
      toast.error(typeof d === "string" ? d : t("personalSettings.passwordChangeFailed"));
    } finally {
      setLoading(false);
    }
  };

  if (initialLoading) {
    return (
      <div className="erp-page-container space-y-6 pb-16">
        <PageHeader
          title={t("personalSettings.title")}
          subtitle={t("personalSettings.subtitle")}
          badge={t("personalSettings.badge")}
          icon={SettingsIcon}
        />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <SkeletonCard variant="stats" />
          <SkeletonCard variant="stats" />
        </div>
        <SkeletonCard variant="content" />
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="erp-page-container space-y-6 pb-16">
        <PageHeader title={t("personalSettings.title")} subtitle={t("personalSettings.subtitle")} badge={t("personalSettings.badge")} icon={SettingsIcon} />
        <PremiumCard className="border-dashed">
          <div className="flex flex-col items-center gap-4 py-14 text-center">
            <p className="text-lg font-black text-content">{t("personalSettings.loadErrorTitle")}</p>
            <p className="max-w-md text-sm font-bold text-content-secondary">{loadError}</p>
            <Button onClick={fetchProfile} loading={loading}>
              <Activity size={16} /> {t("personalSettings.retry")}
            </Button>
          </div>
        </PremiumCard>
      </div>
    );
  }

  return (
    <div className="erp-page-container space-y-6 pb-16">
      <PageHeader
        title={t("personalSettings.title")}
        subtitle={
          isOwnerLike
            ? t("personalSettings.subtitleOwner")
            : t("personalSettings.subtitlePlain")
        }
        badge={t("personalSettings.badge")}
        icon={User}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="primary" className="h-9 rounded-xl px-4 text-[11px] font-black gap-1.5">
              <ShieldCheck size={14} /> {roleLabel}
            </Badge>
            {isOwnerLike && (
              <Button variant="outline" onClick={() => navigate("/owner/settings")} className="h-9 rounded-xl px-4 text-xs font-black">
                <Store size={14} className="ms-1.5" /> {t("personalSettings.shopSettings")}
              </Button>
            )}
          </div>
        }
      />

      {/* Identity hero */}
      <PremiumCard className="overflow-hidden p-0" hoverable={false}>
        <div className="bg-gradient-to-l from-accent/10 via-accent/5 to-transparent p-6 sm:p-8 flex flex-col sm:flex-row items-center gap-6">
          <div className="relative group shrink-0">
            <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-[28px] bg-raised border-2 border-line shadow-soft flex items-center justify-center overflow-hidden">
              {getAvatarUrl() ? (
                <img src={getAvatarUrl()} alt={t("personalSettings.avatarAlt")} className="w-full h-full object-cover" />
              ) : (
                <span className="text-2xl font-black text-accent">{getInitials()}</span>
              )}
              {avatarLoading && (
                <div className="absolute inset-0 bg-raised/70 flex items-center justify-center">
                  <Activity className="animate-spin text-accent" size={22} />
                </div>
              )}
              <label className="absolute inset-0 cursor-pointer bg-accent/0 group-hover:bg-accent/10 focus-within:bg-accent/10 flex items-center justify-center opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-all">
                <span className="h-9 w-9 rounded-xl bg-accent text-white flex items-center justify-center shadow-lg">
                  <Camera size={16} />
                </span>
                <input type="file" className="sr-only" accept="image/*" onChange={handleAvatarUpload} disabled={avatarLoading} aria-label={t("personalSettings.avatarAlt")} />
              </label>
            </div>
            <div className="absolute -bottom-1 -end-1 h-7 w-7 rounded-full bg-accent border-2 border-card flex items-center justify-center shadow">
              <Upload size={12} className="text-white" />
            </div>
          </div>
          <div className="flex-1 min-w-0 text-center sm:text-start">
            <h2 className="text-xl sm:text-2xl font-black text-content leading-tight truncate">
              {profileData.fullName || profileData.username || "—"}
            </h2>
            <p className="text-xs font-bold text-content-secondary mt-1 truncate" dir="ltr">
              {profileData.username ? `@${profileData.username}` : "—"} {profileData.email ? `• ${profileData.email}` : ""}
            </p>
            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 mt-3">
              <Badge variant={isBarber ? "warning" : "primary"} className="rounded-full px-3 py-1 text-[10px] font-black">
                {roleLabel}
              </Badge>
              <Badge variant={profileCompleteness.done === profileCompleteness.total ? "success" : "secondary"} className="rounded-full px-3 py-1 text-[10px] font-black tabular-nums">
                {t("personalSettings.complete", { done: profileCompleteness.done, total: profileCompleteness.total })}
              </Badge>
              <span className="text-[11px] font-bold text-content-secondary hidden sm:inline">JPG/PNG {t("personalSettings.avatarHint")}</span>
            </div>
          </div>
          <div className="hidden lg:flex items-center gap-2 text-[11px] font-bold text-content-secondary">
            <Sparkles size={14} className="text-accent" /> {t("personalSettings.unified")}
          </div>
        </div>
      </PremiumCard>

      {/* Tabs + content */}
      <div className="flex flex-col lg:flex-row gap-6">
        <aside className="w-full lg:w-[280px] shrink-0">
          <div
            role="tablist"
            aria-label={t("personalSettings.tabsAria")}
            className="sticky top-24 space-y-1.5 flex lg:flex-col overflow-x-auto p-2 rounded-2xl border border-line/40 bg-raised/40 lg:bg-transparent lg:border-none lg:p-0 gap-2 lg:gap-1.5 no-scrollbar snap-x"
          >
            {visibleTabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  id={`account-tab-${tab.id}`}
                  role="tab"
                  aria-selected={isActive}
                  aria-controls={`account-panel-${tab.id}`}
                  tabIndex={isActive ? 0 : -1}
                  onKeyDown={(e) => handleTabKeyDown(e, tab.id)}
                  onClick={() => setActiveTab(tab.id)}
                  className={cn(
                    "flex items-center justify-between min-w-[160px] lg:min-w-full px-4 py-3.5 rounded-2xl border text-start transition-all snap-start",
                    isActive
                      ? "bg-accent text-white border-accent shadow-soft"
                      : "bg-raised text-content-secondary border-line hover:border-accent/20 hover:text-content",
                  )}
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <span className={cn("h-9 w-9 rounded-xl flex items-center justify-center shrink-0", isActive ? "bg-white/15" : "bg-sunken border border-line")}>
                      <Icon size={16} />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-xs font-black leading-none">{t(tab.label)}</span>
                      <span className={cn("block text-[10px] font-bold mt-1", isActive ? "text-white/70" : "text-content-secondary")}>{t(tab.desc)}</span>
                    </span>
                  </span>
                  <ChevronRight size={14} className={cn("shrink-0 transition-transform", isActive && "rotate-180")} />
                </button>
              );
            })}
          </div>

          <PremiumCard className="hidden lg:block mt-6 bg-gradient-to-br from-accent/5 to-transparent border-dashed p-5" hoverable={false}>
            <div className="flex items-center gap-2 text-[10px] font-black tracking-widest text-accent mb-2">
              <Clock size={14} /> {t("personalSettings.unifiedPathTitle")}
            </div>
            <p className="text-xs font-bold leading-relaxed text-content-secondary">
              {t("personalSettings.unifiedPathStart")} <span className="text-content font-black" dir="ltr">/settings</span> {t("personalSettings.unifiedPathMiddle")}{" "}
              <button onClick={() => navigate("/owner/settings")} className="text-accent underline font-black">
                {t("personalSettings.adminPanel")}
              </button>{" "}
              {t("personalSettings.unifiedPathOwnerOnly")}
            </p>
          </PremiumCard>
        </aside>

        <main className="flex-1 min-w-0">
          {enrollmentPending && (
            <div
              role="status"
              className="mb-5 flex items-start gap-3 rounded-2xl border border-warning/40 bg-warning/10 p-4"
            >
              <Lock size={18} className="mt-0.5 shrink-0 text-warning" aria-hidden="true" />
              <div className="space-y-1">
                <p className="text-sm font-black text-content">
                  {t("personalSettings.enrollmentTitle")}
                </p>
                <p className="text-xs font-bold text-content-secondary">
                  {t("personalSettings.enrollmentBody")}
                </p>
              </div>
            </div>
          )}
          <AnimatePresence>
            {activeTab === "profile" && !enrollmentPending && (
              <motion.div key="profile" role="tabpanel" id="account-panel-profile" aria-labelledby="account-tab-profile" tabIndex={-1} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} className="space-y-6">
                <ContentPanel title={t("personalSettings.tabProfile")} subtitle={t("personalSettings.profileSubtitle")}>
                  <form onSubmit={handleProfileSubmit} className="space-y-5">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="space-y-1.5">
                        <label htmlFor="account-fullname" className="text-[10px] font-black tracking-widest text-content-secondary uppercase me-1">
                          {t("personalSettings.fullName")}
                        </label>
                        <Input
                          id="account-fullname"
                          value={profileData.fullName}
                          onChange={(e) => setProfileData({ ...profileData, fullName: e.target.value })}
                          maxLength={255}
                          autoComplete="name"
                          placeholder={t("personalSettings.fullNamePlaceholder")}
                          className="h-11 rounded-xl bg-sunken border-line/60 font-bold"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label htmlFor="account-username" className="text-[10px] font-black tracking-widest text-content-secondary uppercase me-1">
                          {t("personalSettings.username")}
                        </label>
                        <Input id="account-username" value={profileData.username} disabled className="h-11 rounded-xl bg-sunken opacity-60 font-bold" dir="ltr" />
                        <p className="text-[10px] font-bold text-content-secondary me-1">{t("personalSettings.usernameManagedBy")}</p>
                      </div>
                      <div className="space-y-1.5 md:col-span-2">
                        <label htmlFor="account-email" className="text-[10px] font-black tracking-widest text-content-secondary uppercase me-1">
                          {t("personalSettings.email")}
                        </label>
                        <Input
                          id="account-email"
                          type="email"
                          value={profileData.email}
                          onChange={(e) => setProfileData({ ...profileData, email: e.target.value })}
                          maxLength={255}
                          autoComplete="email"
                          placeholder="name@example.com"
                          className="h-11 rounded-xl bg-sunken border-line/60 font-bold"
                          dir="ltr"
                        />
                      </div>
                      {isBarber && (
                        <>
                          <div className="space-y-1.5 md:col-span-2">
                            <label htmlFor="account-displayname" className="text-[10px] font-black tracking-widest text-accent uppercase me-1">
                              {t("personalSettings.displayName")}
                            </label>
                            <Input
                              id="account-displayname"
                              value={profileData.displayName}
                              onChange={(e) => setProfileData({ ...profileData, displayName: e.target.value })}
                              maxLength={255}
                              placeholder={t("personalSettings.displayNamePlaceholder")}
                              className="h-11 rounded-xl bg-sunken border-line/60 font-bold"
                            />
                          </div>
                          <div className="space-y-1.5 md:col-span-2">
                            <label htmlFor="account-bio" className="text-[10px] font-black tracking-widest text-accent uppercase me-1">
                              {t("personalSettings.bio")}
                            </label>
                            <Textarea
                              id="account-bio"
                              value={profileData.bioAr}
                              onChange={(e) => setProfileData({ ...profileData, bioAr: e.target.value })}
                              maxLength={1000}
                              rows={4}
                              placeholder={t("personalSettings.bioPlaceholder")}
                              className="rounded-xl bg-sunken border-line/60 font-bold"
                            />
                            <p className="text-[10px] font-bold text-content-secondary me-1 tabular-nums">{profileData.bioAr.length}/1000</p>
                          </div>
                        </>
                      )}
                    </div>
                    <div className="flex justify-end pt-4 border-t border-line/40">
                      <Button type="submit" loading={loading} className="h-11 rounded-xl px-8 text-xs font-black">
                        {t("personalSettings.saveProfile")}
                      </Button>
                    </div>
                  </form>
                </ContentPanel>
              </motion.div>
            )}

            {activeTab === "security" && (
              <motion.div key="security" role="tabpanel" id="account-panel-security" aria-labelledby="account-tab-security" tabIndex={-1} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }}>
                <ContentPanel title={t("personalSettings.securityTitle")} subtitle={t("personalSettings.securitySubtitle")}>
                  <form onSubmit={handlePasswordSubmit} className="space-y-5 max-w-xl">
                    <div className="space-y-1.5">
                      <label htmlFor="account-old-password" className="text-[10px] font-black tracking-widest text-content-secondary uppercase me-1">
                        {t("personalSettings.currentPassword")}
                      </label>
                      <Input
                        id="account-old-password"
                        type="password"
                        value={passwordData.oldPassword}
                        onChange={(e) => setPasswordData({ ...passwordData, oldPassword: e.target.value })}
                        autoComplete="current-password"
                        placeholder="••••••••"
                        className="h-11 rounded-xl bg-sunken border-line/60 font-bold"
                      />
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="space-y-1.5">
                        <label htmlFor="account-new-password" className="text-[10px] font-black tracking-widest text-content-secondary uppercase me-1">
                          {t("personalSettings.newPassword")}
                        </label>
                        <Input
                          id="account-new-password"
                          type="password"
                          value={passwordData.newPassword}
                          onChange={(e) => setPasswordData({ ...passwordData, newPassword: e.target.value })}
                          autoComplete="new-password"
                          placeholder={t("personalSettings.newPasswordPlaceholder")}
                          className="h-11 rounded-xl bg-sunken border-line/60 font-bold"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label htmlFor="account-confirm-password" className="text-[10px] font-black tracking-widest text-content-secondary uppercase me-1">
                          {t("personalSettings.confirmPassword")}
                        </label>
                        <Input
                          id="account-confirm-password"
                          type="password"
                          value={passwordData.confirmPassword}
                          onChange={(e) => setPasswordData({ ...passwordData, confirmPassword: e.target.value })}
                          autoComplete="new-password"
                          placeholder={t("personalSettings.confirmPasswordPlaceholder")}
                          className="h-11 rounded-xl bg-sunken border-line/60 font-bold"
                        />
                      </div>
                    </div>
                    <div className="flex justify-end pt-4 border-t border-line/40">
                      <Button type="submit" variant="danger" loading={loading} className="h-11 rounded-xl px-8 text-xs font-black">
                        {t("personalSettings.updatePassword")}
                      </Button>
                    </div>
                  </form>
                </ContentPanel>
                <div className="mt-6">
                  <TwoFactorPanel />
                </div>
              </motion.div>
            )}

            {activeTab === "preferences" && (
              <motion.div key="preferences" role="tabpanel" id="account-panel-preferences" aria-labelledby="account-tab-preferences" tabIndex={-1} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} className="space-y-6">
                {/* The full appearance surface (theme/accent/density/motion/
                    contrast) is shared with /appearance — one panel, one
                    interaction model. Language + notifications stay here
                    because they are account preferences, not device looks. */}
                <AppearancePanel />
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <PremiumCard className="p-6" hoverable={false}>
                    <div className="flex items-center gap-3 mb-5">
                      <div className="h-10 w-10 rounded-xl bg-accent/10 border border-accent/10 flex items-center justify-center text-accent">
                        <Palette size={18} />
                      </div>
                      <h3 className="text-sm font-black text-content">{t("personalSettings.appearanceLangTitle")}</h3>
                    </div>
                    <div className="space-y-2">
                        <label className="text-[10px] font-black tracking-widest text-content-secondary uppercase me-1 flex items-center gap-1.5">
                          <Languages size={12} /> {t("personalSettings.systemLanguage")}
                        </label>
                        <div className="grid grid-cols-2 gap-2">
                          {(["ar", "en"] as const).map((lang) => (
                            <button
                              key={lang}
                              onClick={() => setLanguage(lang)}
                              className={cn(
                                "h-11 rounded-xl text-xs font-black border transition-all",
                                preferences.language === lang
                                  ? "bg-accent text-white border-accent shadow-sm"
                                  : "bg-sunken border-line text-content-secondary hover:border-accent/20",
                              )}
                            >
                              {lang === "ar" ? t("personalSettings.languageArabic") : "English"}
                            </button>
                          ))}
                        </div>
                    </div>
                  </PremiumCard>

                  <PremiumCard className="p-6" hoverable={false}>
                    <div className="flex items-center gap-3 mb-5">
                      <div className="h-10 w-10 rounded-xl bg-warning-bg border border-warning-line flex items-center justify-center text-warning">
                        <Bell size={18} />
                      </div>
                      <h3 className="text-sm font-black text-content">{t("personalSettings.notificationsTitle")}</h3>
                    </div>
                    <div className="flex items-center justify-between p-4 rounded-2xl bg-sunken border border-line">
                      <span className="text-sm font-black text-content">{t("personalSettings.notificationsToggle")}</span>
                      <Switch
                        checked={preferences.notifications_enabled}
                        onCheckedChange={(c) => updatePreferences({ notifications_enabled: c })}
                        disabled={preferencesSaving}
                        aria-label={t("personalSettings.notificationsAria")}
                      />
                    </div>
                    <p className="text-xs font-bold leading-relaxed text-content-secondary mt-4 p-3 rounded-xl bg-warning border border-warning-line">
                      {t("personalSettings.notificationsHint")}
                    </p>
                  </PremiumCard>
                </div>

                <PremiumCard className="p-4 flex items-center gap-3 bg-sunken/30 border-dashed" hoverable={false}>
                  <Store size={16} className="text-content-secondary shrink-0" />
                  <p className="text-xs font-bold leading-relaxed text-content-secondary">
                    {t("personalSettings.shopMovedStart")}{" "}
                    <button onClick={() => navigate("/owner/settings")} className="text-accent underline font-black">
                      {t("personalSettings.adminPanel")}
                    </button>{" "}
                    {t("personalSettings.shopMovedEnd")}
                  </p>
                </PremiumCard>
              </motion.div>
            )}
          </AnimatePresence>
        </main>
      </div>
    </div>
  );
}
