import { useState } from "react";
import { CloudOff, Filter, RefreshCw, Search, Wifi, WifiOff, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/core/utils";
import LiveUpdatedBadge from "@/components/shared/LiveUpdatedBadge";
import { useTranslation } from "react-i18next";
import { DATE_FILTERS, TAB_CATEGORIES, TODAY } from "@/features/bookings";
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
  } = useBookings();
  const { t } = useTranslation("bookings");
  const [offlineQueueOpen, setOfflineQueueOpen] = useState(false);
  return (
    <div className="p-4 sm:p-6 border-b border-line space-y-4">
      <div className="flex flex-col xl:flex-row items-stretch xl:items-center justify-between gap-4">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full xl:w-auto">
          {/* Search Bar */}
          <div className="relative w-full sm:w-64 md:w-72">
            <Search
              className="absolute right-3.5 top-1/2 -translate-y-1/2 text-content-secondary/60"
              size={16}
            />
            <Input
              ref={searchInputRef}
              placeholder={t("toolbar.search")}
              className="h-10 sm:h-11 pe-10 text-xs font-bold rounded-xl bg-sunken/50 border-line focus:bg-raised"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
            {searchTerm && (
              <button
                onClick={() => setSearchTerm("")}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-content-secondary hover:text-content"
                aria-label={t("toolbar.clearSearch")}
              >
                <X size={14} />
              </button>
            )}
          </div>

          {/* Barber Dropdown */}
          <Select
            value={selectedEmployeeId}
            onValueChange={setSelectedEmployeeId}
          >
            <SelectTrigger className="h-10 sm:h-11 bg-sunken/50 border-line font-bold text-xs rounded-xl w-full sm:w-48">
              <SelectValue placeholder={t("toolbar.allExperts")} />
            </SelectTrigger>
            <SelectContent className="rounded-xl border-line shadow-premium">
              <SelectItem value="all" className="font-bold text-xs py-2.5">
                {t("toolbar.allExperts")}
              </SelectItem>
              {employees.map((emp: any) => (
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
        </div>

        {/* Right Controls: Date Filters */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 justify-end">
          <div className="flex items-center flex-wrap gap-1 bg-sunken p-1 rounded-xl border border-line">
            {DATE_FILTERS.map((f: any) => (
              <button
                key={f.id}
                onClick={() => setDateFilter(f.id)}
                className={cn(
                  "px-3 py-1.5 rounded-lg text-xs font-black transition-all whitespace-nowrap",
                  dateFilter === f.id
                    ? "bg-raised text-accent shadow-sm"
                    : "text-content-secondary hover:text-content",
                )}
              >
                {t(`dateFilters.${f.id}`)}
              </button>
            ))}
          </div>

          {dateFilter === "custom" && (
            <div className="flex items-center gap-2 bg-sunken/50 p-1.5 rounded-xl border border-line mt-2 sm:mt-0">
              <Input
                type="date"
                className="h-8 px-2 text-xs font-bold w-32 bg-raised rounded-lg"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
              />
              <span className="text-xs font-bold text-content-secondary">{t("toolbar.to")}</span>
              <Input
                type="date"
                className="h-8 px-2 text-xs font-bold w-32 bg-raised rounded-lg"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
              />
            </div>
          )}
        </div>
      </div>

      {/* Status Tabs with Live Counters (wrap so all tabs stay visible) */}
      <div className="flex flex-wrap bg-sunken p-1 rounded-xl border border-line w-full">
        {TAB_CATEGORIES.map((tab: any) => (
          <button
            key={tab.id}
            onClick={() => {
              setActiveTab(tab.id);
              setQuickFilter("all");
            }}
            className={cn(
              "flex-1 min-w-[7rem] px-3 sm:px-4 py-2 rounded-lg text-xs font-black transition-all whitespace-nowrap text-center flex items-center justify-center gap-1.5",
              activeTab === tab.id
                ? "bg-raised text-accent shadow-sm"
                : "text-content-secondary hover:text-content",
            )}
          >
            <span>{t(TAB_LABEL_KEYS[tab.id] ?? tab.id)}</span>
            <span
              className={cn(
                "text-label-sm font-black px-1.5 py-0.5 rounded-md leading-none tabular-nums",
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

      {/* SMART QUICK CHIPS FILTER ROW (wrap so all chips stay visible) */}
      <div className="flex items-center flex-wrap gap-2 pt-2 border-t border-line/40">
        <span className="text-label-sm font-black text-content-secondary uppercase flex items-center gap-1 shrink-0">
          <Filter size={12} /> {t("toolbar.quickFilter")}
        </span>

        {(searchTerm || quickFilter !== "all" || activeTab !== TAB_CATEGORIES[0].id || selectedEmployeeId !== "all" || dateFilter !== "today") && (
          <button
            onClick={() => {
              setSearchTerm("");
              setQuickFilter("all");
              setActiveTab(TAB_CATEGORIES[0].id);
              setSelectedEmployeeId("all");
              setDateFilter("today");
              setStartDate(TODAY);
              setEndDate(TODAY);
            }}
            className="px-3 py-1 rounded-full text-label-sm font-black transition-all whitespace-nowrap border bg-danger-bg text-danger border-danger-line hover:bg-danger-bg flex items-center gap-1"
          >
            <X size={12} /> {t("toolbar.clearFilters")}
          </button>
        )}

        {[
          { id: "all" },
          { id: "late" },
          { id: "pending" },
          { id: "online" },
          { id: "cancelled" },
        ].map((chip) => (
          <button
            key={chip.id}
            onClick={() => setQuickFilter(chip.id)}
            className={cn(
              "px-3 py-1 rounded-full text-label-sm font-black transition-all whitespace-nowrap border",
              quickFilter === chip.id
                ? "bg-accent text-white border-accent shadow-sm"
                : "bg-sunken/60 text-content-secondary border-line hover:border-accent/40 hover:text-content",
            )}
          >
            {t(`chips.${chip.id}`)}
          </button>
        ))}
      </div>

      {/* Live status strip: connection + last update + manual refresh */}
      <div className="flex items-center justify-between gap-3 pt-1 border-t border-line/40">
        <div className="flex items-center gap-2 text-label-sm font-bold text-content-secondary min-w-0">
          <span
            className={cn(
              "flex items-center gap-1.5 px-2.5 py-1 rounded-full border",
              connected
                ? "bg-success-bg border-success-line text-success"
                : "bg-danger-bg border-danger-line text-danger",
            )}
          >
            {connected ? <Wifi size={12} /> : <WifiOff size={12} />}
            {connected ? t("toolbar.liveConnected") : t("toolbar.liveReconnecting")}
          </span>
          <span className="truncate" aria-live="polite">
            {refreshing ? (
              t("toolbar.refreshing")
            ) : (
              <LiveUpdatedBadge updatedAt={lastUpdated?.getTime()} />
            )}
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {offlineQueueCount > 0 && (
            <Button
              variant="ghost"
              onClick={() => setOfflineQueueOpen(true)}
              aria-label={t("offlineQueue.title")}
              className="h-8 px-3 rounded-lg text-label-sm font-black text-warning hover:text-warning gap-1.5"
            >
              <CloudOff size={13} />
              {offlineQueueCount}
            </Button>
          )}
          <Button
            variant="ghost"
            onClick={refreshBookings}
            disabled={refreshing}
            aria-label={t("toolbar.refreshAria")}
            aria-busy={refreshing}
            className="h-8 px-3 rounded-lg text-label-sm font-black text-content-secondary hover:text-accent gap-1.5"
          >
            <RefreshCw size={13} className={cn(refreshing && "animate-spin")} />
            {t("toolbar.refresh")}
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
