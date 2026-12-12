import { useTranslation } from "react-i18next";
import { Bell, Languages, Palette, Store } from "lucide-react";

import { Switch } from "@/components/ui/switch";
import { PremiumCard } from "@/components/shared/PremiumUI";
import { AppearancePanel } from "@/components/shared/AppearancePanel";
import { cn } from "@/lib/core/utils";

type PreferencesTabProps = {
  language: string;
  notificationsEnabled: boolean;
  notificationsSaving: boolean;
  onLanguageChange: (lang: "ar" | "en") => void;
  onNotificationsChange: (enabled: boolean) => void;
  onOpenShopSettings: () => void;
};

/**
 * Device/account preferences: the shared appearance surface (also mounted by
 * /appearance), system language and notification toggle, plus the pointer to
 * the business settings owned by the back office.
 */
export function PreferencesTab({
  language,
  notificationsEnabled,
  notificationsSaving,
  onLanguageChange,
  onNotificationsChange,
  onOpenShopSettings,
}: PreferencesTabProps) {
  const { t } = useTranslation("common");

  return (
    <>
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
            <h3 className="text-sm font-black text-content">
              {t("personalSettings.appearanceLangTitle")}
            </h3>
          </div>
          <div className="space-y-2">
            <label className="text-label-sm font-semibold text-content-secondary flex items-center gap-1.5">
              <Languages size={12} /> {t("personalSettings.systemLanguage")}
            </label>
            <div className="grid grid-cols-2 gap-2">
              {(["ar", "en"] as const).map((lang) => (
                <button
                  key={lang}
                  type="button"
                  aria-pressed={language === lang}
                  onClick={() => onLanguageChange(lang)}
                  className={cn(
                    "h-11 rounded-xl text-xs font-black border transition-all",
                    language === lang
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
            <h3 className="text-sm font-black text-content">
              {t("personalSettings.notificationsTitle")}
            </h3>
          </div>
          <div className="flex items-center justify-between p-4 rounded-2xl bg-sunken border border-line">
            <span className="text-sm font-black text-content">
              {t("personalSettings.notificationsToggle")}
            </span>
            <Switch
              checked={notificationsEnabled}
              onCheckedChange={onNotificationsChange}
              disabled={notificationsSaving}
              aria-label={t("personalSettings.notificationsAria")}
            />
          </div>
          <p className="text-xs font-bold leading-relaxed text-content-secondary mt-4 p-3 rounded-xl bg-warning border border-warning-line">
            {t("personalSettings.notificationsHint")}
          </p>
        </PremiumCard>
      </div>

      <PremiumCard
        className="p-4 flex items-center gap-3 bg-sunken/30 border-dashed"
        hoverable={false}
      >
        <Store size={16} className="text-content-secondary shrink-0" />
        <p className="text-xs font-bold leading-relaxed text-content-secondary">
          {t("personalSettings.shopMovedStart")}{" "}
          <button
            type="button"
            onClick={onOpenShopSettings}
            className="text-accent underline font-black"
          >
            {t("personalSettings.adminPanel")}
          </button>{" "}
          {t("personalSettings.shopMovedEnd")}
        </p>
      </PremiumCard>
    </>
  );
}
