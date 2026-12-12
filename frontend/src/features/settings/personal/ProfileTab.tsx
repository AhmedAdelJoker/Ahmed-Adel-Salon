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
  onSubmit,
}: ProfileTabProps) {
  const { t } = useTranslation("common");
  const fieldClassName =
    "h-11 rounded-xl bg-sunken border-line/60 font-medium px-4 focus:bg-raised";

  return (
    <ContentPanel
      title={t("personalSettings.tabProfile")}
      subtitle={t("personalSettings.profileSubtitle")}
    >
      <form onSubmit={onSubmit} className="space-y-5">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <SettingsField id="account-fullname" label={t("personalSettings.fullName")}>
            {() => (
              <Input
                id="account-fullname"
                value={profileData.fullName}
                onChange={(e) =>
                  setProfileData({ ...profileData, fullName: e.target.value })
                }
                maxLength={255}
                autoComplete="name"
                placeholder={t("personalSettings.fullNamePlaceholder")}
                className={fieldClassName}
              />
            )}
          </SettingsField>
          <SettingsField
            id="account-username"
            label={t("personalSettings.username")}
            hint={t("personalSettings.usernameManagedBy")}
          >
            {() => (
              <Input
                id="account-username"
                value={profileData.username}
                disabled
                className="h-11 rounded-xl bg-sunken opacity-60 font-medium px-4"
                dir="ltr"
              />
            )}
          </SettingsField>
          <SettingsField
            id="account-email"
            label={t("personalSettings.email")}
            className="md:col-span-2"
          >
            {() => (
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
                className={fieldClassName}
                dir="ltr"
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
                {() => (
                  <Input
                    id="account-displayname"
                    value={profileData.displayName}
                    onChange={(e) =>
                      setProfileData({ ...profileData, displayName: e.target.value })
                    }
                    maxLength={255}
                    placeholder={t("personalSettings.displayNamePlaceholder")}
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
                {() => (
                  <Textarea
                    id="account-bio"
                    value={profileData.bioAr}
                    onChange={(e) =>
                      setProfileData({ ...profileData, bioAr: e.target.value })
                    }
                    maxLength={1000}
                    rows={4}
                    placeholder={t("personalSettings.bioPlaceholder")}
                    className="rounded-xl bg-sunken border-line/60 font-medium"
                  />
                )}
              </SettingsField>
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
  );
}
