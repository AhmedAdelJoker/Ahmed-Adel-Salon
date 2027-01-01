import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Activity, Camera, Upload } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { PremiumCard } from "@/components/shared/PremiumUI";
import type { ProfileFormState } from "@/features/settings/personal/constants";

type AccountHeroProps = {
  profileData: ProfileFormState;
  avatarUrl: string | undefined;
  avatarLoading: boolean;
  roleLabel: string;
  isBarber: boolean;
  completeness: { done: number; total: number };
  onAvatarUpload?: (e: React.ChangeEvent<HTMLInputElement>) => Promise<void>;
};

/**
 * Compact identity strip at the top of personal settings: avatar, name, role
 * and completeness. The avatar upload is an explicit, always-visible control
 * rather than a hover overlay, so it works with touch and keyboard too.
 */
export function AccountHero({
  profileData,
  avatarUrl,
  avatarLoading,
  roleLabel,
  isBarber,
  completeness,
  onAvatarUpload,
}: AccountHeroProps) {
  const { t } = useTranslation("common");

  const initials = (profileData.fullName || profileData.username || "??")
    .split(" ")
    .map((part) => part[0])
    .join("")
    .toUpperCase()
    .substring(0, 2);

  // A stored avatar path can 404 (moved/cleaned uploads); degrade to the
  // initials tile instead of a permanent broken-image placeholder.
  const [avatarError, setAvatarError] = useState(false);
  useEffect(() => {
    setAvatarError(false);
  }, [avatarUrl]);

  return (
    <PremiumCard className="p-4 sm:p-5" hoverable={false}>
      <div className="flex flex-col items-center gap-4 text-center sm:flex-row sm:text-start">
        <div className="relative shrink-0">
          <div className="flex size-20 items-center justify-center overflow-hidden rounded-2xl border border-line bg-raised">
            {avatarUrl && !avatarError ? (
              <img
                src={avatarUrl}
                alt=""
                onError={() => setAvatarError(true)}
                className="h-full w-full object-cover"
              />
            ) : (
              <span className="text-xl font-bold text-accent">{initials}</span>
            )}
            {avatarLoading ? (
              <div className="absolute inset-0 flex items-center justify-center bg-raised/70">
                <Activity
                  className="animate-spin text-accent"
                  size={20}
                  aria-hidden="true"
                />
              </div>
            ) : null}
          </div>
          {onAvatarUpload ? (
            <span
              className="absolute -bottom-1 -end-1 flex size-6 items-center justify-center rounded-full border-2 border-raised bg-accent text-white"
              aria-hidden="true"
            >
              <Camera size={11} />
            </span>
          ) : null}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
            <h2 className="max-w-full truncate text-lg font-bold leading-tight text-content">
              {profileData.fullName || profileData.username || "—"}
            </h2>
            <Badge
              variant={isBarber ? "warning" : "primary"}
              className="rounded-full px-2.5 py-0.5 text-label-sm font-semibold"
            >
              {roleLabel}
            </Badge>
            <Badge
              variant={
                completeness.done === completeness.total
                  ? "success"
                  : "secondary"
              }
              className="rounded-full px-2.5 py-0.5 text-label-sm font-semibold tabular-nums"
            >
              {t("personalSettings.complete", {
                done: completeness.done,
                total: completeness.total,
              })}
            </Badge>
          </div>
          <p
            className="mt-1 truncate text-body-sm text-content-secondary"
            dir="ltr"
          >
            {profileData.username ? `@${profileData.username}` : "—"}
            {profileData.email ? ` · ${profileData.email}` : ""}
          </p>
        </div>

        {onAvatarUpload ? (
          <label className="inline-flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-line bg-raised px-4 text-xs font-semibold text-content transition-colors duration-base hover:border-accent/40 hover:text-accent focus-within:ring-2 focus-within:ring-accent/50 sm:w-auto">
            <Upload size={14} aria-hidden="true" />
            {t("personalSettings.changePhoto")}
            <input
              type="file"
              className="sr-only"
              accept="image/*"
              onChange={onAvatarUpload}
              disabled={avatarLoading}
              aria-label={t("personalSettings.changePhoto")}
            />
          </label>
        ) : null}
      </div>
    </PremiumCard>
  );
}
