import { useCallback } from "react";
import { Activity, History, Repeat, TrendingUp, Users } from "lucide-react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/core/utils";
import type { OpTabId } from "@/features/operational-reports";

/** The five report tabs, shared by the bar and its keyboard handler. */
export const REPORT_TABS: Array<{ id: OpTabId; label: string; icon: typeof TrendingUp }> = [
  { id: "overview", label: "opRep.tabs.overview", icon: TrendingUp },
  { id: "performance", label: "opRep.tabs.performance", icon: Users },
  { id: "operations", label: "opRep.tabs.operations", icon: Activity },
  { id: "ledger", label: "opRep.tabs.ledger", icon: History },
  { id: "customers", label: "opRep.tabs.customers", icon: Repeat },
];

/**
 * The report tab bar (ARIA tabs pattern) with RTL-aware arrow navigation.
 * The `oprep-tab-*` / `oprep-panel-*` id contract with the panels is kept.
 */
export function ReportTabBar({
  activeTab,
  onChange,
}: {
  activeTab: OpTabId;
  onChange: (tab: OpTabId) => void;
}) {
  const { t, i18n } = useTranslation("owner");
  const dir = i18n.dir() as "rtl" | "ltr";

  const handleTabKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      let next = index;
      if (event.key === "Home") next = 0;
      else if (event.key === "End") next = REPORT_TABS.length - 1;
      else {
        const forward = event.key === "ArrowRight" ? dir === "ltr" : dir === "rtl";
        next = (index + (forward ? 1 : -1) + REPORT_TABS.length) % REPORT_TABS.length;
      }
      onChange(REPORT_TABS[next].id);
      document.getElementById(`oprep-tab-${REPORT_TABS[next].id}`)?.focus();
    },
    [dir, onChange],
  );

  return (
    <div
      className="sticky top-2 z-10 flex flex-wrap items-center gap-1 rounded-2xl border border-line bg-raised/95 p-1.5 shadow-soft print:static print:bg-raised print:shadow-soft"
      role="tablist"
      aria-label={t("opRep.tabsAria")}
    >
      {REPORT_TABS.map((tab, index) => (
        <button
          key={tab.id}
          id={`oprep-tab-${tab.id}`}
          type="button"
          role="tab"
          aria-selected={activeTab === tab.id}
          aria-controls={`oprep-panel-${tab.id}`}
          tabIndex={activeTab === tab.id ? 0 : -1}
          onClick={() => onChange(tab.id)}
          onKeyDown={(event) => handleTabKeyDown(event, index)}
          className={cn(
            "flex h-12 flex-1 items-center justify-center gap-2 rounded-2xl px-5 text-sm font-black transition-all sm:flex-none",
            activeTab === tab.id
              ? "bg-accent text-white shadow-md shadow-accent/20"
              : "text-content-secondary transition-colors hover:bg-sunken/70 hover:text-content active:scale-[0.98]",
          )}
        >
          <tab.icon size={18} aria-hidden="true" />
          {t(tab.label)}
        </button>
      ))}
    </div>
  );
}
