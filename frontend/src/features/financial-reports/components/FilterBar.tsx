import { Calendar, SlidersHorizontal } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/core/utils";
import { PRESETS } from "@/features/financial-reports/constants";
import { useTranslation } from "react-i18next";
import type { PresetId } from "@/features/financial-reports/constants";

export type CompareMode = "prev" | "lastYear" | "none";

export interface FilterBarProps {
  fromDate: string;
  toDate: string;
  preset: PresetId;
  autoRefresh: boolean;
  compareMode: CompareMode;
  setFromDate: (v: string) => void;
  setToDate: (v: string) => void;
  setAutoRefresh: (v: boolean) => void;
  setCompareMode: (v: CompareMode) => void;
  applyPreset: (id: PresetId) => void;
}

export function FilterBar({
  fromDate,
  toDate,
  preset,
  autoRefresh,
  compareMode,
  setFromDate,
  setToDate,
  setAutoRefresh,
  setCompareMode,
  applyPreset,
}: FilterBarProps) {
  const { t } = useTranslation("owner");

  return (
    <div className="rounded-2xl border border-line bg-raised/90 p-2.5 shadow-soft print:hidden sm:p-3">
      <div className="flex flex-col gap-2.5 xl:flex-row xl:items-center xl:justify-between">
        <div
          className="flex items-center gap-1.5 overflow-x-auto pb-0.5 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          role="group"
          aria-label={t("finFeat.filter.quickRanges")}
        >
          <span className="hidden shrink-0 items-center gap-1.5 pe-1 text-label-sm font-medium text-content-tertiary sm:inline-flex">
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
                "min-h-10 shrink-0 whitespace-nowrap rounded-xl px-3.5 text-label-sm font-semibold transition-colors duration-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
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

          <label className="flex min-h-11 w-full items-center gap-2 rounded-xl border border-line bg-sunken/40 px-3 text-label-sm font-semibold text-content-secondary sm:w-auto">
            <span className="shrink-0">{t("finFeat.filter.compare")}</span>
            <select
              value={compareMode}
              onChange={(e) => setCompareMode(e.target.value as CompareMode)}
              aria-label={t("finFeat.filter.compare")}
              className="h-9 min-w-0 flex-1 rounded-lg bg-transparent text-label-sm font-bold text-content outline-none focus:ring-2 focus:ring-accent/30 sm:flex-none"
            >
              <option value="prev">{t("finFeat.filter.comparePrev")}</option>
              <option value="lastYear">{t("finFeat.filter.compareLastYear")}</option>
              <option value="none">{t("finFeat.filter.compareNone")}</option>
            </select>
          </label>
        </div>
      </div>
    </div>
  );
}
