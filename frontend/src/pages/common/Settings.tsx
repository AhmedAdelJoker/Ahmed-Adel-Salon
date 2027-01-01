import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useTranslation } from "react-i18next";
import {
  ChevronRight,
  Lock,
  ShieldCheck,
  Store,
  User,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageHeader, PremiumCard, SkeletonCard } from "@/components/shared/PremiumUI";
import ConfirmDialog from "@/components/shared/ConfirmDialog";
import { usePreferences } from "@/context/PreferencesContext";
import { useAuth } from "@/context/AuthContext";
import {
  AccountHero,
  AppearanceTab,
  PERSONAL_SETTINGS_GROUPS,
  PreferencesTab,
  ProfileTab,
  SecurityTab,
  SettingsSearch,
  usePersonalSettingsForm,
  useUnsavedChangesBlocker,
  type PersonalTabId,
  type SettingsSearchDestination,
} from "@/features/settings";
import { cn } from "@/lib/core/utils";

/**
 * Personal settings: one surface for every role.
 *
 * The shell owns URL state, keyboard navigation, dirty guards and the identity
 * strip; each tab owns its form. Appearance is a tab here (not a second page),
 * and preferences covers language and notifications only.
 */
export default function Settings() {
  const { t, i18n } = useTranslation("common");
  const { t: at } = useTranslation("appearance");
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const {
    preferences,
    updatePreferences,
    setLanguage,
    saving: preferencesSaving,
    error: preferencesError,
  } = usePreferences();
  const { logout } = useAuth();

  const requestedTab = searchParams.get("tab") as PersonalTabId | null;
  const form = usePersonalSettingsForm({
    requestedTab,
    onPasswordChanged: () => {
      // The server rotated token_version, so this session's token is invalid
      // too. Explain it and land on login deliberately instead of letting the
      // next request fail with a surprise 401.
      navigate("/login", {
        state: { message: t("personalSettings.passwordChangedRelogin") },
      });
      logout({ silent: true, redirect: false });
    },
  });
  const {
    activeTab,
    visibleTabs,
    enrollmentPending,
    initialLoading,
    loadError,
    isOwnerLike,
    roleLabel,
  } = form;

  const isRtl = i18n.dir() === "rtl";
  const reducedMotion = useReducedMotion();
  const tabListRef = useRef<HTMLDivElement>(null);

  // The rail is vertical on desktop and a horizontal strip below `lg`.
  // `aria-orientation` must describe the rendered layout, not a fixed guess.
  const [isWideLayout, setIsWideLayout] = useState(
    () =>
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(min-width: 1024px)").matches,
  );
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }
    const media = window.matchMedia("(min-width: 1024px)");
    const onChange = () => setIsWideLayout(media.matches);
    media.addEventListener?.("change", onChange);
    return () => media.removeEventListener?.("change", onChange);
  }, []);

  const setActiveTab = (tab: string) => setSearchParams({ tab });

  // Profile/password edits live at page level, so switching tabs keeps them;
  // leaving the page would lose them. Same guard pattern as business settings.
  const navigationBlocker = useUnsavedChangesBlocker(
    form.isDirty && !enrollmentPending,
  );
  const dirtyLabel = form.profileDirty
    ? t("personalSettings.tabProfile")
    : t("personalSettings.tabSecurity");
  const dirtyTabsCount = visibleTabs.filter((tab) =>
    tab.id === "profile"
      ? form.profileDirty
      : tab.id === "security"
        ? form.passwordDirty
        : false,
  ).length;

  const groupedTabs = PERSONAL_SETTINGS_GROUPS.map((group) => ({
    ...group,
    tabs: visibleTabs.filter((tab) => tab.group === group.id),
  })).filter((group) => group.tabs.length > 0);

  const orderedTabIds = groupedTabs.flatMap((group) =>
    group.tabs.map((tab) => tab.id),
  );

  // Search index: every visible tab plus the fields/sections worth jumping
  // to. Labels reuse the strings already on screen, so search speaks the
  // active language with no second dictionary to keep in sync.
  const searchDestinations: SettingsSearchDestination[] = [
    ...visibleTabs.map((tab) => ({
      id: `tab-${tab.id}`,
      label: t(tab.label),
      tab: tab.id,
      fieldId: null,
    })),
    ...(enrollmentPending
      ? []
      : [
          {
            id: "profile-fullname",
            label: t("personalSettings.fullName"),
            tab: "profile",
            fieldId: "account-fullname",
          },
          {
            id: "profile-email",
            label: t("personalSettings.email"),
            tab: "profile",
            fieldId: "account-email",
          },
          ...(form.isBarber
            ? [
                {
                  id: "profile-displayname",
                  label: t("personalSettings.displayName"),
                  tab: "profile",
                  fieldId: "account-displayname",
                },
              ]
            : []),
        ]),
    {
      id: "security-password",
      label: t("personalSettings.newPassword"),
      tab: "security",
      fieldId: "account-new-password",
    },
    ...(!enrollmentPending
      ? [
          {
            id: "appearance-theme",
            label: at("sections.theme.title"),
            tab: "appearance",
            fieldId: "appearance-theme",
          },
          {
            id: "appearance-accent",
            label: at("sections.accent.title"),
            tab: "appearance",
            fieldId: "appearance-accent",
          },
          {
            id: "appearance-density",
            label: at("sections.density.title"),
            tab: "appearance",
            fieldId: "appearance-density",
          },
          {
            id: "appearance-motion",
            label: at("sections.motion.title"),
            tab: "appearance",
            fieldId: "appearance-motion",
          },
          {
            id: "appearance-contrast",
            label: at("sections.contrast.title"),
            tab: "appearance",
            fieldId: "appearance-contrast",
          },
          {
            id: "preferences-language",
            label: t("personalSettings.languageTitle"),
            tab: "preferences",
            fieldId: "preferences-language",
          },
          {
            id: "preferences-notifications",
            label: t("personalSettings.notificationsTitle"),
            tab: "preferences",
            fieldId: "preferences-notifications",
          },
        ]
      : []),
  ];

  // Returns whether the target existed, so callers can retry while panels mount.
  const focusSearchDestination = (fieldId: string): boolean => {
    const target = document.getElementById(fieldId);
    if (!target) return false;
    if (typeof target.scrollIntoView === "function") {
      target.scrollIntoView({
        behavior: reducedMotion ? "auto" : "smooth",
        block: "center",
      });
    }
    if (typeof target.focus === "function") {
      target.focus({ preventScroll: true });
    }
    return true;
  };

  const goToSearchDestination = (dest: SettingsSearchDestination) => {
    setActiveTab(dest.tab);
    if (!dest.fieldId) return;
    const fieldId = dest.fieldId;
    // Panels mount after the URL change (and the exit animation), so retry
    // until the target exists instead of assuming it is already in the DOM:
    // a few frames cover the fast path, the timeout covers a panel that only
    // mounts after the transition finishes. Focusing is idempotent, so the
    // fallback is harmless when the frame loop already got there.
    const focusOverFrames = (framesLeft: number) => {
      if (focusSearchDestination(fieldId) || framesLeft <= 0) return;
      requestAnimationFrame(() => focusOverFrames(framesLeft - 1));
    };
    focusOverFrames(10);
    window.setTimeout(() => focusSearchDestination(fieldId), 250);
  };

  // Ctrl/Cmd+K focuses settings search, wherever focus is on this page.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        const input = document.getElementById(
          "settings-search-input",
        ) as HTMLInputElement | null;
        if (input) {
          event.preventDefault();
          input.focus();
          input.select?.();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Roving-tabindex arrow navigation (APG tabs pattern), RTL-aware.
  const handleTabKeyDown = (e: React.KeyboardEvent, currentId: string) => {
    const idx = orderedTabIds.indexOf(currentId as PersonalTabId);
    if (idx < 0) return;
    let nextIdx: number | null = null;
    if (
      e.key === "ArrowDown" ||
      (e.key === "ArrowRight" && !isRtl) ||
      (e.key === "ArrowLeft" && isRtl)
    ) {
      nextIdx = (idx + 1) % orderedTabIds.length;
    } else if (
      e.key === "ArrowUp" ||
      (e.key === "ArrowRight" && isRtl) ||
      (e.key === "ArrowLeft" && !isRtl)
    ) {
      nextIdx = (idx - 1 + orderedTabIds.length) % orderedTabIds.length;
    } else if (e.key === "Home") {
      nextIdx = 0;
    } else if (e.key === "End") {
      nextIdx = orderedTabIds.length - 1;
    }
    if (nextIdx === null) return;
    e.preventDefault();
    const nextId = orderedTabIds[nextIdx];
    setActiveTab(nextId);
    requestAnimationFrame(() => {
      document.getElementById(`account-tab-${nextId}`)?.focus();
    });
  };

  // Keep the selected pill in view on the mobile strip. Only scrolls when the
  // strip actually overflows, so the desktop vertical rail is untouched.
  useEffect(() => {
    const strip = tabListRef.current;
    const selected = document.getElementById(`account-tab-${activeTab}`);
    if (!strip || !selected || strip.scrollWidth <= strip.clientWidth) return;
    selected.scrollIntoView({
      behavior: reducedMotion ? "auto" : "smooth",
      block: "nearest",
      inline: "center",
    });
  }, [activeTab, reducedMotion]);

  const header = (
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
          {form.isDirty ? (
            <Badge
              variant="warning"
              className="h-9 rounded-xl px-4 text-label-sm font-semibold tabular-nums"
            >
              {t("personalSettings.unsavedBadge")} · {dirtyTabsCount}
            </Badge>
          ) : null}
          <Badge
            variant="primary"
            className="h-9 gap-1.5 rounded-xl px-4 text-label-sm font-semibold"
          >
            <ShieldCheck size={14} aria-hidden="true" /> {roleLabel}
          </Badge>
          {isOwnerLike ? (
            <Button
              variant="outline"
              onClick={() => navigate("/owner/settings")}
              className="h-9 rounded-xl px-4 text-xs font-semibold"
            >
              <Store size={14} className="ms-1.5" aria-hidden="true" />
              {t("personalSettings.shopSettings")}
            </Button>
          ) : null}
        </div>
      }
    />
  );

  if (initialLoading) {
    return (
      <div className="erp-page-container space-y-6 pb-16">
        {header}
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
        {header}
        <PremiumCard className="border-dashed" hoverable={false}>
          <div className="flex flex-col items-center gap-4 py-14 text-center">
            <p className="text-lg font-bold text-content">
              {t("personalSettings.loadErrorTitle")}
            </p>
            <p className="max-w-md text-sm font-semibold text-content-secondary">
              {loadError}
            </p>
            <Button onClick={form.fetchProfile} loading={form.loading}>
              {t("personalSettings.retry")}
            </Button>
          </div>
        </PremiumCard>
      </div>
    );
  }

  return (
    <div className="erp-page-container space-y-6 pb-16">
      {header}

      <AccountHero
        profileData={form.profileData}
        avatarUrl={form.getAvatarUrl()}
        avatarLoading={form.avatarLoading}
        roleLabel={roleLabel}
        isBarber={form.isBarber}
        completeness={form.profileCompleteness}
        onAvatarUpload={enrollmentPending ? undefined : form.handleAvatarUpload}
      />

      <div className="flex flex-col items-start gap-6 lg:flex-row">
        <aside className="w-full shrink-0 lg:w-[272px]">
          <div className="space-y-3 lg:sticky lg:top-[calc(var(--header-h)+1rem)]">
            <div className="rounded-2xl border border-line bg-raised/80 p-2 shadow-elev1 backdrop-blur-sm">
              <SettingsSearch
                destinations={searchDestinations}
                placeholder={t("personalSettings.searchPlaceholder")}
                ariaLabel={t("personalSettings.searchPlaceholder")}
                noResultsLabel={t("personalSettings.searchNoResults")}
                clearLabel={t("personalSettings.searchClear")}
                tabSuffix={(tabId) =>
                  t("personalSettings.searchIn", {
                    tab: t(
                      visibleTabs.find((tab) => tab.id === tabId)?.label ??
                        "personalSettings.tabProfile",
                    ),
                  })
                }
                onNavigate={goToSearchDestination}
                className="mb-1.5"
              />
              <div
                ref={tabListRef}
                role="tablist"
                aria-label={t("personalSettings.tabsAria")}
                aria-orientation={isWideLayout ? "vertical" : "horizontal"}
                className="flex snap-x snap-mandatory gap-1.5 overflow-x-auto pb-1 no-scrollbar lg:flex-col lg:overflow-visible lg:pb-0"
              >
                {groupedTabs.map((group) => (
                  // No role="group" here: a group node between tablist and
                  // tabs breaks ARIA ownership (axe required-parent /
                  // required-children). Plain wrappers flatten in the
                  // accessibility tree, and the visual-only heading is
                  // presentation so the tablist owns its tabs directly.
                  <div key={group.id} className="contents lg:block">
                    <span
                      role="presentation"
                      className="hidden items-center gap-2 px-2 pb-1 pt-3 text-label-sm font-semibold tracking-wide text-content-tertiary lg:flex"
                    >
                      {t(group.label)}
                      <span className="h-px flex-1 bg-line/60" aria-hidden="true" />
                    </span>
                    {group.tabs.map((tab) => {
                      const Icon = tab.icon;
                      const isActive = activeTab === tab.id;
                      const isTabDirty =
                        (tab.id === "profile" && form.profileDirty) ||
                        (tab.id === "security" && form.passwordDirty);
                      return (
                        <button
                          key={tab.id}
                          id={`account-tab-${tab.id}`}
                          role="tab"
                          type="button"
                          aria-selected={isActive}
                          aria-controls={
                            isActive ? `account-panel-${tab.id}` : undefined
                          }
                          tabIndex={isActive ? 0 : -1}
                          onKeyDown={(e) => handleTabKeyDown(e, tab.id)}
                          onClick={() => setActiveTab(tab.id)}
                          className={cn(
                            "group relative flex shrink-0 snap-start items-center gap-3 rounded-xl border px-3 py-2.5 text-start transition-colors duration-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 lg:w-full",
                            isActive
                              ? "border-accent/30 bg-accent/10 text-accent"
                              : "border-transparent text-content-secondary hover:bg-sunken hover:text-content",
                          )}
                        >
                          <span
                            className={cn(
                              "flex size-8 shrink-0 items-center justify-center rounded-lg transition-colors",
                              isActive
                                ? "bg-accent/15 text-accent"
                                : "bg-sunken text-content-secondary group-hover:text-content",
                            )}
                          >
                            <Icon size={16} aria-hidden="true" />
                          </span>
                          <span className="min-w-0">
                            <span className="block whitespace-nowrap text-label-md font-semibold">
                              {t(tab.label)}
                            </span>
                            <span
                              className={cn(
                                "mt-0.5 hidden text-body-xs lg:block",
                                isActive
                                  ? "text-accent/80"
                                  : "text-content-tertiary",
                              )}
                            >
                              {t(tab.desc)}
                            </span>
                          </span>
                          {isTabDirty ? (
                            <>
                              <span
                                className="ms-auto size-2 shrink-0 rounded-full bg-warning"
                                aria-hidden="true"
                              />
                              <span className="sr-only">
                                {t("personalSettings.unsavedBadge")}
                              </span>
                            </>
                          ) : null}
                          <ChevronRight
                            size={14}
                            className={cn(
                              "ms-auto hidden shrink-0 transition-opacity lg:block",
                              isActive ? "opacity-100" : "opacity-0",
                              isRtl && "rotate-180",
                            )}
                            aria-hidden="true"
                          />
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>

            {isOwnerLike ? (
              <button
                type="button"
                onClick={() => navigate("/owner/settings")}
                className="flex w-full items-center gap-3 rounded-xl border border-line bg-raised/60 px-3.5 py-3 text-start transition-colors duration-base hover:border-accent/30 hover:bg-sunken/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
              >
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent/10 text-accent">
                  <Store size={15} aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-label-md font-semibold text-content">
                    {t("personalSettings.shopSettings")}
                  </span>
                  <span className="block truncate text-body-xs text-content-tertiary">
                    {t("personalSettings.shopSettingsHint")}
                  </span>
                </span>
                <ChevronRight
                  size={14}
                  className={cn("shrink-0 text-content-tertiary", isRtl && "rotate-180")}
                  aria-hidden="true"
                />
              </button>
            ) : null}
          </div>
        </aside>

        <main
          role="tabpanel"
          id={`account-panel-${activeTab}`}
          aria-labelledby={`account-tab-${activeTab}`}
          tabIndex={-1}
          className="min-w-0 flex-1 focus-visible:outline-none"
        >
          {enrollmentPending ? (
            <div
              role="status"
              className="mb-5 flex items-start gap-3 rounded-2xl border border-warning-line bg-warning-bg p-4"
            >
              <Lock
                size={18}
                className="mt-0.5 shrink-0 text-warning-content"
                aria-hidden="true"
              />
              <div className="space-y-1">
                <p className="text-sm font-semibold text-warning-content">
                  {t("personalSettings.enrollmentTitle")}
                </p>
                <p className="text-xs font-semibold leading-relaxed text-warning-content/80">
                  {t("personalSettings.enrollmentBody")}
                </p>
              </div>
            </div>
          ) : null}

          <AnimatePresence mode="wait">
            <motion.div
              key={activeTab}
              initial={reducedMotion ? false : { opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -4 }}
              transition={{ duration: reducedMotion ? 0.01 : 0.16, ease: "easeOut" }}
            >
              {activeTab === "profile" && !enrollmentPending ? (
                <ProfileTab
                  profileData={form.profileData}
                  setProfileData={form.setProfileData}
                  isBarber={form.isBarber}
                  loading={form.loading}
                  emailError={form.emailError}
                  dirty={form.profileDirty}
                  onSubmit={form.handleProfileSubmit}
                />
              ) : null}

              {activeTab === "security" ? (
                <SecurityTab
                  passwordData={form.passwordData}
                  setPasswordData={form.setPasswordData}
                  loading={form.loading}
                  errors={form.passwordErrors}
                  onClearError={form.clearPasswordError}
                  onSubmit={form.handlePasswordSubmit}
                />
              ) : null}

              {activeTab === "appearance" ? <AppearanceTab /> : null}

              {activeTab === "preferences" ? (
                <PreferencesTab
                  language={preferences.language}
                  notificationsEnabled={preferences.notifications_enabled}
                  saving={preferencesSaving}
                  error={preferencesError}
                  onLanguageChange={(lang) => void setLanguage(lang)}
                  onNotificationsChange={(enabled) =>
                    void updatePreferences({ notifications_enabled: enabled })
                  }
                  onOpenShopSettings={
                    isOwnerLike ? () => navigate("/owner/settings") : undefined
                  }
                />
              ) : null}
            </motion.div>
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
