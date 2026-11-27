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
                "h-9 rounded-xl px-4 text-label-sm font-semibold transition-colors duration-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                preset === p.id
                  ? "bg-accent text-on-accent shadow-sm"
                  : "bg-sunken/70 text-content-secondary hover:bg-sunken hover:text-content"
              )}
            >
              {t(p.label)}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-1 items-center gap-1 rounded-xl border border-line bg-sunken/40 p-1 xl:flex-none">
            <label className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 transition-colors hover:bg-raised/60">
              <Calendar size={14} className="shrink-0 text-content-tertiary" aria-hidden />
              <span className="sr-only">{t("finFeat.filter.from")}</span>
              <input
                type="date"
                value={fromDate}
                max={toDate}
                onChange={(e) => setFromDate(e.target.value)}
                aria-label={t("finFeat.filter.from")}
                className="h-7 w-[8.5rem] bg-transparent text-label-sm font-semibold tabular-nums text-content outline-none"
              />
            </label>
            <span className="h-5 w-px bg-line" aria-hidden="true" />
            <label className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 transition-colors hover:bg-raised/60">
              <Calendar size={14} className="shrink-0 text-content-tertiary" aria-hidden />
              <span className="sr-only">{t("finFeat.filter.to")}</span>
              <input
                type="date"
                value={toDate}
                min={fromDate}
                onChange={(e) => setToDate(e.target.value)}
                aria-label={t("finFeat.filter.to")}
                className="h-7 w-[8.5rem] bg-transparent text-label-sm font-semibold tabular-nums text-content outline-none"
              />
            </label>
          </div>

          <label className="flex h-10 cursor-pointer select-none items-center gap-2.5 rounded-xl border border-line bg-sunken/40 px-3 text-label-sm font-semibold text-content-secondary">
            <Switch checked={autoRefresh} onCheckedChange={setAutoRefresh} aria-label={t("finFeat.filter.autoSwitch")} />
            {t("finFeat.filter.auto")}
          </label>
        </div>
      </div>
    </div>
  );
}
