import { useTranslation } from "react-i18next";
import { Activity, Camera, Sparkles, Upload } from "lucide-react";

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
  onAvatarUpload: (e: React.ChangeEvent<HTMLInputElement>) => Promise<void>;
};

/** Identity hero at the top of personal settings: avatar, name, role, completeness. */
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
    .map((n) => n[0])
    .join("")
    .toUpperCase()
    .substring(0, 2);

  return (
    <PremiumCard className="overflow-hidden p-0" hoverable={false}>
      <div className="bg-gradient-to-l from-accent/10 via-accent/5 to-transparent p-6 sm:p-8 flex flex-col sm:flex-row items-center gap-6">
        <div className="relative group shrink-0">
          <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-[28px] bg-raised border-2 border-line shadow-soft flex items-center justify-center overflow-hidden">
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt={t("personalSettings.avatarAlt")}
                className="w-full h-full object-cover"
              />
            ) : (
              <span className="text-2xl font-black text-accent">{initials}</span>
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
              <input
                type="file"
                className="sr-only"
                accept="image/*"
                onChange={onAvatarUpload}
                disabled={avatarLoading}
                aria-label={t("personalSettings.avatarAlt")}
              />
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
          <p
            className="text-xs font-bold text-content-secondary mt-1 truncate"
            dir="ltr"
          >
            {profileData.username ? `@${profileData.username}` : "—"}{" "}
            {profileData.email ? `• ${profileData.email}` : ""}
          </p>
          <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 mt-3">
            <Badge
              variant={isBarber ? "warning" : "primary"}
              className="rounded-full px-3 py-1 text-[10px] font-black"
            >
              {roleLabel}
            </Badge>
            <Badge
              variant={
                completeness.done === completeness.total ? "success" : "secondary"
              }
              className="rounded-full px-3 py-1 text-[10px] font-black tabular-nums"
            >
              {t("personalSettings.complete", {
                done: completeness.done,
                total: completeness.total,
              })}
            </Badge>
            <span className="text-[11px] font-bold text-content-secondary hidden sm:inline">
              JPG/PNG {t("personalSettings.avatarHint")}
            </span>
          </div>
        </div>
        <div className="hidden lg:flex items-center gap-2 text-[11px] font-bold text-content-secondary">
          <Sparkles size={14} className="text-accent" />{" "}
          {t("personalSettings.unified")}
        </div>
      </div>
    </PremiumCard>
  );
}
