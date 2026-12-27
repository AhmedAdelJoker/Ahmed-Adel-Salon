/** Customers CustomerToolbar (moved from Customers page, no logic changes). */
import { Loader2, Search } from "lucide-react";
import { Input } from "@/components/ui";
import { Card } from "@/components/ui";
import { cn } from "@/lib/core/utils";
import {
  CUSTOMER_FILTER_TABS,
  type CustomerSegment,
} from "@/features/customers/constants";
import { useTranslation } from "react-i18next";

// `vip` is the legacy enum value for frequent visitors (11+ visits), kept so
// old URLs and saved views keep filtering. It is not the loyalty tier: the
// tier has its own badge with the real tier name.
const COUNT_KEY_BY_SEGMENT: Record<CustomerSegment, string> = {
  all: "total",
  vip: "vip_count",
  regular: "regular_count",
  new: "new_count",
};

export default function CustomerToolbar({
  activeFilter,
  onFilter,
  searchTerm,
  onSearch,
  viewMode,
  onViewMode,
  loading,
  counts = {},
}: {
  activeFilter: CustomerSegment;
  onFilter: (tab: CustomerSegment) => void;
  searchTerm: string;
  onSearch: (v: string) => void;
  viewMode: string;
  onViewMode: (v: string) => void;
  loading: boolean;
  counts?: Record<string, number>;
}) {
  const { t } = useTranslation("customers");
  return (
      <Card className="border-line p-4 shadow-sm" aria-busy={loading}>
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center">
          <div className="chip-scroller">
            {CUSTOMER_FILTER_TABS.map((tab) => {
              const active = activeFilter === tab;
              const count = counts[COUNT_KEY_BY_SEGMENT[tab]];
              return (
                <button
                  type="button"
                  key={tab}
                  aria-pressed={active}
                  onClick={() => onFilter(tab)}
                  className={cn(
                    "flex items-center gap-1.5 whitespace-nowrap rounded-xl px-4 py-2.5 text-[11px] font-black transition-all",
                    active
                      ? "bg-accent text-white shadow-lg shadow-accent/30"
                      : "bg-sunken text-content-secondary hover:text-content",
                  )}
                >
                  {t(`filterTabs.${tab}`)}
                  <span
                    className={cn(
                      "rounded-md px-1.5 py-0.5 text-[10px] font-black leading-none",
                      active
                        ? "bg-white/20"
                        : "bg-raised border border-line/60",
                    )}
                  >
                    {count ?? "—"}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="relative flex-1">
            <Search
              aria-hidden="true"
              className="absolute start-4 top-1/2 h-4 w-4 -translate-y-1/2 text-content-secondary"
            />
            <Input
              id="customers-search"
              aria-label={t("toolbar.searchLabel")}
              placeholder={t("toolbar.search")}
              className="ps-11 h-12 rounded-xl bg-sunken border-line/60 font-bold"
              value={searchTerm || ""}
              onChange={(event) => onSearch(event.target.value)}
            />
            {loading && (
              <Loader2
                aria-hidden="true"
                className="absolute end-4 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-content-secondary"
              />
            )}
          </div>
          <div className="flex items-center gap-1 rounded-xl bg-sunken p-1 border border-line/40">
            <button
              type="button"
              onClick={() => onViewMode("cards")}
              aria-label={t("toolbar.cardsView")}
              aria-pressed={viewMode === "cards"}
              disabled={loading}
              className={cn(
                "h-9 w-9 rounded-lg flex items-center justify-center transition-all",
                viewMode === "cards"
                  ? "bg-accent text-white shadow-sm"
                  : "text-content-secondary hover:text-content",
              )}
              title={t("toolbar.cardsView")}
            >
              <svg
                aria-hidden="true"
                focusable="false"
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
              >
                <rect x="3" y="3" width="7" height="7" rx="1" />
                <rect x="14" y="3" width="7" height="7" rx="1" />
                <rect x="3" y="14" width="7" height="7" rx="1" />
                <rect x="14" y="14" width="7" height="7" rx="1" />
              </svg>
            </button>
            <button
              type="button"
              onClick={() => onViewMode("table")}
              aria-label={t("toolbar.tableView")}
              aria-pressed={viewMode === "table"}
              disabled={loading}
              className={cn(
                "h-9 w-9 rounded-lg flex items-center justify-center transition-all",
                viewMode === "table"
                  ? "bg-accent text-white shadow-sm"
                  : "text-content-secondary hover:text-content",
              )}
              title={t("toolbar.tableView")}
            >
              <svg
                aria-hidden="true"
                focusable="false"
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
              >
                <rect x="3" y="3" width="18" height="18" rx="2" />
                <path d="M3 9h18M3 15h18M9 3v18M15 3v18" />
              </svg>
            </button>
          </div>
        </div>
      </Card>
  );
}
