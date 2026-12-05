import { Calendar, SlidersHorizontal } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/core/utils";
import { PRESETS } from "@/features/financial-reports/constants";
import { useTranslation } from "react-i18next";
import type { PresetId } from "@/features/financial-reports/constants";
import type { FinancialsState } from "@/types/reports";

export interface FilterBarProps {
  fromDate: string;
  toDate: string;
  preset: PresetId;
  lastUpdated: Date;
  prevRange: FinancialsState["prevRange"];
  autoRefresh: boolean;
  setFromDate: (v: string) => void;
  setToDate: (v: string) => void;
  setAutoRefresh: (v: boolean) => void;
  applyPreset: (id: PresetId) => void;
}

export function FilterBar({
  fromDate,
  toDate,
  preset,
  autoRefresh,
  setFromDate,
  setToDate,
  setAutoRefresh,
  applyPreset,
}: FilterBarProps) {
  const { t } = useTranslation("owner");

  return (
    <div className="rounded-2xl border border-line bg-raised/90 p-3 shadow-soft print:hidden sm:p-4">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t("finFeat.filter.quickRanges")}>
          <span className="hidden items-center gap-1.5 pe-2 text-label-sm font-medium text-content-tertiary sm:inline-flex">
            <SlidersHorizontal size={13} aria-hidden />
            {t("finFeat.filter.quickRanges")}
          </span>
          {PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => applyPreset(p.id)}
              aria-pressed={preset === p.id}
              className={cn(
                "min-h-11 rounded-xl px-4 text-label-sm font-semibold transition-colors duration-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                preset === p.id
                  ? "bg-accent text-primary-foreground shadow-sm"
                  : "bg-sunken/70 text-content-secondary hover:bg-sunken hover:text-content"
              )}
            >
              {t(p.label)}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="grid w-full min-w-0 grid-cols-2 gap-1 rounded-xl border border-line bg-sunken/40 p-1 sm:w-auto sm:grid-cols-[minmax(8.5rem,1fr)_1px_minmax(8.5rem,1fr)]">
            <label className="flex min-w-0 items-center gap-1 rounded-lg px-1 transition-colors hover:bg-raised/60 sm:gap-2 sm:px-2">
              <Calendar size={14} className="hidden shrink-0 text-content-tertiary sm:block" aria-hidden />
              <span className="sr-only">{t("finFeat.filter.from")}</span>
              <input
                type="date"
                value={fromDate}
                max={toDate}
                onChange={(e) => setFromDate(e.target.value)}
                aria-label={t("finFeat.filter.from")}
                className="h-11 min-w-0 flex-1 bg-transparent text-label-sm font-semibold tabular-nums text-content outline-none"
              />
            </label>
            <span className="hidden h-5 self-center bg-line sm:block" aria-hidden="true" />
            <label className="flex min-w-0 items-center gap-1 rounded-lg px-1 transition-colors hover:bg-raised/60 sm:gap-2 sm:px-2">
              <Calendar size={14} className="hidden shrink-0 text-content-tertiary sm:block" aria-hidden />
              <span className="sr-only">{t("finFeat.filter.to")}</span>
              <input
                type="date"
                value={toDate}
                min={fromDate}
                onChange={(e) => setToDate(e.target.value)}
                aria-label={t("finFeat.filter.to")}
                className="h-11 min-w-0 flex-1 bg-transparent text-label-sm font-semibold tabular-nums text-content outline-none"
              />
            </label>
          </div>

          <label className="flex min-h-11 w-full cursor-pointer select-none items-center gap-2.5 rounded-xl border border-line bg-sunken/40 px-3 text-label-sm font-semibold text-content-secondary sm:w-auto">
            <Switch checked={autoRefresh} onCheckedChange={setAutoRefresh} aria-label={t("finFeat.filter.autoSwitch")} />
            {t("finFeat.filter.auto")}
          </label>
        </div>
      </div>
    </div>
  );
}
