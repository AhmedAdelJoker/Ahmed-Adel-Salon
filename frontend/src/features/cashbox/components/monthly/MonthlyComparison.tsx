import { AlertTriangle, ShieldCheck } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn, formatMoneyExact } from "@/lib/core/utils";
import type { CashboxMonthReport } from "@/types/cashbox";

import { ComparisonGrid } from "./MonthlyFigures";
import type { Translator } from "./types";

interface MonthlyFigures {
  opening: number;
  in: number;
  out: number;
  remaining: number;
  count: number;
}

/**
 * The live-vs-approved comparison card.
 *
 * The "lift the approved sheet" toggle is owned by the parent so it survives
 * a month switch (the card unmounts while the next month loads, and an
 * in-card state would reset to its default on every switch); the variance
 * warning travels with the figures it explains.
 */
export function MonthlyComparison({
  official,
  live,
  approved,
  report,
  sheetLifted,
  onToggleSheet,
  t,
}: {
  official: CashboxMonthReport["closure"];
  live: MonthlyFigures;
  approved: MonthlyFigures;
  report: CashboxMonthReport;
  sheetLifted: boolean;
  onToggleSheet: () => void;
  t: Translator;
}) {
  return (
    <div className="min-w-0 rounded-xl border border-line bg-sunken/20 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-body-sm font-black text-content">{t("cashbox.approvedVsLive")}</h3>
          <p className="mt-0.5 text-[11px] font-bold text-content-secondary">{t("cashbox.sheetLiftHint")}</p>
        </div>
        {official ? (
          <Button
            type="button"
            variant={sheetLifted ? "secondary" : "outline"}
            size="sm"
            className="h-8 rounded-lg px-2.5 text-[11px] font-bold"
            onClick={onToggleSheet}
            aria-pressed={sheetLifted}
          >
            <ShieldCheck size={12} aria-hidden className="me-1" />
            {t("cashbox.compareApproved")}
          </Button>
        ) : null}
      </div>

      <div className={cn("relative mt-4 min-h-[12rem]", official && sheetLifted && "pb-28 sm:pb-0")}>
        <ComparisonGrid label={t("cashbox.liveFigures")} values={live} t={t} muted={Boolean(official && sheetLifted)} />
        {official && sheetLifted ? (
          <div className="cb-sheet absolute inset-x-2 top-2 rounded-xl p-3 sm:inset-x-3 sm:top-3">
            <div className="relative">
              <div className="mb-2 flex items-center gap-2 text-[11px] font-black uppercase tracking-[0.14em] text-content-accent">
                <ShieldCheck size={12} aria-hidden />
                {t("cashbox.approvedFigures")}
              </div>
              <ComparisonGrid label={t("cashbox.approvedFigures")} values={approved} t={t} compact />
            </div>
          </div>
        ) : null}
      </div>

      {report.has_variance ? (
        <div className={cn("mt-4 flex items-start gap-2 rounded-xl border border-warning-line p-3 text-warning-content", "cb-variance")}>
          <AlertTriangle size={14} aria-hidden className="mt-0.5 shrink-0" />
          <div className="min-w-0 text-body-xs font-bold leading-relaxed">
            <p className="font-black">{t("cashbox.monthlyVarianceTitle")}</p>
            <p className="mt-0.5 text-warning-content/90">{t("cashbox.monthlyVarianceHint")}</p>
            <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 font-mono tabular-nums" dir="ltr">
              {report.variance?.total_in ? <span>{t("cashbox.varianceIn")} {formatMoneyExact(report.variance.total_in)}</span> : null}
              {report.variance?.total_out ? <span>{t("cashbox.varianceOut")} {formatMoneyExact(report.variance.total_out)}</span> : null}
              {report.variance?.closing_balance ? <span>{t("cashbox.varianceClosing")} {formatMoneyExact(report.variance.closing_balance)}</span> : null}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
