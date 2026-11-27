/** Customers CustomerToolbar (moved from Customers page, no logic changes). */
import { Search } from "lucide-react";
import { Input } from "@/components/ui";
import { Card } from "@/components/ui";
import { cn } from "@/lib/core/utils";
import { CUSTOMER_FILTER_TABS } from "@/features/customers/constants";
import { useTranslation } from "react-i18next";

const COUNT_KEY_BY_TAB: Record<string, string> = {
  "الكل": "total",
  VIP: "vip_count",
  "منتظم": "regular_count",
  "جديد": "new_count",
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
  activeFilter: string;
  onFilter: (tab: string) => void;
  searchTerm: string;
  onSearch: (v: string) => void;
  viewMode: string;
  onViewMode: (v: string) => void;
  loading: boolean;
  counts?: Record<string, number>;
}) {
  const { t } = useTranslation("customers");
  const tabKey = (tab: string) =>
    tab === "الكل"
      ? "all"
      : tab === "VIP"
        ? "vip"
        : tab === "منتظم"
          ? "regular"
          : "new";
  return (
      <Card className="border-line p-4 shadow-sm">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center">
          <div className="chip-scroller">
            {CUSTOMER_FILTER_TABS.map((tab) => {
              const active = activeFilter === tab;
              const count = counts[COUNT_KEY_BY_TAB[tab]];
              return (
                <button
                  type="button"
                  key={tab}
                  aria-pressed={activeFilter === tab}
                  onClick={() => onFilter(tab)}
                  className={cn(
                    "flex items-center gap-1.5 whitespace-nowrap rounded-xl px-4 py-2.5 text-[10px] font-black uppercase tracking-widest transition-all",
                    active
                      ? "bg-primary text-white shadow-lg shadow-primary/30"
                      : "bg-sunken text-content-secondary hover:text-content",
                  )}
                >
                  {t(`filterTabs.${tabKey(tab)}`)}
                  <span
                    className={cn(
                      "rounded-md px-1.5 py-0.5 text-[8px] font-black leading-none",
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
            <Search className="absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 text-content-secondary" />
            <Input
              placeholder={t("toolbar.search")}
              className="pe-11 h-12 rounded-xl bg-sunken border-line/60 font-bold"
              value={searchTerm || ""}
              onChange={(event) => onSearch(event.target.value)}
            />
          </div>
          <div className="flex items-center gap-1 rounded-xl bg-sunken p-1 border border-line/40">
            <button
              type="button"
              onClick={() => onViewMode("cards")}
              className={cn(
                "h-9 w-9 rounded-lg flex items-center justify-center transition-all",
                viewMode === "cards"
                  ? "bg-primary text-white shadow-sm"
                  : "text-content-secondary hover:text-content",
              )}
              title={t("toolbar.cardsView")}
            >
              <svg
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
              className={cn(
                "h-9 w-9 rounded-lg flex items-center justify-center transition-all",
                viewMode === "table"
                  ? "bg-primary text-white shadow-sm"
                  : "text-content-secondary hover:text-content",
              )}
              title={t("toolbar.tableView")}
            >
              <svg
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
