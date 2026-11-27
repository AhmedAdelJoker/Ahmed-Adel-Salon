import {
  Plus,
  Minus,
  Settings,
  Layers,
  Search,
  X,
  RotateCcw,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/core/utils";

export type ArchiveTypeValue = "all" | "add" | "remove" | "adjust";
export type ArchivePreset = "today" | "week" | "month" | "lastMonth" | null;

interface ArchiveFiltersProps {
  filterType: ArchiveTypeValue;
  onTypeChange: (type: ArchiveTypeValue) => void;
  counts: { all: number; add: number; remove: number; adjust: number };
  searchTerm: string;
  onSearchChange: (value: string) => void;
  fromDate: string;
  toDate: string;
  onFromDate: (value: string) => void;
  onToDate: (value: string) => void;
  preset: ArchivePreset;
  onPreset: (preset: Exclude<ArchivePreset, null>) => void;
  onClear: () => void;
  hasFilters: boolean;
}

const TYPE_CHIPS: Array<{
  value: ArchiveTypeValue;
  icon: typeof Layers;
  labelKey: string;
}> = [
  { value: "all", icon: Layers, labelKey: "inventoryArchive.allTypes" },
  { value: "add", icon: Plus, labelKey: "inventoryArchive.add" },
  { value: "remove", icon: Minus, labelKey: "inventoryArchive.remove" },
  { value: "adjust", icon: Settings, labelKey: "inventoryArchive.adjust" },
];

const PRESETS: Array<{ value: Exclude<ArchivePreset, null>; labelKey: string }> = [
  { value: "today", labelKey: "inventoryArchive.periodToday" },
  { value: "week", labelKey: "inventoryArchive.periodThisWeek" },
  { value: "month", labelKey: "inventoryArchive.periodThisMonth" },
  { value: "lastMonth", labelKey: "inventoryArchive.periodLastMonth" },
];

/**
 * The audit filter rail: type chips with the same counts the KPI strip shows,
 * the text search (product, note, or movement number), and one-tap date
 * presets. Everything on this rail writes into the same query on every
 * interaction -- no "apply" button to forget, no buffered state.
 */
export function ArchiveFilters({
  filterType,
  onTypeChange,
  counts,
  searchTerm,
  onSearchChange,
  fromDate,
  toDate,
  onFromDate,
  onToDate,
  preset,
  onPreset,
  onClear,
  hasFilters,
}: ArchiveFiltersProps) {
  const { t } = useTranslation("owner");

  return (
    <div className="flex flex-col gap-3">
      {/* Type chips with live counts */}
      <div
        role="group"
        aria-label={t("inventoryArchive.type")}
        className="flex flex-wrap items-center gap-2"
      >
        {TYPE_CHIPS.map(({ value, icon: Icon, labelKey }) => {
          const active = filterType === value;
          return (
            <button
              key={value}
              type="button"
              aria-pressed={active}
              onClick={() => onTypeChange(value)}
              className={cn(
                "inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-[11px] font-black transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40",
                active
                  ? "border-primary bg-primary text-primary-foreground shadow-soft"
                  : "border-line bg-raised text-content hover:border-primary/40 hover:text-primary",
              )}
            >
              <Icon size={13} strokeWidth={2.5} aria-hidden />
              {t(labelKey)}
              <span
                className={cn(
                  "rounded-full px-1.5 text-[9px] tabular-nums",
                  active ? "bg-white/20 text-white" : "bg-sunken text-content-secondary",
                )}
              >
                {counts[value]}
              </span>
            </button>
          );
        })}
      </div>

      {/* Search + date range + presets */}
      <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
        <div className="relative min-w-0 flex-1">
          <Search
            className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-content-secondary"
            size={15}
          />
          <Input
            value={searchTerm}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={t("inventoryArchive.searchPlaceholder")}
            className="h-11 rounded-2xl border-line bg-raised ps-10 pe-10 text-sm font-medium"
            aria-label={t("inventoryArchive.searchPlaceholder")}
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => onSearchChange("")}
              className="absolute end-3 top-1/2 -translate-y-1/2 rounded-md p-1 text-content-secondary hover:bg-sunken hover:text-content"
              aria-label={t("inventory.clearSearch")}
            >
              <X size={14} />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Input
            type="date"
            value={fromDate}
            onChange={(e) => onFromDate(e.target.value)}
            className="h-11 w-36 rounded-2xl border-line text-xs"
            aria-label={t("inventoryArchive.fromDate")}
          />
          <Input
            type="date"
            value={toDate}
            onChange={(e) => onToDate(e.target.value)}
            className="h-11 w-36 rounded-2xl border-line text-xs"
            aria-label={t("inventoryArchive.toDate")}
          />
          {PRESETS.map(({ value, labelKey }) => (
            <button
              key={value}
              type="button"
              aria-pressed={preset === value}
              onClick={() => onPreset(value)}
              className={cn(
                "h-11 rounded-2xl border px-3 text-[11px] font-black transition-all",
                preset === value
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-line bg-raised text-content-secondary hover:text-content",
              )}
            >
              {t(labelKey)}
            </button>
          ))}
          {hasFilters && (
            <Button
              variant="ghost"
              size="sm"
              className="h-11 rounded-2xl px-3"
              onClick={onClear}
              title={t("inventoryArchive.clearFilters")}
              aria-label={t("inventoryArchive.clearFilters")}
            >
              <RotateCcw size={14} />
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

export default ArchiveFilters;
