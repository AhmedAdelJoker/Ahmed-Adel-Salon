import { useTranslation } from "react-i18next";
import { Bell, ChevronRight, Languages, Store } from "lucide-react";

import { Switch } from "@/components/ui/switch";
import { SettingsSection } from "@/features/settings/components/SettingsSection";
import { cn } from "@/lib/core/utils";

type PreferencesTabProps = {
  language: string;
  notificationsEnabled: boolean;
  saving: boolean;
  /** Last save/load error from PreferencesContext, shown instead of silence. */
  error?: string | null;
  onLanguageChange: (lang: "ar" | "en") => void;
  onNotificationsChange: (enabled: boolean) => void;
  /** Only rendered for roles that can open the back-office settings. */
  onOpenShopSettings?: () => void;
};

/**
 * Account preferences: the system language and the notification toggle.
 *
 * Appearance deliberately does not live here anymore. It used to be embedded
 * as a full panel inside this tab while also owning the standalone
 * /appearance page; one surface, one tab (`?tab=appearance`), one interaction
 * model. This tab stays about preferences that are not looks.
 */
export function PreferencesTab({
  language,
  notificationsEnabled,
  saving,
  error,
  onLanguageChange,
  onNotificationsChange,
  onOpenShopSettings,
}: PreferencesTabProps) {
  const { t } = useTranslation("common");
  const isRtl = document.documentElement.dir === "rtl";

  return (
    <div className="mx-auto w-full max-w-3xl space-y-4">
      {error ? (
        <div
          role="alert"
          className="rounded-xl border border-warning-line bg-warning-bg px-4 py-3 text-xs font-semibold text-warning-content"
        >
          {error}
        </div>
      ) : null}
      <SettingsSection
        id="preferences-language"
        icon={Languages}
        title={t("personalSettings.languageTitle")}
        subtitle={t("personalSettings.languageSubtitle")}
      >
        <div
          role="group"
          aria-label={t("personalSettings.systemLanguage")}
          className="grid max-w-sm grid-cols-2 gap-2"
        >
          {(["ar", "en"] as const).map((lang) => {
            const selected = language === lang;
            return (
              <button
                key={lang}
                type="button"
                aria-pressed={selected}
                disabled={saving}
                onClick={() => onLanguageChange(lang)}
                className={cn(
                  "h-11 rounded-xl border text-xs font-semibold transition-colors duration-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 disabled:opacity-60",
                  selected
                    ? "border-accent bg-accent text-white"
                    : "border-line bg-sunken text-content-secondary hover:border-accent/30 hover:text-content",
                )}
              >
                {lang === "ar"
                  ? t("personalSettings.languageArabic")
                  : t("personalSettings.languageEnglish")}
              </button>
            );
          })}
        </div>
      </SettingsSection>

      <SettingsSection
        id="preferences-notifications"
        icon={Bell}
        title={t("personalSettings.notificationsTitle")}
        subtitle={t("personalSettings.notificationsSubtitle")}
      >
        <div className="flex items-center justify-between gap-4 rounded-xl border border-line bg-sunken/40 p-4">
          <div className="min-w-0">
            <p className="text-title-sm text-content">
              {t("personalSettings.notificationsToggle")}
            </p>
            <p className="mt-0.5 text-body-xs text-content-tertiary">
              {t("personalSettings.notificationsHint")}
            </p>
          </div>
          <Switch
            checked={notificationsEnabled}
            onCheckedChange={onNotificationsChange}
            disabled={saving}
            aria-label={t("personalSettings.notificationsAria")}
          />
        </div>
      </SettingsSection>

      {onOpenShopSettings ? (
        <button
          type="button"
          onClick={onOpenShopSettings}
          className="flex w-full items-center gap-3 rounded-2xl border border-line bg-raised px-4 py-3.5 text-start transition-colors duration-base hover:border-accent/30 hover:bg-sunken/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
        >
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-accent">
            <Store size={16} aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-title-sm text-content">
              {t("personalSettings.shopSettings")}
            </span>
            <span className="block truncate text-body-xs text-content-tertiary">
              {t("personalSettings.shopSettingsHint")}
            </span>
          </span>
          <ChevronRight
            size={16}
            className={cn("shrink-0 text-content-tertiary", isRtl && "rotate-180")}
            aria-hidden="true"
          />
        </button>
      ) : null}
    </div>
  );
}
