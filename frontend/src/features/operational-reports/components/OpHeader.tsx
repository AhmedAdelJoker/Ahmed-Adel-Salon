import { AlertTriangle, Calendar, Check, RefreshCw as RefreshIcon, TrendingUp } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/core/utils";

import type { OpPresetId, OpRange, SourceFailures } from "@/features/operational-reports/types";

export interface OpHeaderProps {
  rangeLabel: string;
  compareLabel: string;
  lastUpdatedLabel: string;
  preset: OpPresetId;
  applyPreset: (id: OpPresetId) => void;
  range: OpRange;
  setFrom: (from: string) => void;
  setTo: (to: string) => void;
  autoRefresh: boolean;
  setAutoRefresh: (value: boolean) => void;
  refresh: () => void;
  onPrint: () => void;
  canPrint: boolean;
  disabledHint?: string;
  failures: SourceFailures;
  children?: React.ReactNode;
}

const QUICK_PRESETS: Array<{ id: OpPresetId; key: string }> = [
  { id: "today", key: "opRep.preset.shortToday" },
  { id: "week", key: "opRep.preset.shortWeek" },
  { id: "month", key: "opRep.preset.shortMonth" },
  { id: "quarter", key: "opRep.preset.shortQuarter" },
];

/**
 * The modern command bar. A global-scale dashboard gets a clean, tall header
 * with a status pulse and a single action cluster on the right — never a
 * wall of buttons.
 */
export function OpHeader({
  rangeLabel,
  compareLabel,
  lastUpdatedLabel,
  preset,
  applyPreset,
  range,
  setFrom,
  setTo,
  autoRefresh,
  setAutoRefresh,
  refresh,
  onPrint,
  canPrint,
  disabledHint,
  failures,
  children,
}: OpHeaderProps) {
  const { t } = useTranslation("owner");
  const anyFailure = failures.cash || failures.invoices || failures.appointments;

  return (
    <section className="pointer-events-auto space-y-4 rounded-2xl border border-line bg-raised p-4 shadow-soft print:border-line print:shadow-none sm:p-5" aria-label={t("opRep.header.title")}>
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between lg:gap-6">
        <div className="space-y-3">
          <div className="flex flex-wrap items-start gap-3">
            <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-line bg-sunken text-content-secondary">
              <TrendingUp size={20} aria-hidden="true" />
            </span>
            <div className="space-y-1">
              <h1 className="text-2xl font-black text-content sm:text-3xl lg:text-[34px]">{t("opRep.header.title")}</h1>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-bold text-content-secondary">
                <span
                  role="status"
                  aria-live="polite"
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11px] font-black",
                    anyFailure
                      ? "border-warning-soft bg-warning-bg text-warning-content"
                      : "border-success-soft bg-success-bg text-success-content",
                  )}
                >
                  {anyFailure ? <AlertTriangle size={12} aria-hidden="true" /> : <Check size={12} aria-hidden="true" />}
                  {anyFailure ? t("opRep.header.statusFailed") : t("opRep.header.statusOk")}
                </span>
                <span aria-hidden="true">•</span>
                <span className="inline-flex items-center gap-1 text-[11px] font-black">
                  <Calendar size={12} aria-hidden="true" />
                  {rangeLabel}
                </span>
                <span aria-hidden="true">•</span>
                <span>{t("opRep.header.comparedTo", { range: compareLabel })}</span>
                <span aria-hidden="true">•</span>
                <span>{lastUpdatedLabel}</span>
              </div>
            </div>
          </div>

          <div className="grid w-full grid-cols-4 items-center gap-1 rounded-2xl border border-line bg-sunken/40 p-1.5 sm:flex sm:w-auto">
            {QUICK_PRESETS.map((option) => (
              <button
                key={option.id}
                type="button"
                onClick={() => applyPreset(option.id)}
                aria-pressed={preset === option.id}
                className={cn(
                  "h-10 rounded-xl px-2 text-[11px] font-black transition-all sm:px-5",
                  preset === option.id
                    ? "bg-accent text-white shadow-md shadow-accent/20"
                    : "text-content-secondary hover:bg-raised hover:text-content",
                )}
              >
                {t(option.key)}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 lg:justify-end">
          <div className="flex w-full flex-wrap items-center gap-2 rounded-2xl border border-line bg-sunken/40 p-1.5 sm:w-auto">
            <label className="flex items-center gap-2 px-3 text-[11px] font-black text-content-secondary">
              <Switch checked={autoRefresh} onCheckedChange={setAutoRefresh} aria-label={t("opRep.filters.autoSwitch")} />
              {t("opRep.filters.auto")}
            </label>
            <div className="flex w-full flex-1 items-center gap-2 rounded-xl border border-line bg-raised px-2 py-1.5 sm:w-auto sm:flex-none">
              <label className="flex min-w-0 flex-1 items-center gap-1.5 px-1 text-[11px] font-bold text-content-secondary sm:flex-none">
                {t("opRep.filters.from")}
                <input
                  type="date"
                  value={range.from}
                  max={range.to}
                  onChange={(event) => setFrom(event.target.value)}
                  aria-label={t("opRep.filters.from")}
                  className="h-8 min-w-0 flex-1 rounded-lg bg-transparent text-xs font-bold tabular-nums text-content outline-none sm:w-32 sm:flex-none"
                />
              </label>
              <label className="flex min-w-0 flex-1 items-center gap-1.5 px-1 text-[11px] font-bold text-content-secondary sm:flex-none">
                {t("opRep.filters.to")}
                <input
                  type="date"
                  value={range.to}
                  min={range.from}
                  onChange={(event) => setTo(event.target.value)}
                  aria-label={t("opRep.filters.to")}
                  className="h-8 min-w-0 flex-1 rounded-lg bg-transparent text-xs font-bold tabular-nums text-content outline-none sm:w-32 sm:flex-none"
                />
              </label>
            </div>
          </div>

          <Button
            onClick={refresh}
            variant="outline"
            size="sm"
            className="h-10 gap-2 rounded-2xl border-line px-4 text-[11px] font-black hover:border-accent/40 hover:bg-sunken/40"
          >
            <RefreshIcon size={14} aria-hidden="true" />
            {t("opRep.filters.refresh")}
          </Button>
          <Button
            onClick={onPrint}
            variant="outline"
            size="sm"
            disabled={!canPrint}
            title={canPrint ? undefined : disabledHint}
            className="h-10 gap-2 rounded-2xl border-line px-4 text-[11px] font-black hover:border-accent/40 hover:bg-sunken/40 disabled:opacity-50"
          >
            {t("opRep.filters.print")}
          </Button>
          {children}
        </div>
      </div>
    </section>
  );
}
