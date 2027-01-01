import type { ReactNode, RefObject } from "react";
import { ChevronRight } from "lucide-react";

import { cn } from "@/lib/core/utils";
import { SettingsSearch } from "@/features/settings/components/SettingsSearch";
import type { SettingsTabDef } from "@/features/settings/constants";
import type {
  SettingsSearchDestination,
  SettingsTabGroupId,
} from "@/features/settings/types";

export type SettingsNavGroup = {
  id: SettingsTabGroupId;
  labelKey: string;
  tabs: SettingsTabDef[];
};

type SettingsSidebarProps = {
  groupedTabs: SettingsNavGroup[];
  activeTab: string;
  isRtl: boolean;
  tabIsDirty: (tabId: string) => boolean;
  onSelect: (tabId: string) => void;
  onTabKeyDown: (event: React.KeyboardEvent<HTMLButtonElement>) => void;
  tabListRef: RefObject<HTMLDivElement>;
  /** Already-translated strings and resolvers, so this stays presentational. */
  labels: {
    tabsAria: string;
    unsavedBadge: string;
    tabLabel: (tab: SettingsTabDef) => string;
    tabDescLabel: (tab: SettingsTabDef) => string | null;
    groupLabel: (group: SettingsNavGroup) => string;
  };
  search: {
    destinations: SettingsSearchDestination[];
    placeholder: string;
    ariaLabel: string;
    noResultsLabel: string;
    clearLabel?: string;
    tabSuffix: (tabId: string) => string;
    onNavigate: (dest: SettingsSearchDestination) => void;
  };
  /** Optional block under the nav shell (e.g. the unsaved-changes summary). */
  footer?: ReactNode;
};

/**
 * Settings navigation: glass shell holding the settings search and the
 * grouped tab list. On desktop it is a sticky vertical rail with one-line
 * descriptions; on small screens the same list becomes a horizontal pill
 * strip so the panel below keeps the full width. Extracted from the settings
 * shell so navigation markup, roving tabindex and dirty dots live in one
 * place and the shell only owns tab state and guards.
 */
export function SettingsSidebar({
  groupedTabs,
  activeTab,
  isRtl,
  tabIsDirty,
  onSelect,
  onTabKeyDown,
  tabListRef,
  labels,
  search,
  footer,
}: SettingsSidebarProps) {
  return (
    <aside className="w-full shrink-0 print:hidden lg:w-[304px]">
      <div className="space-y-3 lg:sticky lg:top-[calc(var(--header-h)+1rem)]">
        <div className="rounded-2xl border border-line bg-raised/85 p-2 shadow-elev1 backdrop-blur-xl sm:p-2.5">
          <SettingsSearch
            destinations={search.destinations}
            placeholder={search.placeholder}
            ariaLabel={search.ariaLabel}
            noResultsLabel={search.noResultsLabel}
            clearLabel={search.clearLabel}
            tabSuffix={search.tabSuffix}
            onNavigate={search.onNavigate}
            className="mb-1.5"
          />
          <div
            ref={tabListRef}
            role="tablist"
            aria-label={labels.tabsAria}
            aria-orientation="vertical"
            className="flex snap-x snap-mandatory gap-1.5 overflow-x-auto pb-1 no-scrollbar [mask-image:linear-gradient(to_right,transparent,black_6%,black_94%,transparent)] lg:snap-none lg:flex-col lg:overflow-visible lg:pb-0 lg:[mask-image:none]"
          >
            {groupedTabs.map((group) => (
              <div
                key={group.id}
                role="group"
                aria-labelledby={`settings-group-${group.id}`}
                className="contents lg:flex lg:flex-col lg:gap-1"
              >
                <span
                  id={`settings-group-${group.id}`}
                  className="hidden items-center gap-2 px-2 pb-1 pt-3 text-[11px] font-bold tracking-wide text-content-tertiary lg:flex"
                >
                  {labels.groupLabel(group)}
                  <span className="h-px flex-1 bg-line/60" aria-hidden="true" />
                </span>
                {group.tabs.map((tab) => {
                  const Icon = tab.icon;
                  const isActive = activeTab === tab.id;
                  const isTabDirty = tabIsDirty(tab.id);
                  const desc = labels.tabDescLabel(tab);
                  return (
                    <button
                      key={tab.id}
                      id={`settings-tab-${tab.id}`}
                      role="tab"
                      type="button"
                      aria-selected={isActive}
                      aria-controls={isActive ? `settings-panel-${tab.id}` : undefined}
                      tabIndex={isActive ? 0 : -1}
                      onKeyDown={onTabKeyDown}
                      onClick={() => onSelect(tab.id)}
                      className={cn(
                        "group relative flex shrink-0 snap-start items-center gap-3 rounded-xl border px-3 py-2.5 text-start transition-all duration-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:ring-offset-2 focus-visible:ring-offset-background lg:w-full lg:shrink lg:py-3",
                        isActive
                          ? "z-10 border-accent/25 bg-accent/10 text-accent shadow-elev1"
                          : "border-transparent text-content-secondary hover:bg-sunken hover:text-content",
                      )}
                    >
                      {isActive ? (
                        <span
                          aria-hidden="true"
                          className="absolute inset-y-2.5 start-0 hidden w-[3px] rounded-full bg-accent lg:block"
                        />
                      ) : null}
                      <span
                        className={cn(
                          "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-colors",
                          isActive
                            ? "bg-accent text-on-accent shadow-glow"
                            : "bg-sunken text-content-secondary group-hover:bg-accent/10 group-hover:text-accent",
                        )}
                        aria-hidden="true"
                      >
                        <Icon size={18} strokeWidth={isActive ? 2.5 : 2} />
                      </span>
                      <span className="min-w-0 flex-1 lg:min-w-0">
                        <span className="block whitespace-nowrap text-sm font-semibold leading-tight lg:truncate">
                          {labels.tabLabel(tab)}
                        </span>
                        {desc ? (
                          <span
                            className={cn(
                              "mt-0.5 hidden truncate text-xs leading-tight lg:block",
                              isActive ? "text-accent/80" : "text-content-tertiary",
                            )}
                          >
                            {desc}
                          </span>
                        ) : null}
                      </span>
                      {isTabDirty ? (
                        <>
                          <span
                            className="h-2 w-2 shrink-0 rounded-full bg-warning ring-2 ring-warning/25"
                            aria-hidden="true"
                          />
                          <span className="sr-only">{labels.unsavedBadge}</span>
                        </>
                      ) : null}
                      <span
                        className={cn(
                          "hidden h-6 w-6 shrink-0 items-center justify-center transition-opacity lg:flex",
                          isActive
                            ? cn("text-accent opacity-100", isRtl && "rotate-180")
                            : "opacity-0 group-hover:opacity-50",
                        )}
                        aria-hidden="true"
                      >
                        <ChevronRight size={14} strokeWidth={3} />
                      </span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
        {footer}
      </div>
    </aside>
  );
}
