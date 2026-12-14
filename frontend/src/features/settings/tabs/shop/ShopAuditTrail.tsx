import { useTranslation } from "react-i18next";
import { Clock, ExternalLink, Globe, History, Store, type LucideIcon } from "lucide-react";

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

const auditActionIcon = (action: string): LucideIcon => {
  if (action === "PUBLISH_PUBLIC_SITE") return Globe;
  if (action === "UPDATE_WORKING_HOURS") return Clock;
  return Store;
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
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-line bg-sunken/40 px-4 py-8 text-center">
          <span
            className="flex h-11 w-11 items-center justify-center rounded-2xl bg-sunken text-content-tertiary"
            aria-hidden="true"
          >
            <History size={20} />
          </span>
          <p className="max-w-sm text-label-sm font-medium leading-relaxed text-content-secondary">
            {ot("settings.auditEmpty")}
          </p>
        </div>
      ) : (
        <ol className="space-y-0" aria-label={ot("settings.auditTitle")}>
          {entries.map((entry, entryIndex) => {
            const Icon = auditActionIcon(entry.action);
            const isLast = entryIndex === entries.length - 1;
            return (
              <li key={entry.id} className="relative flex gap-3 pb-3 last:pb-0">
                {/* Timeline rail */}
                <div className="flex flex-col items-center" aria-hidden="true">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-accent/15 bg-accent/10 text-accent">
                    <Icon size={15} />
                  </span>
                  {!isLast ? <span className="mt-1 w-px flex-1 bg-line" /> : null}
                </div>
                <div className="flex min-w-0 flex-1 flex-col gap-2 rounded-xl border border-line/70 bg-sunken/40 px-4 py-3 transition-colors hover:bg-sunken/70 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="text-sm font-semibold text-content">
                        {auditActionLabel(entry.action, ot)}
                      </span>
                      {entry.version != null && (
                        <Badge variant="secondary" className="rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums">
                          {ot("settings.auditVersion", { version: entry.version })}
                        </Badge>
                      )}
                    </div>
                    <span className="mt-0.5 block truncate text-xs text-content-tertiary">
                      {entry.userName || ot("settings.auditActorFallback")}
                      {entry.created_at ? ` • ${formatDateTime(entry.created_at)}` : ""}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 sm:justify-end">
                    {entry.fields.length > 0 &&
                      entry.fields.map((field, index) => (
                        <span
                          key={`${entry.id}-${index}`}
                          className="rounded-full border border-line bg-raised px-2.5 py-1 text-[11px] font-medium text-content-secondary"
                        >
                          {field}
                        </span>
                      ))}
                    {entry.version != null &&
                      entry.version !== currentVersion &&
                      revisionsByVersion.has(entry.version) && (
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() => {
                            const rev = revisionsByVersion.get(entry.version as number);
                            if (rev) onRestore(rev);
                          }}
                          className="h-8 rounded-lg px-3 text-xs font-bold text-accent hover:bg-accent/10"
                        >
                          <History size={13} className="ms-1" aria-hidden="true" />
                          {ot("settings.revisionRestore")}
                        </Button>
                      )}
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </ContentPanel>
  );
}
