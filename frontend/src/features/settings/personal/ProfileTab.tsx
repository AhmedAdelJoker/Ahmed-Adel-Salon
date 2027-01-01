import type { Dispatch, SetStateAction } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ContentPanel } from "@/components/shared/PremiumUI";
import { SettingsField } from "@/features/settings";
import type { ProfileFormState } from "@/features/settings/personal/constants";

type ProfileTabProps = {
  profileData: ProfileFormState;
  setProfileData: Dispatch<SetStateAction<ProfileFormState>>;
  isBarber: boolean;
  loading: boolean;
  /** Live email-format error, or null while empty/valid. */
  emailError: string | null;
  /** False when the form matches its loaded baseline. */
  dirty: boolean;
  onSubmit: (e: React.FormEvent) => Promise<void>;
};

/**
 * Personal profile form (name, email, and the barber-only public display
 * name/bio). Uses the shared `SettingsField` primitive so labels, hints and
 * errors look and behave exactly like the business settings fields.
 */
export function ProfileTab({
  profileData,
  setProfileData,
  isBarber,
  loading,
  emailError,
  dirty,
  onSubmit,
}: ProfileTabProps) {
  const { t } = useTranslation("common");
  const fieldClassName = "h-11 rounded-xl bg-sunken border-line/60 font-medium px-4 focus:bg-raised";

  return (
    <ContentPanel
      title={t("personalSettings.tabProfile")}
      subtitle={t("personalSettings.profileSubtitle")}
    >
      <form onSubmit={onSubmit} className="space-y-5">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <SettingsField
            id="account-fullname"
            label={t("personalSettings.fullName")}
            required
          >
            {({ describedBy }) => (
              <Input
                id="account-fullname"
                value={profileData.fullName}
                onChange={(e) =>
                  setProfileData({ ...profileData, fullName: e.target.value })
                }
                maxLength={255}
                autoComplete="name"
                placeholder={t("personalSettings.fullNamePlaceholder")}
                aria-describedby={describedBy}
                className={fieldClassName}
              />
            )}
          </SettingsField>
          <SettingsField
            id="account-username"
            label={t("personalSettings.username")}
            hint={t("personalSettings.usernameManagedBy")}
          >
            {({ describedBy }) => (
              <Input
                id="account-username"
                value={profileData.username}
                disabled
                dir="ltr"
                aria-describedby={describedBy}
                className="h-11 rounded-xl bg-sunken px-4 font-medium opacity-60"
              />
            )}
          </SettingsField>
          <SettingsField
            id="account-email"
            label={t("personalSettings.email")}
            error={emailError}
            className="md:col-span-2"
          >
            {({ invalid, describedBy }) => (
              <Input
                id="account-email"
                type="email"
                value={profileData.email}
                onChange={(e) =>
                  setProfileData({ ...profileData, email: e.target.value })
                }
                maxLength={255}
                autoComplete="email"
                placeholder="name@example.com"
                dir="ltr"
                aria-invalid={invalid}
                aria-describedby={describedBy}
                className={fieldClassName}
              />
            )}
          </SettingsField>
          {isBarber && (
            <>
              <SettingsField
                id="account-displayname"
                label={t("personalSettings.displayName")}
                className="md:col-span-2"
              >
                {({ describedBy }) => (
                  <Input
                    id="account-displayname"
                    value={profileData.displayName}
                    onChange={(e) =>
                      setProfileData({
                        ...profileData,
                        displayName: e.target.value,
                      })
                    }
                    maxLength={255}
                    placeholder={t("personalSettings.displayNamePlaceholder")}
                    aria-describedby={describedBy}
                    className={fieldClassName}
                  />
                )}
              </SettingsField>
              <SettingsField
                id="account-address"
                label={t("personalSettings.address")}
                className="md:col-span-2"
                hint={t("personalSettings.addressHint")}
              >
                {({ describedBy }) => (
                  <Input
                    id="account-address"
                    value={profileData.address}
                    onChange={(e) =>
                      setProfileData({
                        ...profileData,
                        address: e.target.value,
                      })
                    }
                    maxLength={500}
                    placeholder={t("personalSettings.addressPlaceholder")}
                    aria-describedby={describedBy}
                    className={fieldClassName}
                  />
                )}
              </SettingsField>
              <SettingsField
                id="account-bio"
                label={t("personalSettings.bio")}
                className="md:col-span-2"
                hint={`${profileData.bioAr.length}/1000`}
                hintClassName="tabular-nums"
              >
                {({ describedBy }) => (
                  <Textarea
                    id="account-bio"
                    value={profileData.bioAr}
                    onChange={(e) =>
                      setProfileData({ ...profileData, bioAr: e.target.value })
                    }
                    maxLength={1000}
                    rows={4}
                    placeholder={t("personalSettings.bioPlaceholder")}
                    aria-describedby={describedBy}
                    className="rounded-xl border-line/60 bg-sunken font-medium"
                  />
                )}
              </SettingsField>
              {/* Commission rate: HR-owned payroll input, shown read-only.
                  This is where the editable field used to live on the retired
                  /barber/profile page. */}
              <SettingsField
                id="account-commission"
                label={t("personalSettings.commissionRate")}
                className="md:col-span-2"
                hint={t("personalSettings.commissionRateHint")}
              >
                {({ describedBy }) => (
                  <Input
                    id="account-commission"
                    value={
                      profileData.commissionRate == null
                        ? "—"
                        : `${profileData.commissionRate}%`
                    }
                    readOnly
                    disabled
                    dir="ltr"
                    aria-describedby={describedBy}
                    className="h-11 rounded-xl bg-sunken px-4 font-medium opacity-70 tabular-nums"
                  />
                )}
              </SettingsField>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line/40 pt-4">
          <p className="text-body-xs text-content-tertiary" role="status">
            {dirty
              ? t("personalSettings.unsavedHint")
              : t("personalSettings.savedHint")}
          </p>
          <Button
            type="submit"
            loading={loading}
            disabled={!dirty || Boolean(emailError)}
            className="h-11 rounded-xl px-8 text-xs font-semibold"
          >
            {t("personalSettings.saveProfile")}
          </Button>
        </div>
      </form>
    </ContentPanel>
  );
}
