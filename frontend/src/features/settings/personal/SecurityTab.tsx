import { useState, type Dispatch, type SetStateAction } from "react";
import { useTranslation } from "react-i18next";
import { Eye, EyeOff } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ContentPanel } from "@/components/shared/PremiumUI";
import { TwoFactorPanel } from "@/features/security";
import { SettingsField } from "@/features/settings";
import type {
  PasswordFieldErrors,
  PasswordFormState,
} from "@/features/settings/personal/constants";
import { cn } from "@/lib/core/utils";

type SecurityTabProps = {
  passwordData: PasswordFormState;
  setPasswordData: Dispatch<SetStateAction<PasswordFormState>>;
  loading: boolean;
  errors: PasswordFieldErrors;
  onClearError: (field: keyof PasswordFormState) => void;
  onSubmit: (e: React.FormEvent) => Promise<void>;
};

/** 0–4 heuristic score; the server's policy remains the source of truth. */
function strengthScore(password: string): number {
  let score = 0;
  if (password.length >= 6) score += 1;
  if (password.length >= 10) score += 1;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score += 1;
  if (/\d/.test(password)) score += 1;
  if (/[^A-Za-z0-9]/.test(password)) score += 1;
  return Math.min(score, 4);
}

const STRENGTH_LABEL = [
  "personalSettings.strengthWeak",
  "personalSettings.strengthWeak",
  "personalSettings.strengthFair",
  "personalSettings.strengthGood",
  "personalSettings.strengthStrong",
] as const;

function PasswordField({
  id,
  label,
  value,
  onChange,
  autoComplete,
  placeholder,
  error,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: string;
  placeholder: string;
  error?: string;
}) {
  const { t } = useTranslation("common");
  const [visible, setVisible] = useState(false);

  return (
    <SettingsField id={id} label={label} error={error}>
      {({ invalid, describedBy }) => (
        <div className="relative">
          <Input
            id={id}
            type={visible ? "text" : "password"}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            autoComplete={autoComplete}
            placeholder={placeholder}
            aria-invalid={invalid}
            aria-describedby={describedBy}
            className="h-11 rounded-xl border-line/60 bg-sunken px-4 pe-11 font-medium focus:bg-raised"
          />
          <button
            type="button"
            onClick={() => setVisible((current) => !current)}
            aria-label={t(
              visible
                ? "personalSettings.hidePassword"
                : "personalSettings.showPassword",
            )}
            aria-pressed={visible}
            className="absolute inset-y-0 end-1 my-auto flex size-8 items-center justify-center rounded-lg text-content-tertiary transition-colors hover:bg-sunken hover:text-content focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
          >
            {visible ? (
              <EyeOff size={16} aria-hidden="true" />
            ) : (
              <Eye size={16} aria-hidden="true" />
            )}
          </button>
        </div>
      )}
    </SettingsField>
  );
}

/**
 * Password change plus the two-factor enrollment/management panel.
 *
 * Client-side mistakes (missing current password, short new password,
 * mismatch) render on their field instead of as a toast that disappears; only
 * the server's answer stays a toast because it has no field to attach to.
 */
export function SecurityTab({
  passwordData,
  setPasswordData,
  loading,
  errors,
  onClearError,
  onSubmit,
}: SecurityTabProps) {
  const { t } = useTranslation("common");

  const score = strengthScore(passwordData.newPassword);
  const strengthTone =
    score <= 1
      ? "bg-danger"
      : score === 2
        ? "bg-warning"
        : score === 3
          ? "bg-accent"
          : "bg-success";
  const strengthText =
    score <= 1
      ? "text-danger-content"
      : score === 2
        ? "text-warning-content"
        : score === 3
          ? "text-accent"
          : "text-success-content";

  const mismatch =
    passwordData.confirmPassword.length > 0 &&
    passwordData.newPassword !== passwordData.confirmPassword;

  const update = (field: keyof PasswordFormState, value: string) => {
    setPasswordData((prev) => ({ ...prev, [field]: value }));
    onClearError(field);
  };

  return (
    <>
      <ContentPanel
        title={t("personalSettings.securityTitle")}
        subtitle={t("personalSettings.securitySubtitle")}
      >
        <form onSubmit={onSubmit} className="max-w-xl space-y-5">
          <PasswordField
            id="account-old-password"
            label={t("personalSettings.currentPassword")}
            value={passwordData.oldPassword}
            onChange={(value) => update("oldPassword", value)}
            autoComplete="current-password"
            placeholder="••••••••"
            error={errors.oldPassword}
          />

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <PasswordField
                id="account-new-password"
                label={t("personalSettings.newPassword")}
                value={passwordData.newPassword}
                onChange={(value) => update("newPassword", value)}
                autoComplete="new-password"
                placeholder={t("personalSettings.newPasswordPlaceholder")}
                error={errors.newPassword}
              />
              {passwordData.newPassword ? (
                <div className="space-y-1">
                  <div className="flex gap-1" aria-hidden="true">
                    {[0, 1, 2, 3].map((index) => (
                      <span
                        key={index}
                        className={cn(
                          "h-1.5 flex-1 rounded-full transition-colors",
                          index < Math.max(1, score) ? strengthTone : "bg-sunken",
                        )}
                      />
                    ))}
                  </div>
                  <p className="text-body-xs text-content-tertiary" role="status">
                    {t("personalSettings.passwordStrength")}:{" "}
                    <span className={cn("font-semibold", strengthText)}>
                      {t(STRENGTH_LABEL[score])}
                    </span>
                  </p>
                </div>
              ) : null}
            </div>

            <PasswordField
              id="account-confirm-password"
              label={t("personalSettings.confirmPassword")}
              value={passwordData.confirmPassword}
              onChange={(value) => update("confirmPassword", value)}
              autoComplete="new-password"
              placeholder={t("personalSettings.confirmPasswordPlaceholder")}
              error={
                errors.confirmPassword ??
                (mismatch ? t("personalSettings.passwordMismatch") : undefined)
              }
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line/40 pt-4">
            <p className="text-body-xs text-content-tertiary">
              {t("personalSettings.passwordMinHint")}
            </p>
            <Button
              type="submit"
              loading={loading}
              className="h-11 rounded-xl px-8 text-xs font-semibold"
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
