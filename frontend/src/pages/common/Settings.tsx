import { useNavigate, useSearchParams } from "react-router-dom";
import {
  Activity,
  ChevronRight,
  Clock,
  Lock,
  ShieldCheck,
  Store,
  User,
  Settings as SettingsIcon,
} from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/core/utils";
import { usePreferences } from "@/context/PreferencesContext";
import {
  PageHeader,
  PremiumCard,
  SkeletonCard,
} from "@/components/shared/PremiumUI";
import ConfirmDialog from "@/components/shared/ConfirmDialog";
import {
  AccountHero,
  PreferencesTab,
  ProfileTab,
  SecurityTab,
  usePersonalSettingsForm,
  useUnsavedChangesBlocker,
  type PersonalTabId,
} from "@/features/settings";

/**
 * Personal settings shell (`/settings`, every role). All form logic lives in
 * `usePersonalSettingsForm`; the three sections are shared components. The
 * tab strip, dirty indicators and navigation blocker intentionally mirror
 * the business settings surface (`/owner/settings`) so both settings pages
 * behave as one system.
 */
export default function Settings() {
  const { t } = useTranslation("common");
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const {
    preferences,
    updatePreferences,
    setLanguage,
    saving: preferencesSaving,
  } = usePreferences();

  const requestedTab = searchParams.get("tab") as PersonalTabId | null;
  const form = usePersonalSettingsForm({ requestedTab });
  const {
    activeTab,
    visibleTabs,
    enrollmentPending,
    initialLoading,
    loadError,
    isOwnerLike,
    roleLabel,
  } = form;

  const setActiveTab = (tab: string) => setSearchParams({ tab });
  const isRtl = document.documentElement.dir === "rtl";

  // Profile/password state is kept at page level, so switching tabs never
  // loses edits; leaving the page does. The blocker covers that case with
  // the same confirm dialog the business settings use.
  const navigationBlocker = useUnsavedChangesBlocker(
    form.isDirty && !enrollmentPending,
  );
  const dirtyLabel = form.profileDirty
    ? t("personalSettings.tabProfile")
    : t("personalSettings.tabSecurity");

  const tabIsDirty = (id: string): boolean =>
    id === "profile"
      ? form.profileDirty
      : id === "security"
        ? form.passwordDirty
        : false;
  const dirtyTabsCount = visibleTabs.filter((tab) =>
    tabIsDirty(tab.id),
  ).length;

  // Roving-tabindex arrow navigation (APG tabs pattern), RTL-aware.
  const handleTabKeyDown = (e: React.KeyboardEvent, currentId: string) => {
    const ids = visibleTabs.map((tab) => tab.id);
    const idx = ids.indexOf(currentId as PersonalTabId);
    if (idx < 0) return;
    const rtl = document.documentElement.dir === "rtl";
    let nextIdx: number | null = null;
    if (
      e.key === "ArrowDown" ||
      (e.key === "ArrowRight" && !rtl) ||
      (e.key === "ArrowLeft" && rtl)
    ) {
      nextIdx = (idx + 1) % ids.length;
    } else if (
      e.key === "ArrowUp" ||
      (e.key === "ArrowRight" && rtl) ||
      (e.key === "ArrowLeft" && !rtl)
    ) {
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
        <PageHeader
          title={t("personalSettings.title")}
          subtitle={t("personalSettings.subtitle")}
          badge={t("personalSettings.badge")}
          icon={SettingsIcon}
        />
        <PremiumCard className="border-dashed">
          <div className="flex flex-col items-center gap-4 py-14 text-center">
            <p className="text-lg font-black text-content">
              {t("personalSettings.loadErrorTitle")}
            </p>
            <p className="max-w-md text-sm font-bold text-content-secondary">
              {loadError}
            </p>
            <Button onClick={form.fetchProfile} loading={form.loading}>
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
            {form.isDirty && (
              <Badge
                variant="warning"
                className="h-9 rounded-xl px-4 text-[11px] font-black tabular-nums"
              >
                {t("personalSettings.unsavedBadge")} · {dirtyTabsCount}
              </Badge>
            )}
            <Badge
              variant="primary"
              className="h-9 rounded-xl px-4 text-[11px] font-black gap-1.5"
            >
              <ShieldCheck size={14} /> {roleLabel}
            </Badge>
            {isOwnerLike && (
              <Button
                variant="outline"
                onClick={() => navigate("/owner/settings")}
                className="h-9 rounded-xl px-4 text-xs font-black"
              >
                <Store size={14} className="ms-1.5" />{" "}
                {t("personalSettings.shopSettings")}
              </Button>
            )}
          </div>
        }
      />

      <AccountHero
        profileData={form.profileData}
        avatarUrl={form.getAvatarUrl()}
        avatarLoading={form.avatarLoading}
        roleLabel={roleLabel}
        isBarber={form.isBarber}
        completeness={form.profileCompleteness}
        onAvatarUpload={form.handleAvatarUpload}
      />

      {/* Tabs + content */}
      <div className="flex flex-col lg:flex-row gap-6">
        <aside className="w-full lg:w-[280px] shrink-0">
          <div
            role="tablist"
            aria-label={t("personalSettings.tabsAria")}
            aria-orientation="vertical"
            className="sticky top-24 flex lg:flex-col gap-2 overflow-x-auto pb-4 lg:pb-2 no-scrollbar snap-x snap-mandatory bg-raised/60 p-2 rounded-2xl border border-line lg:p-3"
          >
            {visibleTabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              const isTabDirty = tabIsDirty(tab.id);
              return (
                <button
                  key={tab.id}
                  id={`account-tab-${tab.id}`}
                  role="tab"
                  type="button"
                  aria-selected={isActive}
                  aria-controls={`account-panel-${tab.id}`}
                  tabIndex={isActive ? 0 : -1}
                  onKeyDown={(e) => handleTabKeyDown(e, tab.id)}
                  onClick={() => setActiveTab(tab.id)}
                  className={cn(
                    "relative flex items-center justify-between min-w-[205px] lg:min-w-full px-4 py-3 rounded-xl transition-colors duration-base group snap-start border text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                    isActive
                      ? "bg-accent/10 text-accent border-accent/25 z-10"
                      : "bg-transparent text-content-secondary hover:bg-sunken hover:text-accent border-transparent",
                  )}
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <span
                      className={cn(
                        "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-colors",
                        isActive
                          ? "bg-accent/15 text-accent"
                          : "bg-sunken text-content-secondary group-hover:bg-accent/10 group-hover:text-accent",
                      )}
                    >
                      <Icon size={18} strokeWidth={isActive ? 2.5 : 2} />
                    </span>
                    <span className="min-w-0">
                      <span className="block whitespace-nowrap text-label-sm font-semibold leading-none">
                        {t(tab.label)}
                      </span>
                      <span
                        className={cn(
                          "block text-[11px] font-semibold mt-1",
                          isActive ? "text-accent/70" : "text-content-tertiary",
                        )}
                      >
                        {t(tab.desc)}
                      </span>
                    </span>
                    {isTabDirty && (
                      <>
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full bg-warning"
                          aria-hidden="true"
                        />
                        <span className="sr-only">
                          {t("personalSettings.unsavedBadge")}
                        </span>
                      </>
                    )}
                  </span>
                  <span
                    className={cn(
                      "h-6 w-6 shrink-0 rounded-lg flex items-center justify-center transition-colors",
                      isActive
                        ? cn("bg-accent/15 text-accent", isRtl && "rotate-180")
                        : "opacity-0",
                    )}
                    aria-hidden="true"
                  >
                    <ChevronRight size={14} strokeWidth={3} />
                  </span>
                </button>
              );
            })}
          </div>

          <PremiumCard
            className="hidden lg:block mt-6 bg-gradient-to-br from-accent/5 to-transparent border-dashed p-5"
            hoverable={false}
          >
            <div className="flex items-center gap-2 text-[10px] font-black tracking-widest text-accent mb-2">
              <Clock size={14} /> {t("personalSettings.unifiedPathTitle")}
            </div>
            <p className="text-xs font-bold leading-relaxed text-content-secondary">
              {t("personalSettings.unifiedPathStart")}{" "}
              <span className="text-content font-black" dir="ltr">
                /settings
              </span>{" "}
              {t("personalSettings.unifiedPathMiddle")}{" "}
              <button
                type="button"
                onClick={() => navigate("/owner/settings")}
                className="text-accent underline font-black"
              >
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
              <Lock
                size={18}
                className="mt-0.5 shrink-0 text-warning"
                aria-hidden="true"
              />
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
              <motion.div
                key="profile"
                role="tabpanel"
                id="account-panel-profile"
                aria-labelledby="account-tab-profile"
                tabIndex={-1}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                className="space-y-6 focus-visible:outline-none"
              >
                <ProfileTab
                  profileData={form.profileData}
                  setProfileData={form.setProfileData}
                  isBarber={form.isBarber}
                  loading={form.loading}
                  onSubmit={form.handleProfileSubmit}
                />
              </motion.div>
            )}

            {activeTab === "security" && (
              <motion.div
                key="security"
                role="tabpanel"
                id="account-panel-security"
                aria-labelledby="account-tab-security"
                tabIndex={-1}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                className="focus-visible:outline-none"
              >
                <SecurityTab
                  passwordData={form.passwordData}
                  setPasswordData={form.setPasswordData}
                  loading={form.loading}
                  onSubmit={form.handlePasswordSubmit}
                />
              </motion.div>
            )}

            {activeTab === "preferences" && (
              <motion.div
                key="preferences"
                role="tabpanel"
                id="account-panel-preferences"
                aria-labelledby="account-tab-preferences"
                tabIndex={-1}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                className="space-y-6 focus-visible:outline-none"
              >
                <PreferencesTab
                  language={preferences.language}
                  notificationsEnabled={preferences.notifications_enabled}
                  notificationsSaving={preferencesSaving}
                  onLanguageChange={(lang) => setLanguage(lang)}
                  onNotificationsChange={(enabled) =>
                    updatePreferences({ notifications_enabled: enabled })
                  }
                  onOpenShopSettings={() => navigate("/owner/settings")}
                />
              </motion.div>
            )}
          </AnimatePresence>
        </main>
      </div>

      <ConfirmDialog
        open={navigationBlocker.state === "blocked"}
        onOpenChange={(open) => {
          if (!open && navigationBlocker.state === "blocked") {
            navigationBlocker.reset();
          }
        }}
        title={t("personalSettings.unsavedTitle")}
        description={t("personalSettings.unsavedDesc", { label: dirtyLabel })}
        confirmText={t("personalSettings.continueWithoutSaving")}
        cancelText={t("personalSettings.goBack")}
        variant="danger"
        onConfirm={() => {
          if (navigationBlocker.state === "blocked") {
            navigationBlocker.proceed();
          }
        }}
      />
    </div>
  );
}
