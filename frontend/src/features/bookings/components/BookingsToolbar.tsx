import { useState } from "react";
import {
  CloudOff,
  Filter,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/core/utils";
import LiveUpdatedBadge from "@/components/shared/LiveUpdatedBadge";
import { useTranslation } from "react-i18next";
import { DATE_FILTERS, TAB_CATEGORIES } from "@/features/bookings";
import { useBookings } from "@/features/bookings/state/BookingsContext";
import AppointmentOfflineQueueDialog from "@/features/bookings/components/AppointmentOfflineQueueDialog";

/** Tab IDs are stable English keys; labels resolve via i18n. */
const TAB_LABEL_KEYS: Record<string, string> = {
  all: "tabs.all",
  waiting: "tabs.waiting",
  at_reception: "tabs.atReception",
  online: "tabs.online",
  archive: "tabs.archive",
  cancelled: "tabs.cancelled",
};

const QUICK_CHIPS = ["all", "late", "pending", "online", "cancelled"];

/**
 * One context bar instead of four stacked filter rows:
 *  - row 1: search, expert, date range (custom range appears only for "custom"),
 *    and a popover holding the secondary quick filters;
 *  - row 2: the single status/queue control (was tabs + chips + stats);
 *  - row 3: live status, last update, offline queue, refresh and clear-all.
 */
export default function BookingsToolbar() {
  const {
    searchTerm,
    setSearchTerm,
    selectedEmployeeId,
    setSelectedEmployeeId,
    employees,
    dateFilter,
    setDateFilter,
    startDate,
    setStartDate,
    endDate,
    setEndDate,
    activeTab,
    setActiveTab,
    quickFilter,
    setQuickFilter,
    tabCounts,
    connected,
    lastUpdated,
    refreshing,
    refreshBookings,
    searchInputRef,
    offlineQueueCount,
    resetFilters,
  } = useBookings();
  const { t } = useTranslation("bookings");
  const [offlineQueueOpen, setOfflineQueueOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const hasActiveFilters =
    !!searchTerm ||
    quickFilter !== "all" ||
    activeTab !== TAB_CATEGORIES[0].id ||
    selectedEmployeeId !== "all" ||
    dateFilter !== "today";
  const activeBarber = (employees as any[]).find(
    (emp: any) => String(emp.id) === String(selectedEmployeeId),
  );

  return (
    <div className="p-4 sm:p-6 border-b border-line space-y-3">
      {/* Row 1: context bar */}
      <div className="flex flex-col lg:flex-row lg:items-center gap-2.5">
        <div className="relative flex-1 min-w-0">
          <Search
            className="absolute start-3.5 top-1/2 -translate-y-1/2 text-content-secondary/60"
            size={16}
          />
          <Input
            ref={searchInputRef}
            placeholder={t("toolbar.search")}
            className="h-10 ps-10 pe-10 text-xs font-bold rounded-xl bg-sunken/50 border-line focus:bg-raised"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
          {searchTerm && (
            <button
              onClick={() => setSearchTerm("")}
              className="absolute end-3 top-1/2 -translate-y-1/2 text-content-secondary hover:text-content"
              aria-label={t("toolbar.clearSearch")}
            >
              <X size={14} />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Select
            value={selectedEmployeeId}
            onValueChange={setSelectedEmployeeId}
          >
            <SelectTrigger
              className="h-10 bg-sunken/50 border-line font-bold text-xs rounded-xl w-full sm:w-44"
              aria-label={t("toolbar.allExperts")}
            >
              <SelectValue placeholder={t("toolbar.allExperts")} />
            </SelectTrigger>
            <SelectContent className="rounded-xl border-line shadow-premium">
              <SelectItem value="all" className="font-bold text-xs py-2.5">
                {t("toolbar.allExperts")}
              </SelectItem>
              {(employees as any[]).map((emp: any) => (
                <SelectItem
                  key={emp.id}
                  value={String(emp.id)}
                  className="font-bold text-xs py-2.5"
                >
                  {emp.display_name || emp.full_name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={dateFilter} onValueChange={setDateFilter}>
            <SelectTrigger
              className="h-10 bg-sunken/50 border-line font-bold text-xs rounded-xl w-full sm:w-36"
              aria-label={t("toolbar.dateRangeAria")}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="rounded-xl border-line shadow-premium">
              {DATE_FILTERS.map((f: { id: string }) => (
                <SelectItem
                  key={f.id}
                  value={f.id}
                  className="font-bold text-xs py-2.5"
                >
                  {t(`dateFilters.${f.id}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Popover open={filtersOpen} onOpenChange={setFiltersOpen}>
            <PopoverTrigger asChild>
              <Button
                variant="outline"
                className="h-10 rounded-xl px-3 text-xs font-bold gap-1.5 relative"
                aria-label={t("toolbar.filters")}
              >
                <SlidersHorizontal size={14} />
                <span className="whitespace-nowrap">{t("toolbar.filters")}</span>
                {quickFilter !== "all" && (
                  <span className="h-1.5 w-1.5 rounded-full bg-accent" />
                )}
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-72 space-y-2">
              <p className="text-label-sm font-bold text-content-secondary uppercase flex items-center gap-1">
                <Filter size={12} /> {t("toolbar.quickFilter")}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {QUICK_CHIPS.map((id) => (
                  <button
                    key={id}
                    onClick={() => setQuickFilter(id)}
                    aria-pressed={quickFilter === id}
                    className={cn(
                      "px-3 py-1 rounded-full text-label-sm font-bold transition-all whitespace-nowrap border",
                      quickFilter === id
                        ? "bg-accent text-content-on-accent border-accent shadow-sm"
                        : "bg-sunken/60 text-content-secondary border-line hover:border-accent/40 hover:text-content",
                    )}
                  >
                    {t(`chips.${id}`)}
                  </button>
                ))}
              </div>
            </PopoverContent>
          </Popover>
        </div>
      </div>

      {/* Custom range appears only when the date control asks for it. */}
      {dateFilter === "custom" && (
        <div className="flex items-center gap-2 flex-wrap">
          <Input
            type="date"
            className="h-9 px-2 text-xs font-bold w-36 bg-sunken/50 rounded-lg"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            aria-label={t("toolbar.from")}
          />
          <span className="text-xs font-bold text-content-secondary">
            {t("toolbar.to")}
          </span>
          <Input
            type="date"
            className="h-9 px-2 text-xs font-bold w-36 bg-sunken/50 rounded-lg"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            aria-label={t("toolbar.to")}
          />
        </div>
      )}

      {/* Row 2: the single status/queue control */}
      <div className="flex flex-wrap bg-sunken p-1 rounded-xl border border-line w-full">
        {TAB_CATEGORIES.map((tab: { id: string }) => (
          <button
            key={tab.id}
            onClick={() => {
              setActiveTab(tab.id);
              setQuickFilter("all");
            }}
            aria-pressed={activeTab === tab.id}
            className={cn(
              "flex-1 min-w-[7rem] px-3 sm:px-4 py-2 rounded-lg text-xs font-bold transition-all whitespace-nowrap text-center flex items-center justify-center gap-1.5",
              activeTab === tab.id
                ? "bg-raised text-accent shadow-sm"
                : "text-content-secondary hover:text-content",
            )}
          >
            <span>{t(TAB_LABEL_KEYS[tab.id] ?? tab.id)}</span>
            <span
              className={cn(
                "text-label-sm font-bold px-1.5 py-0.5 rounded-md leading-none tabular-nums",
                activeTab === tab.id
                  ? "bg-accent/10 text-accent"
                  : "bg-sunken/80 text-content-secondary",
              )}
            >
              {tabCounts[tab.id] ?? 0}
            </span>
          </button>
        ))}
      </div>

      {/* Row 3: live status + recovery actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-line/40">
        <div className="flex items-center gap-2 min-w-0 text-label-sm font-bold text-content-secondary">
          <span
            className={cn(
              "flex items-center gap-1.5 px-2.5 py-1 rounded-full border shrink-0",
              connected
                ? "bg-success-bg border-success-line text-success"
                : "bg-danger-bg border-danger-line text-danger",
            )}
          >
            {connected ? <Wifi size={12} /> : <WifiOff size={12} />}
            {connected
              ? t("toolbar.liveConnected")
              : t("toolbar.liveReconnecting")}
          </span>
          <span className="truncate" aria-live="polite">
            {refreshing ? (
              t("toolbar.refreshing")
            ) : (
              <LiveUpdatedBadge updatedAt={lastUpdated?.getTime()} />
            )}
          </span>
          {quickFilter !== "all" && (
            <button
              onClick={() => setQuickFilter("all")}
              className="flex items-center gap-1 px-2 py-0.5 rounded-full border border-accent/30 bg-accent/10 text-accent whitespace-nowrap"
              aria-label={t("toolbar.removeFilter", {
                name: t(`chips.${quickFilter}`),
              })}
            >
              {t(`chips.${quickFilter}`)}
              <X size={10} />
            </button>
          )}
          {selectedEmployeeId !== "all" && (
            <button
              onClick={() => setSelectedEmployeeId("all")}
              className="flex items-center gap-1 px-2 py-0.5 rounded-full border border-line bg-sunken whitespace-nowrap"
              aria-label={t("toolbar.removeFilter", {
                name:
                  activeBarber?.display_name ||
                  activeBarber?.full_name ||
                  t("toolbar.allExperts"),
              })}
            >
              {activeBarber?.display_name || activeBarber?.full_name}
              <X size={10} />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {offlineQueueCount > 0 && (
            <Button
              variant="ghost"
              onClick={() => setOfflineQueueOpen(true)}
              aria-label={t("offlineQueue.title")}
              className="h-8 px-3 rounded-lg text-label-sm font-bold text-warning hover:text-warning gap-1.5"
            >
              <CloudOff size={13} />
              {offlineQueueCount}
            </Button>
          )}
          {hasActiveFilters && (
            <button
              onClick={resetFilters}
              className="h-8 px-3 rounded-lg text-label-sm font-bold text-danger border border-danger-line bg-danger-bg hover:bg-danger-bg/70 transition-colors"
            >
              {t("toolbar.clearFilters")}
            </button>
          )}
          <Button
            variant="ghost"
            onClick={refreshBookings}
            disabled={refreshing}
            aria-label={t("toolbar.refreshAria")}
            aria-busy={refreshing}
            className="h-8 w-8 p-0 rounded-lg text-content-secondary hover:text-accent"
          >
            <RefreshCw size={14} className={cn(refreshing && "animate-spin")} />
          </Button>
        </div>
      </div>

      <AppointmentOfflineQueueDialog
        open={offlineQueueOpen}
        onOpenChange={setOfflineQueueOpen}
      />
    </div>
  );
}
