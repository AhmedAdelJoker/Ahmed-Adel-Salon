import { useAuth } from "@/context/AuthContext";
import {
  useRef,
  useState,
  useEffect,
  useMemo,
  useCallback,
  lazy,
  Suspense,
} from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams, useNavigate } from "react-router-dom";
import {
  ChevronRight,
  ShieldCheck,
  Settings as SettingsIcon,
  Globe,
  Clock,
  Upload,
} from "lucide-react";
import { useSeedBusinessSettingsCache } from "@/features/business-settings/hooks/useBusinessSettingsQuery";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/core/utils";

import { motion, useReducedMotion } from "framer-motion";

import {
  PageHeader,
  ContentPanel,
  SkeletonCard,
} from "@/components/shared/PremiumUI";
import ConfirmDialog from "@/components/shared/ConfirmDialog";

// Tab panels load on demand: opening settings ships only the active tab's
// code instead of all seven panels at once.
const WorkingHoursPanel = lazy(() => import("@/pages/owner/WorkingHoursPanel"));
const ServicesManagement = lazy(
  () => import("@/pages/owner/ServicesManagement"),
);
const SecurityAccess = lazy(() => import("@/pages/owner/SecurityAccess"));
const BusinessSettingsPage = lazy(
  () => import("@/pages/owner/BusinessSettingsPage"),
);
const UsersPanel = lazy(() => import("@/pages/owner/UsersPanel"));
const LoyaltySettingsPanel = lazy(
  () => import("@/pages/owner/LoyaltySettingsPanel"),
);

import { Badge } from "@/components/ui/badge";
import { AnimatePresence } from "framer-motion";

import {
  SETTINGS_TABS,
  SETTINGS_TAB_GROUPS,
  SettingsSearch,
  ShopTab,
  SHOP_FIELD_KEYS,
  SHOP_FIELD_LABEL_KEYS,
  shopFieldDomId,
  useUnsavedChangesBlocker,
  useShopSettingsForm,
  type ShopField,
  type SettingsSearchDestination,
} from "@/features/settings";
const Settings = () => {
  // The POS-domain fields (VAT, read-only money references) use the `pos`
  // namespace; every other user-facing string comes from `owner` via t().
  const { t, i18n } = useTranslation("pos");
  const { t: ot } = useTranslation("owner");
  const isArabic = (i18n.resolvedLanguage || i18n.language || "ar").startsWith(
    "ar",
  );
  const isRtl = isArabic || document.documentElement.dir === "rtl";
  const listSeparator = isArabic ? "، " : ", ";
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const seedSettingsCache = useSeedBusinessSettingsCache();
  const isOwnerLike = useMemo(() => {
    const role = String(user?.role || "").toUpperCase();
    return ["OWNER", "ADMIN"].includes(role);
  }, [user?.role]);

  const visibleTabs = useMemo(
    () =>
      isOwnerLike
        ? SETTINGS_TABS
        : SETTINGS_TABS.filter((t) => t.id === "hours"),
    [isOwnerLike],
  );

  const groupedTabs = useMemo(
    () =>
      SETTINGS_TAB_GROUPS.map((group) => ({
        ...group,
        tabs: visibleTabs.filter((tab) => tab.group === group.id),
      })).filter((group) => group.tabs.length > 0),
    [visibleTabs],
  );

  const orderedTabIds = useMemo(
    (): string[] =>
      groupedTabs.flatMap((group) => group.tabs.map((tab) => tab.id)),
    [groupedTabs],
  );

  // Settings search destinations: every visible tab plus every shop form
  // field (focusable by id via focusShopField below) and the shop tab's
  // secondary blocks (logo, print settings, receipt preview). Labels reuse
  // the existing translation keys, so search speaks the active language.
  const searchDestinations = useMemo(() => {
    const tabs = visibleTabs.map((tab) => ({
      id: `tab-${tab.id}`,
      label: ot(tab.key),
      tab: tab.id,
      fieldId: null as string | null,
    }));
    if (!isOwnerLike) return tabs;
    const fieldTargets: Partial<Record<ShopField, string>> = {
      address: "settings-address-country",
      logo_url: "settings-logo-dropzone",
    };
    const shopFields = SHOP_FIELD_KEYS.map((field) => ({
      id: `shop-${field}`,
      label:
        field === "tax_rate"
          ? t("pos:settings_tax.label")
          : ot(SHOP_FIELD_LABEL_KEYS[field] ?? "settings.tabShop"),
      tab: "shop",
      fieldId: fieldTargets[field] ?? shopFieldDomId(field),
    }));
    const shopBlocks = [
      {
        id: "shop-print",
        label: ot("settings.printSettingsTitle"),
        tab: "shop",
        fieldId: "settings-print-logo",
      },
      {
        id: "shop-receipt",
        label: ot("settings.receiptPreview"),
        tab: "shop",
        fieldId: "settings-receipt-preview",
      },
    ];
    const websiteSections: SettingsSearchDestination[] = [
      {
        id: "website-content",
        label: ot("businessSettings.tabWebsite"),
        tab: "website",
        fieldId: "website-main-panel-website",
        section: "website",
      },
      {
        id: "website-share",
        label: ot("businessSettings.tabShare"),
        tab: "website",
        fieldId: "website-main-panel-share",
        section: "share",
      },
      {
        id: "website-preview",
        label: ot("businessSettings.tabPreview"),
        tab: "website",
        fieldId: "website-main-panel-preview",
        section: "preview",
      },
    ];
    return [...tabs, ...shopFields, ...shopBlocks, ...websiteSections];
    // ot/t identities change with the active language.
  }, [isOwnerLike, visibleTabs, i18n.language]);

  const requestedTab = searchParams.get("tab");
  // Deep link into a sub-section of the active tab (currently the website
  // tab's content/share/preview switcher): ?tab=website&section=share
  const sectionParam = searchParams.get("section");
  const isLegacyAccountTab =
    requestedTab === "profile" || requestedTab === "preferences";
  const activeTab = isLegacyAccountTab
    ? (requestedTab as string)
    : visibleTabs.some((tab) => tab.id === requestedTab)
      ? (requestedTab as string)
      : isOwnerLike
        ? "shop"
        : "hours";

  const [hoursDirty, setHoursDirty] = useState(false);
  const [extraDirty, setExtraDirty] = useState<
    Partial<Record<string, boolean>>
  >({});
  const [pendingTab, setPendingTab] = useState<string | null>(null);
  const [pendingSection, setPendingSection] = useState<string | null>(null);
  const [settingsVersion, setSettingsVersion] = useState<number | undefined>(
    undefined,
  );
  const reducedMotion = useReducedMotion();
  const tabListRef = useRef<HTMLDivElement>(null);

  const shopForm = useShopSettingsForm({
    activeTab,
    isOwnerLike,
    settingsVersion,
    onSettingsVersionChange: setSettingsVersion,
  });
  const {
    isDirty: shopIsDirty,
    focusShopField,
    discardLocalEdits,
    publicSiteStale,
    shopStaleFields,
    publishing,
    handlePublish,
    sharedSettings,
    logoRemoveOpen,
    setLogoRemoveOpen,
    mergeOpen,
    setMergeOpen,
    useServerOpen,
    setUseServerOpen,
    useConflictServerVersion,
    handleShopSubmit,
    handleLogoRemove,
    restoreTarget,
    setRestoreTarget,
    restoring,
    handleRestoreRevision,
  } = shopForm;

  const setTabDirty = useCallback((tab: string, dirty: boolean) => {
    setExtraDirty((prev) =>
      prev[tab] === dirty ? prev : { ...prev, [tab]: dirty },
    );
  }, []);

  const tabIsDirty = useCallback(
    (id: string): boolean =>
      id === "shop"
        ? shopIsDirty
        : id === "hours"
          ? hoursDirty
          : Boolean(extraDirty[id]),
    [shopIsDirty, hoursDirty, extraDirty],
  );
  const dirtyTabsCount = visibleTabs.filter((tab) =>
    tabIsDirty(tab.id),
  ).length;

  const anyDirty = visibleTabs.some((tab) => tabIsDirty(tab.id));
  // Leaving the page (sidebar, links) while dirty used to lose edits silently;
  // the blocker shows the same confirm dialog as switching tabs.
  const navigationBlocker = useUnsavedChangesBlocker(anyDirty);
  const dirtyLabel = useMemo(() => {
    if (activeTab === "shop" && shopIsDirty) return ot("settings.dirtyShop");
    if (activeTab === "hours" && hoursDirty) return ot("settings.dirtyHours");
    if (anyDirty) return ot("settings.thisSection");
    return null;
  }, [activeTab, shopIsDirty, hoursDirty, anyDirty, ot]);

  const commitTab = useCallback(
    (tab: string, section?: string | null) => {
      // Confirming the unsaved dialog discards pending edits, not merely hides the warning.
      discardLocalEdits();
      setHoursDirty(false);
      setExtraDirty({});
      setSearchParams(section ? { tab, section } : { tab });
      setPendingTab(null);
      setPendingSection(null);
    },
    [setSearchParams, discardLocalEdits],
  );

  const requestTab = useCallback(
    (tab: string, section?: string | null): boolean => {
      if (tab === activeTab) {
        // Same-tab section switches (website sub-tabs) never discard edits.
        if (section) setSearchParams({ tab, section });
        return true;
      }
      if (anyDirty) {
        setPendingTab(tab);
        setPendingSection(section ?? null);
        return false;
      }
      commitTab(tab, section);
      return true;
    },
    [activeTab, anyDirty, commitTab, setSearchParams],
  );

  useEffect(() => {
    const handlePopState = () => {
      const requested = new URLSearchParams(window.location.search).get("tab");
      const target =
        requested && visibleTabs.some((t) => t.id === requested)
          ? requested
          : isOwnerLike
            ? "shop"
            : "hours";
      if (target === activeTab) return;

      if (anyDirty) {
        // Browser already changed the URL; revert and confirm with the same in-app dialog.
        window.history.pushState(
          null,
          "",
          `${window.location.pathname}?tab=${activeTab}`,
        );
        setPendingTab(target);
        return;
      }
      setSearchParams({ tab: target }, { replace: true });
    };

    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [activeTab, anyDirty, isOwnerLike, setSearchParams, visibleTabs]);

  useEffect(() => {
    if (!anyDirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [anyDirty]);

  const handleTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    const keys = [
      "ArrowDown",
      "ArrowUp",
      "ArrowLeft",
      "ArrowRight",
      "Home",
      "End",
    ];
    if (!keys.includes(event.key)) return;
    event.preventDefault();
    const index = orderedTabIds.indexOf(activeTab);
    let nextIndex = index;
    const forward =
      event.key === "ArrowDown" ||
      (isRtl ? event.key === "ArrowLeft" : event.key === "ArrowRight");
    if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = orderedTabIds.length - 1;
    else if (forward) {
      nextIndex = (index + 1) % orderedTabIds.length;
    } else {
      nextIndex = (index - 1 + orderedTabIds.length) % orderedTabIds.length;
    }
    const nextTab = SETTINGS_TABS.find(
      (tab) => tab.id === orderedTabIds[nextIndex],
    );
    if (!nextTab) return;
    const moved = requestTab(nextTab.id);
    const focusTab = moved ? nextTab.id : activeTab;
    const node = tabListRef.current?.querySelector<HTMLButtonElement>(
      `#settings-tab-${focusTab}`,
    );
    node?.focus();
  };

  const goToSettingsDestination = (dest: SettingsSearchDestination) => {
    requestTab(dest.tab, dest.section ?? null);
    if (dest.fieldId) {
      const fieldId = dest.fieldId;
      // The shop form mounts after its fetch/skeleton; retry once mounted.
      window.setTimeout(() => focusShopField(fieldId), 450);
      window.setTimeout(() => focusShopField(fieldId), 1100);
    }
  };

  // Keep the active tab visible in the horizontal strip on narrow screens:
  // arriving via a deep link (?tab=loyalty) used to land with the selected
  // pill scrolled out of view.
  useEffect(() => {
    const strip = tabListRef.current;
    const selected = strip?.querySelector<HTMLElement>(
      `#settings-tab-${activeTab}`,
    );
    if (!strip || !selected) return;
    const left = Math.max(
      0,
      selected.offsetLeft - strip.clientWidth / 2 + selected.clientWidth / 2,
    );
    if (typeof strip.scrollTo === "function") {
      strip.scrollTo({ left, behavior: reducedMotion ? "auto" : "smooth" });
    } else {
      strip.scrollLeft = left;
    }
  }, [activeTab, reducedMotion]);

  // Deep-linked sub-section (?tab=website&section=share): the panel mounts
  // asynchronously (lazy chunk + data fetch), so poll briefly for its node,
  // then scroll to it and move focus there instead of leaving the user at
  // the top of the tab.
  useEffect(() => {
    if (activeTab !== "website" || !sectionParam) return;
    let cancelled = false;
    let attempts = 0;
    let timer = 0;
    const tryScroll = () => {
      if (cancelled) return;
      const target =
        document.getElementById(`website-main-panel-${sectionParam}`) ??
        document.getElementById(`website-section-${sectionParam}`) ??
        document.getElementById(sectionParam);
      if (target) {
        if (typeof target.scrollIntoView === "function") {
          target.scrollIntoView({
            behavior: reducedMotion ? "auto" : "smooth",
            block: "start",
          });
        }
        if (typeof target.focus === "function") {
          target.focus({ preventScroll: true });
        }
        return;
      }
      attempts += 1;
      if (attempts < 16) timer = window.setTimeout(tryScroll, 150);
    };
    timer = window.setTimeout(tryScroll, 50);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [activeTab, sectionParam, reducedMotion]);

  return (
    <div className="erp-page-container space-y-10 pb-24">
      <PageHeader
        title={
          isOwnerLike ? ot("settings.settingsTitle") : ot("settings.tabHours")
        }
        subtitle={
          isOwnerLike
            ? ot("settings.settingsSubtitle")
            : ot("settings.managerSubtitle")
        }
        icon={SettingsIcon}
        className={undefined}
        actions={
          <div className="flex items-center gap-2">
            {anyDirty && (
              <Badge
                variant="warning"
                className="h-10 rounded-xl px-4 text-label-sm font-semibold tabular-nums"
              >
                {ot("settings.unsavedBadge")} · {dirtyTabsCount}
              </Badge>
            )}
            <Badge
              variant="primary"
              className="h-10 rounded-xl px-5 text-label-sm font-semibold bg-accent/10 text-accent border-none shadow-sm"
            >
              <ShieldCheck size={16} className="ms-2" strokeWidth={2.5} />{" "}
              {isOwnerLike
                ? ot("settings.ownerAccess")
                : ot("settings.managerAccess")}
            </Badge>
          </div>
        }
      />
      {!isOwnerLike && (
        <div className="rounded-2xl border border-warning-line bg-warning-bg px-4 py-3 flex items-center gap-3 text-label-sm font-semibold text-warning-content">
          <Clock size={16} className="shrink-0" />
          {ot("settings.managerOnlyNote")}
        </div>
      )}

      {isOwnerLike && publicSiteStale && (
        <div
          role="status"
          className="flex flex-col sm:flex-row sm:items-center gap-3 rounded-2xl border border-info-line bg-info-bg px-4 py-3"
        >
          <Globe size={16} className="shrink-0 text-info" />
          <div className="flex-1 space-y-1">
            <p className="text-label-sm font-semibold leading-relaxed text-info-content">
              {ot("settings.staleNote")}
            </p>
            <p className="text-label-sm text-info-content/80">
              {ot("settings.publishHint")}
            </p>
            {shopStaleFields.length > 0 && (
              <p className="text-label-sm text-info-content/80">
                {ot("settings.staleFieldsLabel")}:{" "}
                {shopStaleFields.join(listSeparator)}
              </p>
            )}
          </div>
          <Button
            variant="primary"
            size="sm"
            onClick={handlePublish}
            loading={publishing}
            className="h-8 shrink-0 rounded-xl px-4 text-label-sm font-semibold"
          >
            <Upload size={13} className="ms-1" /> {ot("settings.publishNow")}
          </Button>
        </div>
      )}

      <div className="flex flex-col lg:flex-row gap-10">
        {/* Advanced Settings Navigation Sidebar */}
        <aside className="w-full lg:w-[320px] shrink-0">
          <SettingsSearch
            destinations={searchDestinations}
            placeholder={ot("settings.searchPlaceholder")}
            ariaLabel={ot("settings.searchPlaceholder")}
            noResultsLabel={ot("settings.searchNoResults")}
            tabSuffix={(tabId) =>
              ot("settings.searchIn", {
                tab: ot(
                  SETTINGS_TABS.find((tab) => tab.id === tabId)?.key ??
                    "settings.tabShop",
                ),
              })
            }
            onNavigate={goToSettingsDestination}
            className="mb-3"
          />
          <div
            ref={tabListRef}
            role="tablist"
            aria-label={ot("settings.tabsAria")}
            aria-orientation="vertical"
            className="sticky top-24 flex lg:flex-col gap-2 overflow-x-auto pb-4 lg:pb-2 no-scrollbar snap-x snap-mandatory bg-raised/60 lg:bg-raised/60 p-2 rounded-2xl border border-line lg:p-3 [mask-image:linear-gradient(to_right,transparent,black_6%,black_94%,transparent)] lg:[mask-image:none]"
          >
            {groupedTabs.map((group) => (
              <div
                key={group.id}
                role="group"
                aria-labelledby={`settings-group-${group.id}`}
                className="contents lg:flex lg:flex-col lg:gap-1.5"
              >
                <span
                  id={`settings-group-${group.id}`}
                  className="hidden lg:block px-2 pt-2 pb-1 text-[11px] font-bold text-content-tertiary"
                >
                  {ot(group.labelKey)}
                </span>
                {group.tabs.map((tab) => {
                  const Icon = tab.icon;
                  const isActive = activeTab === tab.id;
                  const isTabDirty = tabIsDirty(tab.id);
                  return (
                    <button
                      key={tab.id}
                      id={`settings-tab-${tab.id}`}
                      role="tab"
                      type="button"
                      aria-selected={isActive}
                      aria-controls={
                        isActive ? `settings-panel-${tab.id}` : undefined
                      }
                      tabIndex={isActive ? 0 : -1}
                      onKeyDown={handleTabKeyDown}
                      onClick={() => requestTab(tab.id)}
                      className={cn(
                        "relative flex items-center justify-between min-w-[205px] lg:min-w-full px-4 py-3 rounded-xl transition-colors duration-base group snap-start border",
                        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                        isActive
                          ? "bg-accent/10 text-accent border-accent/25 z-10"
                          : "bg-transparent text-content-secondary hover:bg-sunken hover:text-accent border-transparent",
                      )}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <div
                          className={cn(
                            "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-colors",
                            isActive
                              ? "bg-accent/15 text-accent"
                              : "bg-sunken text-content-secondary group-hover:bg-accent/10 group-hover:text-accent",
                          )}
                        >
                          <Icon size={18} strokeWidth={isActive ? 2.5 : 2} />
                        </div>
                        <span className="whitespace-nowrap text-label-sm font-semibold">
                          {ot(tab.key)}
                        </span>
                        {isTabDirty && (
                          <>
                            <span
                              className="h-2.5 w-2.5 shrink-0 rounded-full bg-warning"
                              aria-hidden="true"
                            />
                            <span className="sr-only">
                              {ot("settings.unsavedBadge")}
                            </span>
                          </>
                        )}
                      </div>

                      <div
                        className={cn(
                          "h-6 w-6 shrink-0 rounded-lg flex items-center justify-center transition-colors",
                          isActive
                            ? cn(
                                "bg-accent/15 text-accent",
                                isRtl && "rotate-180",
                              )
                            : "opacity-0",
                        )}
                      >
                        <ChevronRight size={14} strokeWidth={3} />
                      </div>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </aside>

        {/* Dynamic Content Workspace */}
        <main
          role="tabpanel"
          id={`settings-panel-${activeTab}`}
          aria-labelledby={`settings-tab-${activeTab}`}
          tabIndex={-1}
          className="flex-1 min-w-0 focus-visible:outline-none"
        >
          <AnimatePresence>
            <motion.div
              key={activeTab}
              initial={reducedMotion ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -8 }}
              transition={{
                duration: reducedMotion ? 0.01 : 0.2,
                ease: "easeOut",
              }}
            >
              {activeTab === "shop" && (
                <ShopTab {...shopForm.tabProps} requestTab={requestTab} />
              )}
              {activeTab !== "shop" &&
                activeTab !== "profile" &&
                activeTab !== "preferences" && (
                  <Suspense
                    fallback={
                      <div
                        className="space-y-4"
                        role="status"
                        aria-busy="true"
                        aria-label={ot("settings.loadingSubtitle")}
                      >
                        <SkeletonCard variant="stats" />
                        <SkeletonCard variant="content" />
                      </div>
                    }
                  >
                    {activeTab === "hours" && (
                      <WorkingHoursPanel
                        onDirtyChange={setHoursDirty}
                        onVersionChange={setSettingsVersion}
                      />
                    )}
                    {activeTab === "services" && (
                      <ServicesManagement
                        hideHeader
                        onDirtyChange={(dirty) =>
                          setTabDirty("services", dirty)
                        }
                      />
                    )}
                    {activeTab === "website" && (
                      <BusinessSettingsPage
                        hideHeader
                        businessSettings={sharedSettings}
                        onDirtyChange={(dirty) => setTabDirty("website", dirty)}
                      />
                    )}
                    {activeTab === "loyalty" && (
                      <LoyaltySettingsPanel
                        embedded
                        onDirtyChange={(dirty) => setTabDirty("loyalty", dirty)}
                      />
                    )}
                    {activeTab === "users" && (
                      <UsersPanel
                        embedded
                        onDirtyChange={(dirty) => setTabDirty("users", dirty)}
                      />
                    )}
                    {activeTab === "security" && (
                      <SecurityAccess
                        embedded
                        onDirtyChange={(dirty) =>
                          setTabDirty("security", dirty)
                        }
                      />
                    )}
                  </Suspense>
                )}

              {(activeTab === "profile" || activeTab === "preferences") && (
                <ContentPanel
                  title={ot("settings.movedTitle")}
                  subtitle={ot("settings.movedSubtitle")}
                >
                  <div className="flex flex-col sm:flex-row items-center gap-4 p-2">
                    <p className="text-sm font-bold text-content-secondary flex-1">
                      {ot("settings.movedText")}{" "}
                      <span
                        dir="ltr"
                        className="font-mono text-xs bg-sunken border rounded px-2 py-1"
                      >
                        /settings
                      </span>{" "}
                    </p>
                    <Button
                      onClick={() =>
                        (window.location.href =
                          activeTab === "profile"
                            ? "/settings?tab=profile"
                            : "/settings?tab=preferences")
                      }
                      className="h-11 rounded-xl px-6 text-xs font-semibold shrink-0"
                    >
                      {ot("settings.openMyAccount")}
                    </Button>
                  </div>
                </ContentPanel>
              )}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      <ConfirmDialog
        open={logoRemoveOpen}
        onOpenChange={(open) => setLogoRemoveOpen(open)}
        title={ot("settings.logoRemoveTitle")}
        description={ot("settings.logoRemoveDesc")}
        confirmText={ot("settings.remove")}
        cancelText={ot("settings.goBack")}
        variant="danger"
        onConfirm={handleLogoRemove}
      />

      <ConfirmDialog
        open={mergeOpen}
        onOpenChange={(open) => setMergeOpen(open)}
        title={ot("settings.conflictMergeTitle")}
        description={ot("settings.conflictMergeDesc")}
        confirmText={ot("settings.conflictMergeMine")}
        cancelText={ot("settings.goBack")}
        onConfirm={() => {
          setMergeOpen(false);
          void handleShopSubmit(undefined, { merge: true });
        }}
      />

      <ConfirmDialog
        open={useServerOpen}
        onOpenChange={(open) => setUseServerOpen(open)}
        title={ot("settings.conflictUseServerTitle")}
        description={ot("settings.conflictUseServerDesc")}
        confirmText={ot("settings.conflictUseServer")}
        cancelText={ot("settings.goBack")}
        variant="danger"
        onConfirm={useConflictServerVersion}
      />

      <ConfirmDialog
        open={Boolean(pendingTab)}
        onOpenChange={(open) => !open && setPendingTab(null)}
        title={ot("settings.unsavedTitle")}
        description={ot("settings.unsavedDesc", {
          label: dirtyLabel ?? ot("settings.thisSection"),
        })}
        confirmText={ot("settings.continueWithoutSaving")}
        cancelText={ot("settings.goBack")}
        variant="danger"
        onConfirm={() => pendingTab && commitTab(pendingTab, pendingSection)}
      />

      <ConfirmDialog
        open={navigationBlocker.state === "blocked"}
        onOpenChange={(open) => {
          if (!open && navigationBlocker.state === "blocked")
            navigationBlocker.reset();
        }}
        title={ot("settings.unsavedTitle")}
        description={ot("settings.unsavedDesc", {
          label: dirtyLabel ?? ot("settings.thisSection"),
        })}
        confirmText={ot("settings.continueWithoutSaving")}
        cancelText={ot("settings.goBack")}
        variant="danger"
        onConfirm={() => {
          if (navigationBlocker.state === "blocked")
            navigationBlocker.proceed();
        }}
      />

      <ConfirmDialog
        open={Boolean(restoreTarget)}
        onOpenChange={(open) => !open && !restoring && setRestoreTarget(null)}
        title={ot("settings.revisionRestoreTitle")}
        description={ot("settings.revisionRestoreDesc", {
          version: restoreTarget?.version ?? "—",
        })}
        confirmText={ot("settings.revisionRestore")}
        cancelText={ot("settings.goBack")}
        loading={restoring}
        onConfirm={() => void handleRestoreRevision()}
      />
    </div>
  );
};

export default Settings;
