import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Search,
  ChevronRight,
  ChevronLeft,
  LayoutGrid,
  ListTree,
  ListOrdered,
  X,
  FileDown,
  RefreshCcw,
  PanelRight,
  Wifi,
  WifiOff,
} from "lucide-react";
import { motion } from "framer-motion";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/core/utils";
import { statusMap } from "@/pages/cashier/schedule/scheduleUtils";
import type { ScheduleBarber } from "@/pages/cashier/schedule/scheduleUtils";
import LiveUpdatedBadge from "@/components/shared/LiveUpdatedBadge";

export function useDebounce(value, delay = 300) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

function formatDateInput(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function shiftDate(dateStr, offsetDays) {
  const d = new Date(dateStr + "T00:00:00");
  d.setDate(d.getDate() + offsetDays);
  return formatDateInput(d);
}

function QuickDateChip({
  label,
  date,
  selectedDate,
  setSelectedDate,
}: {
  label: string;
  date: string;
  selectedDate: string;
  setSelectedDate: (date: string) => void;
}) {
  const active = date === selectedDate;
  return (
    <button
      onClick={() => setSelectedDate(date)}
      className={cn(
        "h-9 px-3.5 rounded-xl text-label-sm font-black transition-all border",
        active
          ? "bg-accent text-white border-accent shadow-md shadow-accent/25"
          : "bg-raised text-content-secondary border-line/70 hover:border-accent/40 hover:text-accent",
      )}
      aria-pressed={active}
    >
      {label}
    </button>
  );
}

interface ToolbarProps {
  search: string;
  setSearch: (value: string) => void;
  barberFilter: string;
  setBarberFilter: (value: string) => void;
  statusFilter: string;
  setStatusFilter: (value: string) => void;
  barbers: ScheduleBarber[];
  selectedDate: string;
  setSelectedDate: (value: string) => void;
  viewMode: string;
  setViewMode: (value: string) => void;
  hasActiveFilters: boolean;
  onClearFilters: () => void;
  onExport: (format: "pdf" | "csv") => void;
  live: boolean;
  lastUpdated?: number | null;
  onRefresh: () => void;
  range: string;
  setRange: (value: string) => void;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  savedViews?: React.ReactNode;
}

const Toolbar = ({
  search,
  setSearch,
  barberFilter,
  setBarberFilter,
  statusFilter,
  setStatusFilter,
  barbers,
  selectedDate,
  setSelectedDate,
  viewMode,
  setViewMode,
  hasActiveFilters,
  onClearFilters,
  onExport,
  live,
  lastUpdated,
  onRefresh,
  range,
  setRange,
  sidebarOpen,
  onToggleSidebar,
  savedViews,
}: ToolbarProps) => {
  const { t, i18n } = useTranslation("schedule");
  const today = formatDateInput(new Date());

  const quickDates = [
    { label: t("dateFilters.today"), date: today },
    { label: t("dateFilters.tomorrow"), date: shiftDate(today, 1) },
    { label: t("dateFilters.after_tomorrow"), date: shiftDate(today, 2) },
  ];

  const viewButtons: Array<{ key: string; label: string; icon: LucideIcon }> = [
    { key: "day", label: t("toolbar.viewDay"), icon: LayoutGrid },
    { key: "week", label: t("toolbar.viewWeek"), icon: ListTree },
    { key: "list", label: t("toolbar.viewList"), icon: ListOrdered },
  ];

  return (
    <motion.div
      initial={{ opacity: 0, y: -10 }}
      animate={{ opacity: 1, y: 0 }}
      className="flex flex-col 2xl:flex-row items-stretch 2xl:items-center justify-between gap-5"
    >
      <div className="flex flex-wrap items-center gap-3 w-full xl:w-auto">
        <div className="relative group flex-1 min-w-[200px] max-w-md">
          <Search
            className="absolute right-3.5 top-1/2 -translate-y-1/2 text-content-secondary group-focus-within:text-accent transition-colors z-10"
            size={17}
          />
          <input
            className="w-full h-11 pe-10 rounded-xl bg-sunken border border-line focus:bg-raised focus:border-accent focus:ring-0 transition-all font-bold placeholder:text-content-secondary text-sm"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("toolbar.search")}
            aria-label={t("toolbar.searchAria")}
          />
          {search && (
            <button
              onClick={() => setSearch("")}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-content-secondary hover:text-accent transition-colors"
              aria-label={t("toolbar.clearSearch")}
            >
              <X size={15} />
            </button>
          )}
        </div>

        <Select value={barberFilter} onValueChange={setBarberFilter}>
          <SelectTrigger className="h-11 px-4 rounded-xl bg-sunken border-line text-xs font-black min-w-[140px]">
            <SelectValue placeholder={t("toolbar.allBarbers")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all" className="font-bold">
              {t("toolbar.allBarbers")}
            </SelectItem>
            {barbers.map((b) => (
              <SelectItem key={b.id} value={String(b.id)} className="font-bold">
                {String(b.displayName || b.display_name || b.fullName || b.full_name || "")}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="h-11 px-4 rounded-xl bg-sunken border-line text-xs font-black min-w-[140px]">
            <SelectValue placeholder={t("toolbar.allStatuses")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all" className="font-bold">
              {t("toolbar.allStatuses")}
            </SelectItem>
            {Object.entries(statusMap).map(([key, val]) => (
              <SelectItem key={key} value={key} className="font-bold">
                <span className="flex items-center gap-2">
                  <span
                    className={cn("w-2 h-2 rounded-full shrink-0", val.dot)}
                  />
                  {t(val.label)}
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={range} onValueChange={setRange}>
          <SelectTrigger className="h-11 px-4 rounded-xl bg-sunken border-line text-xs font-black min-w-[130px]">
            <SelectValue placeholder={t("toolbar.period")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all" className="font-bold">
              {t("toolbar.rangeAll")}
            </SelectItem>
            <SelectItem value="morning" className="font-bold">
              {t("toolbar.rangeMorning")}
            </SelectItem>
            <SelectItem value="evening" className="font-bold">
              {t("toolbar.rangeEvening")}
            </SelectItem>
          </SelectContent>
        </Select>

        <Button
          variant="ghost"
          size="sm"
          onClick={onClearFilters}
          className="h-11 rounded-xl text-xs gap-1.5 text-content-secondary"
          disabled={!hasActiveFilters}
          aria-label={t("toolbar.clearFilters")}
        >
          <X size={14} /> {t("toolbar.clearFiltersShort")}
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-3 w-full xl:w-auto justify-between xl:justify-end">
        <div className="flex items-center gap-1.5 bg-sunken p-1.5 rounded-xl border border-line/60">
          {quickDates.map((q) => (
            <QuickDateChip
              key={q.label}
              label={q.label}
              date={q.date}
              selectedDate={selectedDate}
              setSelectedDate={setSelectedDate}
            />
          ))}
        </div>

        <div className="flex items-center gap-3 bg-sunken p-2 rounded-xl border border-line shadow-sm">
          <button
            onClick={() => setSelectedDate(shiftDate(selectedDate, -1))}
            className="h-9 w-9 flex items-center justify-center hover:bg-raised rounded-lg transition-all group border border-transparent hover:border-line"
            aria-label={t("toolbar.prevDay")}
            title={t("toolbar.prevDayTitle")}
          >
            <ChevronRight
              size={18}
              className="text-content-secondary group-hover:text-accent"
            />
          </button>
          <input
            type="date"
            className="bg-transparent border-none text-sm font-black focus:ring-0 p-0 text-center w-32 cursor-pointer text-accent"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            aria-label={t("toolbar.pickDate")}
          />
          <button
            onClick={() => setSelectedDate(shiftDate(selectedDate, 1))}
            className="h-9 w-9 flex items-center justify-center hover:bg-raised rounded-lg transition-all group border border-transparent hover:border-line"
            aria-label={t("toolbar.nextDay")}
            title={t("toolbar.nextDayTitle")}
          >
            <ChevronLeft
              size={18}
              className="text-content-secondary group-hover:text-accent"
            />
          </button>
        </div>

        <div className="flex items-center bg-sunken p-1 rounded-xl border border-line gap-1 shadow-sm">
          {viewButtons.map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              onClick={() => setViewMode(key)}
              className={cn(
                "flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-label-sm font-black transition-all",
                viewMode === key
                  ? "bg-accent text-white shadow-lg"
                  : "text-content-secondary hover:text-accent hover:bg-white",
              )}
              aria-pressed={viewMode === key}
              aria-label={t("toolbar.viewMode", { label })}
              aria-keyshortcuts={
                key === "day" ? "d" : key === "week" ? "w" : "v"
              }
              title={key === "day" ? t("toolbar.viewDayTitle") : undefined}
            >
              <Icon size={14} />
              <span className="hidden md:inline">{label}</span>
            </button>
          ))}
        </div>

        <div
          className={cn(
            "flex items-center gap-2 px-3 h-11 rounded-xl border text-label-sm font-black transition-all",
            live
              ? "bg-success-bg border-success-line text-success"
              : "bg-danger-bg border-danger-line text-danger",
          )}
          title={
            live
              ? t("toolbar.liveConnectedTitle")
              : t("toolbar.liveDisconnectedTitle")
          }
        >
          {live ? (
            <Wifi size={14} className="animate-pulse" />
          ) : (
            <WifiOff size={14} />
          )}
          {live ? t("toolbar.liveConnected") : t("toolbar.liveDisconnected")}
          <span className="hidden sm:inline-flex">
            <LiveUpdatedBadge updatedAt={lastUpdated} />
          </span>
          <button
            onClick={onRefresh}
            className="p-1 rounded-md hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
            aria-label={t("toolbar.refresh")}
            title={t("toolbar.refreshTitle")}
          >
            <RefreshCcw size={13} />
          </button>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={onToggleSidebar}
          className={cn(
            "h-11 w-11 rounded-xl p-0",
            sidebarOpen && "border-accent/50 text-accent",
          )}
          aria-label={t("toolbar.toggleSidebarAria")}
          aria-pressed={sidebarOpen}
          title={t("toolbar.toggleSidebarTitle")}
        >
          <PanelRight size={16} />
        </Button>

        {savedViews}

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="outline"
              size="sm"
              className="h-11 rounded-xl gap-2 px-4"
            >
              <FileDown size={15} />{" "}
              <span className="hidden sm:inline text-xs">{t("toolbar.export")}</span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuLabel>{t("toolbar.exportLabel")}</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => onExport("pdf")}>
              {t("toolbar.pdf")}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => onExport("csv")}>
              {t("toolbar.csv")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </motion.div>
  );
};

export default Toolbar;
