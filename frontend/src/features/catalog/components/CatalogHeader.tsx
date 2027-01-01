/** Catalog toolbar — unified with the Settings tabs, fully translated. */
import { Plus, RefreshCw, Search, XCircle } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import SecondarySwitcher from "@/components/shared/SecondarySwitcher";
import { PageHeader } from "@/components/shared/PremiumUI";
import { cn } from "@/lib/core/utils";
import { TABS } from "@/features/catalog/constants";

export default function CatalogHeader({
  hideHeader = false,
  activeTab,
  onTabChange,
  searchTerm,
  onSearchChange,
  refreshing,
  onRefresh,
  onCreate,
}: {
  hideHeader?: boolean;
  activeTab: string;
  onTabChange: (tab: string) => void;
  searchTerm: string;
  onSearchChange: (v: string) => void;
  refreshing: boolean;
  onRefresh: () => void;
  onCreate: () => void;
}) {
  const { t } = useTranslation("owner");

  const createLabel =
    activeTab === "services"
      ? t("catalog.header.createService")
      : activeTab === "categories"
        ? t("catalog.header.createCategory")
        : t("catalog.header.createOffer");
  const searchPlaceholder =
    activeTab === "services"
      ? t("catalog.header.searchService")
      : activeTab === "categories"
        ? t("catalog.header.searchCategory")
        : t("catalog.header.searchOffer");

  return (
    <div className="flex flex-col gap-4">
      {!hideHeader && (
        <PageHeader
          title={t("catalog.header.title")}
          subtitle={t("catalog.header.subtitle")}
          icon={TABS[0].icon}
          actions={
            <Button onClick={onCreate} className="h-11 px-8 shadow-accent">
              {createLabel}
              <Plus className="me-2" size={18} aria-hidden="true" />
            </Button>
          }
        />
      )}
      {hideHeader && (
        <div className="flex items-center gap-3 rounded-2xl border border-line bg-raised p-4 shadow-elev1 sm:p-5">
          {(() => {
            const Icon = TABS[0].icon;
            return (
              <span
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-accent/15 bg-accent/10 text-accent"
                aria-hidden="true"
              >
                <Icon size={18} />
              </span>
            );
          })()}
          <div className="min-w-0">
            <h3 className="font-display text-[15px] font-bold leading-snug text-content">
              {t("catalog.header.title")}
            </h3>
            <p className="mt-0.5 text-[13px] leading-relaxed text-content-secondary">
              {t("catalog.header.subtitle")}
            </p>
          </div>
        </div>
      )}

      {/* One full-width toolbar: tabs, search, refresh, primary action. */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SecondarySwitcher
            tabs={TABS.map((tab) => ({
              id: tab.key,
              label: t(`catalog.header.tab${tab.key.charAt(0).toUpperCase()}${tab.key.slice(1)}`),
              icon: tab.icon,
            }))}
            value={activeTab}
            onChange={onTabChange}
            label={t("catalog.header.tabsLabel")}
            disabled={false}
          />

          <Badge
            variant="outline"
            className="hidden h-9 rounded-xl px-4 text-[9px] font-black tracking-widest bg-raised/50 md:inline-flex"
          >
            {t("catalog.header.activeCatalog")}
          </Badge>
        </div>

        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="relative w-full flex-1 group">
            <Search
              className="pointer-events-none absolute end-4 top-1/2 -translate-y-1/2 text-content-secondary transition-colors group-focus-within:text-accent"
              size={16}
              aria-hidden="true"
            />
            <Input
              value={searchTerm}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder={searchPlaceholder}
              aria-label={searchPlaceholder}
              className="h-11 w-full rounded-xl border-line/60 bg-raised pe-12 text-sm font-bold focus:bg-raised transition-all"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => onSearchChange("")}
                className="absolute start-4 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full bg-sunken text-content-secondary transition-colors hover:text-content"
                aria-label={t("catalog.header.clearSearch")}
              >
                <XCircle size={14} aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="flex w-full items-center gap-2 lg:w-auto">
            <Button
              variant="outline"
              onClick={() => onRefresh()}
              disabled={refreshing}
              className="h-11 flex-1 rounded-xl border-line/60 bg-raised px-6 text-xs font-black hover:bg-sunken lg:flex-initial"
            >
              <RefreshCw size={15} className={cn("ms-2", refreshing && "animate-spin")} aria-hidden="true" />
              {t("catalog.header.refresh")}
            </Button>
            {hideHeader && (
              <Button onClick={onCreate} className="h-11 flex-1 rounded-xl px-6 text-xs font-black shadow-sm lg:flex-initial">
                <Plus size={16} className="ms-2" aria-hidden="true" />
                {createLabel}
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
