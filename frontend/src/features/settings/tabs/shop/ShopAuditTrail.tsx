import { useTranslation } from "react-i18next";
import { Activity, ExternalLink } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ContentPanel } from "@/components/shared/PremiumUI";
import { formatDateTime } from "@/lib/core/utils";
import type { SettingsAuditEntry, SettingsRevisionEntry } from "@/features/settings/types";

type ShopAuditTrailProps = {
  entries: SettingsAuditEntry[];
  revisionsByVersion: Map<number, SettingsRevisionEntry>;
  currentVersion?: number;
  loading: boolean;
  error: string | null;
  onViewAll: () => void;
  onRestore: (revision: SettingsRevisionEntry) => void;
};

const auditActionLabel = (action: string, t: (key: string) => string): string => {
  if (action === "PUBLISH_PUBLIC_SITE") return t("settings.auditActionPublish");
  if (action === "UPDATE_WORKING_HOURS") return t("settings.auditActionHours");
  if (action === "UPDATE_BUSINESS_SETTINGS") return t("settings.auditActionUpdate");
  return String(action).replace(/_/g, " ").toLowerCase();
};

/** Recent settings changes with inline restore for versions we kept. */
export function ShopAuditTrail({
  entries,
  revisionsByVersion,
  currentVersion,
  loading,
  error,
  onViewAll,
  onRestore,
}: ShopAuditTrailProps) {
  const { t: ot } = useTranslation("owner");

  return (
    <ContentPanel
      title={ot("settings.auditTitle")}
      subtitle={ot("settings.auditSubtitle")}
      actions={
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onViewAll}
          className="h-9 rounded-xl px-3 text-label-sm font-semibold print:hidden"
        >
          <ExternalLink size={13} className="ms-1" /> {ot("settings.auditViewAll")}
        </Button>
      }
    >
      {error ? (
        <p role="alert" className="rounded-xl border border-danger-line bg-danger-bg px-4 py-3 text-label-sm font-semibold text-danger-content">
          {error}
        </p>
      ) : loading && entries.length === 0 ? (
        <div className="space-y-2" aria-busy="true">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-14 animate-pulse rounded-xl bg-sunken/70" />
          ))}
        </div>
      ) : entries.length === 0 ? (
        <p className="rounded-xl border border-line bg-sunken/40 px-4 py-3 text-label-sm font-semibold text-content-secondary">
          {ot("settings.auditEmpty")}
        </p>
      ) : (
        <ol className="space-y-2" aria-label={ot("settings.auditTitle")}>
          {entries.map((entry) => (
            <li
              key={entry.id}
              className="flex flex-col gap-2 rounded-xl border border-line bg-sunken/40 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent/10 text-accent">
                  <Activity size={14} />
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-label-sm font-semibold text-content">{auditActionLabel(entry.action, ot)}</span>
                    {entry.version != null && (
                      <Badge variant="secondary" className="rounded-full px-2 py-0.5 text-label-sm tabular-nums">
                        {ot("settings.auditVersion", { version: entry.version })}
                      </Badge>
                    )}
                  </div>
                  <span className="block truncate text-label-sm text-content-secondary">
                    {entry.userName || ot("settings.auditActorFallback")}
                    {entry.created_at ? ` • ${formatDateTime(entry.created_at)}` : ""}
                  </span>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 sm:justify-end">
                {entry.fields.length > 0 && entry.fields.map((field, index) => (
                  <span key={`${entry.id}-${index}`} className="rounded-full border border-line bg-raised px-2.5 py-1 text-label-sm font-medium text-content-secondary">
                    {field}
                  </span>
                ))}
                {entry.version != null &&
                  entry.version !== currentVersion &&
                  revisionsByVersion.has(entry.version) && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        const rev = revisionsByVersion.get(entry.version as number);
                        if (rev) onRestore(rev);
                      }}
                      className="h-8 rounded-lg px-3 text-label-sm font-semibold"
                    >
                      {ot("settings.revisionRestore")}
                    </Button>
                  )}
              </div>
            </li>
          ))}
        </ol>
      )}
    </ContentPanel>
  );
}
