import { BarChart3, Calendar, Command, Users } from "lucide-react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/core/utils";
import { SavedViewsMenu } from "@/features/operational-reports";
import type {
  OpPresetId,
  OpRange,
  OpTabId,
  ReportsViewPayload,
} from "@/features/operational-reports";
import type { ReportsView } from "./useReportsHubUrl";

const VIEWS: Array<{ id: ReportsView; label: string; icon: typeof BarChart3 }> = [
  { id: "overview", label: "opRep.views.overview", icon: BarChart3 },
  { id: "employees", label: "opRep.views.employees", icon: Users },
  { id: "daily", label: "opRep.views.daily", icon: Calendar },
];

/**
 * The hub view switcher (overview / employees / daily) plus the command
 * palette shortcut and saved views. Extracted verbatim from the page.
 */
export function ReportsHubSwitcher({
  view,
  onViewChange,
  preset,
  range,
  activeTab,
  onApplySavedView,
}: {
  view: ReportsView;
  onViewChange: (view: ReportsView) => void;
  preset: OpPresetId;
  range: OpRange;
  activeTab: OpTabId;
  onApplySavedView: (payload: ReportsViewPayload) => void;
}) {
  const { t } = useTranslation("owner");

  return (
    <div
      className="flex flex-wrap items-center gap-1 rounded-2xl border border-line bg-raised p-1.5 shadow-soft print:hidden"
      role="group"
      aria-label={t("opRep.viewsAria")}
    >
      {VIEWS.map((item) => (
        <button
          key={item.id}
          type="button"
          aria-pressed={view === item.id}
          onClick={() => onViewChange(item.id)}
          className={cn(
            "flex h-11 items-center justify-center gap-2 rounded-2xl px-3 text-[11px] font-black transition-all sm:flex-none sm:px-4 sm:text-sm",
            view === item.id
              ? "bg-accent text-white shadow-md shadow-accent/20"
              : "text-content-secondary hover:bg-sunken/70 hover:text-content active:scale-[0.98]",
          )}
        >
          <item.icon size={17} aria-hidden="true" />
          {t(item.label)}
        </button>
      ))}
      <div className="ms-auto flex items-center gap-2 ps-2">
        <button
          type="button"
          onClick={() => window.dispatchEvent(new Event("open-command-palette"))}
          className="flex h-10 items-center gap-2 rounded-xl border border-line px-3 text-[11px] font-black text-content-secondary transition-colors hover:bg-sunken/70 hover:text-content"
        >
          <Command size={15} aria-hidden="true" />
          <span className="hidden sm:inline">{t("opRep.palette.button")}</span>
          <kbd
            dir="ltr"
            className="hidden rounded border border-line bg-sunken px-1.5 py-0.5 text-[11px] font-bold md:inline"
          >
            Ctrl K
          </kbd>
        </button>
        <SavedViewsMenu
          current={{ preset, range, view, tab: activeTab }}
          onApply={(payload) => onApplySavedView(payload as unknown as ReportsViewPayload)}
        />
      </div>
    </div>
  );
}
