import { Activity, CheckCircle2, Clock, Download, KeyRound, Lock, ShieldAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { riskKeywords, formatDate } from "@/features/security/utils";
import StatusRow from "./StatusRow";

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

type SecurityLog = {
  id?: string | number;
  action?: string;
  description?: string;
  entity_type?: string;
  created_at?: string;
  createdAt?: string;
  [key: string]: unknown;
};

type SecuritySession = Record<string, unknown>;

export interface OverviewPanelProps {
  settings: SecuritySettings;
  logs: SecurityLog[];
  sessions: SecuritySession[];
  onRevokeSession?: (sid: string) => void | Promise<unknown>;
}

export default function OverviewPanel({ settings, logs, sessions, onRevokeSession }: OverviewPanelProps) {
  const { t } = useTranslation("owner");
  const lastSensitive = logs.find((log) =>
    riskKeywords.test(`${String(log?.action ?? "")} ${String(log?.description ?? "")}`),
  );

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
      <Card className="rounded-3xl border border-line bg-raised p-6 shadow-sm xl:col-span-2">
        <div className="mb-6 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-black text-content">
              {t("securityHub.overview.title")}
            </h2>
            <p className="mt-1 text-xs font-bold text-content-secondary">
              {t("securityHub.overview.desc")}
            </p>
          </div>
          <Badge variant="success" className="rounded-2xl px-4 py-2">
            {t("securityHub.overview.enabled")}
          </Badge>
        </div>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <StatusRow icon={KeyRound} title={t("securityHub.overview.strongPw")} enabled={settings.enforceStrongPasswords} />
          <StatusRow
            icon={Clock}
            title={t("securityHub.overview.autoSession")}
            enabled={Number(settings.sessionTimeoutMinutes) > 0}
            note={t("securityHub.overview.minutes", { count: settings.sessionTimeoutMinutes })}
          />
          <StatusRow icon={Lock} title={t("securityHub.overview.requireShift")} enabled={settings.requireShiftForSales} />
          {/* Audit logging is always on server-side (not a toggle); the row
              reflects that guarantee rather than a stored preference. */}
          <StatusRow icon={Activity} title={t("securityHub.overview.activityLogs")} enabled={true} />
          <StatusRow icon={Download} title={t("securityHub.overview.restrictExports")} enabled={settings.restrictExportsToManagers} />
        </div>
      </Card>

      <Card className="rounded-3xl border border-line bg-raised p-6 shadow-sm">
        <div className="mb-5 flex items-center gap-3">
          <ShieldAlert className="text-warning" />
          <h2 className="text-lg font-black text-content">
            {t("securityHub.overview.lastAlert")}
          </h2>
        </div>
        {lastSensitive ? (
          <div className="space-y-3">
            <Badge variant="warning" className="rounded-xl px-3 py-1">
              {lastSensitive.action || t("securityHub.activity.fallbackAction")}
            </Badge>
            <p className="text-sm font-bold text-content">
              {lastSensitive.description || t("securityHub.activity.fallbackDesc")}
            </p>
            <p className="text-xs font-bold text-content-secondary">
              {formatDate((lastSensitive.created_at || lastSensitive.createdAt) as string | null | undefined)}
            </p>
          </div>
        ) : (
          <div className="rounded-2xl bg-success-soft p-5 text-center border border-success/20">
            <CheckCircle2 className="mx-auto mb-3 text-success" />
            <p className="text-sm font-black text-success">
              {t("securityHub.overview.noAlerts")}
            </p>
          </div>
        )}
        <div className="mt-6 rounded-2xl border border-line bg-sunken p-4">
          <p className="mb-2 text-xs font-black text-content-secondary">
            {t("securityHub.overview.currentSessions")}
          </p>
          <p className="text-2xl font-black text-content">
            {sessions.length || "---"}
          </p>
          {sessions.length > 0 && (
            <ul className="mt-3 space-y-2">
              {sessions.map((session) => {
                const sid = String(session.id ?? "");
                const isCurrent = session.is_current === true;
                return (
                  <li
                    key={sid}
                    className="flex items-center justify-between gap-3 rounded-xl bg-raised border border-line px-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-black text-content" title={String(session.device_label ?? "")}>
                        {String(session.device_label ?? sid)}
                        {isCurrent && (
                          <Badge variant="primary" className="ms-2 rounded-full px-2 py-0 text-[9px]">
                            {t("securityHub.sessions.current")}
                          </Badge>
                        )}
                      </p>
                      <p className="truncate text-[10px] font-bold text-content-secondary" dir="ltr">
                        {String(session.ip_address ?? "")} • {formatDate((session.created_at as string | null | undefined) ?? null)}
                      </p>
                    </div>
                    {!isCurrent && onRevokeSession && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => void onRevokeSession(sid)}
                        className="shrink-0 text-danger hover:text-danger"
                        aria-label={`${t("securityHub.sessions.revoke")} ${sid}`}
                      >
                        {t("securityHub.sessions.revoke")}
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </Card>
    </div>
  );
}