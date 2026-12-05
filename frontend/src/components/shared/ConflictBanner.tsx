import type { LucideIcon } from "lucide-react";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/core/utils";

export interface ConflictBannerAction {
  id: string;
  label: string;
  icon?: LucideIcon;
  onClick: () => void;
  tone?: "primary" | "outline" | "danger";
}

export interface ConflictBannerDiffRow {
  label: string;
  mine: string;
  server: string;
  note?: string;
  rowId?: string;
}

/**
 * Shared conflict surface: one alert, one diff table, one set of outcome verbs.
 * Used by both shop identity and working hours so a conflict reads the same
 * everywhere, including the manager's only tab.
 */
export default function ConflictBanner({
  message,
  meta,
  diff = [],
  mineLabel,
  serverLabel,
  fieldLabel = "",
  caption,
  actions,
  renderRowActions,
}: {
  message: string;
  meta?: string;
  diff?: ConflictBannerDiffRow[];
  mineLabel: string;
  serverLabel: string;
  fieldLabel?: string;
  caption?: string;
  actions: ConflictBannerAction[];
  renderRowActions?: (row: ConflictBannerDiffRow, index: number) => React.ReactNode;
}) {
  return (
    <div
      role="alert"
      className="mb-4 flex flex-col gap-3 rounded-xl border border-warning-line bg-warning-bg px-4 py-3"
    >
      <div className="flex items-center gap-2 text-label-sm font-semibold text-warning-content">
        <AlertTriangle size={16} className="shrink-0" />
        {message}
      </div>
      {meta ? <p className="text-label-sm text-content-secondary">{meta}</p> : null}
      {diff.length > 0 && (
        <div className="overflow-x-auto rounded-xl border border-warning-line bg-raised/60">
          <table className="w-full min-w-[420px] text-start text-label-sm">
            {caption ? <caption className="sr-only">{caption}</caption> : null}
            <thead className="bg-sunken/60 text-content-secondary">
              <tr>
                <th scope="col" className="px-3 py-2 text-start font-semibold">{fieldLabel}</th>
                <th scope="col" className="px-3 py-2 text-start font-semibold">{mineLabel}</th>
                <th scope="col" className="px-3 py-2 text-start font-semibold">{serverLabel}</th>
                {renderRowActions ? <th scope="col" className="px-3 py-2 text-start font-semibold"><span className="sr-only"> </span></th> : null}
              </tr>
            </thead>
            <tbody>
              {diff.map((row, index) => (
                <tr key={`${row.rowId ?? row.label}-${index}`} className="border-t border-line/60">
                  <th scope="row" className="px-3 py-2 text-start font-semibold text-content">
                    {row.label}
                    {row.note ? <span className="block text-label-sm font-normal text-content-secondary">{row.note}</span> : null}
                  </th>
                  <td className="px-3 py-2 text-content-secondary break-words">{row.mine || "—"}</td>
                  <td className="px-3 py-2 text-content-secondary break-words">{row.server || "—"}</td>
                  {renderRowActions ? <td className="px-3 py-2">{renderRowActions(row, index)}</td> : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {actions.map((action) => {
          const Icon = action.icon;
          return (
            <Button
              key={action.id}
              type="button"
              size="sm"
              variant={action.tone === "danger" ? "outline" : action.tone ?? "outline"}
              onClick={action.onClick}
              className={cn(
                "h-9 rounded-xl px-3 text-label-sm font-semibold",
                action.tone === "danger" && "border-danger-line text-danger-content",
              )}
            >
              {Icon ? <Icon size={13} className="ms-1" /> : null}
              {action.label}
            </Button>
          );
        })}
      </div>
    </div>
  );
}
