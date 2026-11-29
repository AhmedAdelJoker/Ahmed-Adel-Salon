import React from "react";
import { Activity, AlertTriangle, Download, FileLock2, KeyRound, Lock, ShieldAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";

type SecuritySettings = {
  enforceStrongPasswords: boolean;
  requireShiftForSales: boolean;
  lockClosedShiftEdits: boolean;
  enableActivityLogs: boolean;
  restrictExportsToManagers: boolean;
  requireDiscountApproval: boolean;
  sessionTimeoutMinutes: number;
  maxFailedLoginAttempts: number;
  [key: string]: boolean | number;
};

export interface PoliciesPanelProps {
  settings: SecuritySettings;
  updateSetting: (key: string, value: unknown) => void;
}

type BooleanPolicy = {
  key: string;
  title: string;
  description: string;
  icon: React.ComponentType<{ size?: number | string; className?: string }>;
};

export default function PoliciesPanel({ settings, updateSetting }: PoliciesPanelProps) {
  const { t } = useTranslation("owner");
  const booleanPolicies: BooleanPolicy[] = [
    { key: "enforceStrongPasswords", title: t("securityHub.policies.p1t"), description: t("securityHub.policies.p1d"), icon: KeyRound },
    { key: "requireShiftForSales", title: t("securityHub.policies.p2t"), description: t("securityHub.policies.p2d"), icon: Lock },
    { key: "lockClosedShiftEdits", title: t("securityHub.policies.p3t"), description: t("securityHub.policies.p3d"), icon: FileLock2 },
    { key: "enableActivityLogs", title: t("securityHub.policies.p4t"), description: t("securityHub.policies.p4d"), icon: Activity },
    { key: "restrictExportsToManagers", title: t("securityHub.policies.p5t"), description: t("securityHub.policies.p5d"), icon: Download },
    { key: "requireDiscountApproval", title: t("securityHub.policies.p6t"), description: t("securityHub.policies.p6d"), icon: ShieldAlert },
  ];

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
      <Card className="rounded-3xl border border-line bg-raised p-6 shadow-sm xl:col-span-2">
        <h2 className="mb-5 text-xl font-black text-content">
          {t("securityHub.policies.title")}
        </h2>
        <div className="space-y-4">
          {booleanPolicies.map((policy) => {
            const Icon = policy.icon;
            return (
              <div
                key={policy.key}
                className="flex items-center justify-between gap-4 rounded-2xl border border-line bg-sunken p-4"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-accent-soft text-accent shadow-sm border border-accent/10">
                    <Icon size={20} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-black text-content">
                      {policy.title}
                    </p>
                    <p className="mt-1 text-xs font-bold text-content-secondary">
                      {policy.description}
                    </p>
                  </div>
                </div>
                <Switch
                  checked={Boolean(settings[policy.key])}
                  onCheckedChange={(checked) =>
                    updateSetting(policy.key, checked)
                  }
                />
              </div>
            );
          })}
        </div>
      </Card>

      <Card className="rounded-3xl border border-line bg-raised p-6 shadow-sm">
        <h2 className="mb-5 text-xl font-black text-content">
          {t("securityHub.policies.sessionsTitle")}
        </h2>
        <div className="space-y-5">
          <label className="block space-y-2">
            <span className="text-xs font-black text-content-secondary">
              {t("securityHub.policies.sessionTimeout")}
            </span>
            <Input
              type="number"
              min="5"
              value={settings.sessionTimeoutMinutes || ""}
              onChange={(event) =>
                updateSetting("sessionTimeoutMinutes", Number(event.target.value || 0))
              }
              className="h-11 bg-sunken border-line focus:bg-raised"
            />
          </label>
          <label className="block space-y-2">
            <span className="text-xs font-black text-content-secondary">
              {t("securityHub.policies.maxFailed")}
            </span>
            <Input
              type="number"
              min="1"
              value={settings.maxFailedLoginAttempts || ""}
              onChange={(event) =>
                updateSetting("maxFailedLoginAttempts", Number(event.target.value || 0))
              }
              className="h-11 bg-sunken border-line focus:bg-raised"
            />
          </label>
          <div className="rounded-2xl bg-warning-soft p-4 text-warning border border-warning/20">
            <div className="mb-2 flex items-center gap-2">
              <AlertTriangle size={18} />
              <p className="text-sm font-black">{t("securityHub.policies.warningTitle")}</p>
            </div>
            <p className="text-xs font-bold leading-6">
              {t("securityHub.policies.warningDesc")}
            </p>
          </div>
        </div>
      </Card>
    </div>
  );
}