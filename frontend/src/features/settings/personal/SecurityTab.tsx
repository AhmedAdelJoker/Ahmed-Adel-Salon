import type { Dispatch, SetStateAction } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ContentPanel } from "@/components/shared/PremiumUI";
import { TwoFactorPanel } from "@/features/security";
import { SettingsField } from "@/features/settings";
import type { PasswordFormState } from "@/features/settings/personal/constants";

type SecurityTabProps = {
  passwordData: PasswordFormState;
  setPasswordData: Dispatch<SetStateAction<PasswordFormState>>;
  loading: boolean;
  onSubmit: (e: React.FormEvent) => Promise<void>;
};

/**
 * Password change plus the two-factor enrollment/management panel. Validation
 * feedback stays toast-based here, matching the existing account flows.
 */
export function SecurityTab({
  passwordData,
  setPasswordData,
  loading,
  onSubmit,
}: SecurityTabProps) {
  const { t } = useTranslation("common");
  const fieldClassName =
    "h-11 rounded-xl bg-sunken border-line/60 font-medium px-4 focus:bg-raised";

  return (
    <>
      <ContentPanel
        title={t("personalSettings.securityTitle")}
        subtitle={t("personalSettings.securitySubtitle")}
      >
        <form onSubmit={onSubmit} className="space-y-5 max-w-xl">
          <SettingsField
            id="account-old-password"
            label={t("personalSettings.currentPassword")}
          >
            {() => (
              <Input
                id="account-old-password"
                type="password"
                value={passwordData.oldPassword}
                onChange={(e) =>
                  setPasswordData({ ...passwordData, oldPassword: e.target.value })
                }
                autoComplete="current-password"
                placeholder="••••••••"
                className={fieldClassName}
              />
            )}
          </SettingsField>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <SettingsField
              id="account-new-password"
              label={t("personalSettings.newPassword")}
            >
              {() => (
                <Input
                  id="account-new-password"
                  type="password"
                  value={passwordData.newPassword}
                  onChange={(e) =>
                    setPasswordData({ ...passwordData, newPassword: e.target.value })
                  }
                  autoComplete="new-password"
                  placeholder={t("personalSettings.newPasswordPlaceholder")}
                  className={fieldClassName}
                />
              )}
            </SettingsField>
            <SettingsField
              id="account-confirm-password"
              label={t("personalSettings.confirmPassword")}
            >
              {() => (
                <Input
                  id="account-confirm-password"
                  type="password"
                  value={passwordData.confirmPassword}
                  onChange={(e) =>
                    setPasswordData({
                      ...passwordData,
                      confirmPassword: e.target.value,
                    })
                  }
                  autoComplete="new-password"
                  placeholder={t("personalSettings.confirmPasswordPlaceholder")}
                  className={fieldClassName}
                />
              )}
            </SettingsField>
          </div>
          <div className="flex justify-end pt-4 border-t border-line/40">
            <Button
              type="submit"
              variant="danger"
              loading={loading}
              className="h-11 rounded-xl px-8 text-xs font-black"
            >
              {t("personalSettings.updatePassword")}
            </Button>
          </div>
        </form>
      </ContentPanel>
      <div className="mt-6">
        <TwoFactorPanel />
      </div>
    </>
  );
}
