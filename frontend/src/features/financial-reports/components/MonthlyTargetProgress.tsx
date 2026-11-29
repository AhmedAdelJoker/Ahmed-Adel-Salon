import { Calendar, Target } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatCurrency } from "@/lib/core/utils";
import { useTranslation } from "react-i18next";

export interface MonthlyTargetProgressProps {
  monthlyTarget: number;
  currentMonthRevenue: number;
  targetProgress: number;
  monthStart: string;
  toDate: string;
  editingTarget: boolean;
  targetDraft: string;
  savingTarget: boolean;
  canEditTarget: boolean;
  disabledReason?: string | null;
  onTargetDraftChange: (value: string) => void;
  onEditTarget: () => void;
  onCancelEditTarget: () => void;
  onSaveTarget: () => void;
}

export function MonthlyTargetProgress({
  monthlyTarget,
  currentMonthRevenue,
  targetProgress,
  monthStart,
  toDate,
  editingTarget,
  targetDraft,
  savingTarget,
  canEditTarget,
  disabledReason = null,
  onTargetDraftChange,
  onEditTarget,
  onCancelEditTarget,
  onSaveTarget,
}: MonthlyTargetProgressProps) {
  const { t } = useTranslation("owner");
  const achieved = targetProgress >= 100;

  return (
    <section className="rounded-2xl border border-line/70 bg-raised p-4 sm:p-5 shadow-soft">
      {disabledReason && (
        <p className="mb-4 rounded-xl border border-dashed border-line bg-sunken/50 px-3 py-2 text-label-sm font-medium text-content-secondary">
          {disabledReason}
        </p>
      )}

      <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-accent/10 text-accent">
            <Target size={20} aria-hidden />
          </div>
          <div>
            <p className="text-label-sm font-bold text-content-tertiary">
              {t("finRep.target.title")}
            </p>
            {editingTarget ? (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <input
                  type="number"
                  min={1}
                  value={targetDraft}
                  onChange={(e) => onTargetDraftChange(e.target.value)}
                  className="h-9 w-36 rounded-xl border border-line bg-sunken/40 px-3 text-sm font-bold tabular-nums text-content outline-none focus:border-accent focus:ring-2 focus:ring-accent/20"
                  aria-label={t("finRep.target.aria")}
                />
                <Button size="sm" onClick={onSaveTarget} loading={savingTarget} className="h-9 rounded-xl text-label-sm font-bold">
                  {t("common.save")}
                </Button>
                <Button size="sm" variant="ghost" onClick={onCancelEditTarget} className="h-9 rounded-xl text-label-sm font-bold">
                  {t("common.cancel")}
                </Button>
              </div>
            ) : (
              <div className="mt-1 flex items-center gap-2">
                <p className="font-display text-xl font-bold tabular-nums text-content">{formatCurrency(monthlyTarget)}</p>
                {canEditTarget && (
                  <button
                    type="button"
                    onClick={onEditTarget}
                    className="rounded-lg border border-line bg-sunken/40 px-2.5 py-1 text-label-sm font-bold text-content-secondary hover:text-accent hover:border-accent/30 transition-colors print:hidden"
                  >
                    {t("common.edit")}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="flex-1 lg:max-w-xl">
          <div className="flex items-center justify-between gap-3 mb-2">
            <span className="text-sm font-bold tabular-nums text-content">
              {formatCurrency(currentMonthRevenue)} <span className="text-content-tertiary">/</span> {formatCurrency(monthlyTarget)}
            </span>
            <span className={achieved ? "text-sm font-bold tabular-nums text-success" : "text-sm font-bold tabular-nums text-accent"}>
              {targetProgress.toFixed(1)}%
            </span>
          </div>
          <div className="h-2.5 overflow-hidden rounded-full bg-sunken">
            <div
              className={achieved ? "h-full rounded-full bg-success transition-all duration-base" : "h-full rounded-full bg-accent transition-all duration-base"}
              style={{ width: `${Math.min(100, Math.max(0, targetProgress))}%` }}
            />
          </div>
          <p className="mt-2 text-label-sm font-medium text-content-secondary">
            {achieved
              ? t("finRep.target.achieved", { pct: (targetProgress - 100).toFixed(1) })
              : t("finRep.target.remaining", { amount: formatCurrency(Math.max(0, monthlyTarget - currentMonthRevenue)) })}
          </p>
        </div>

        <div className="flex items-center gap-2 text-label-sm font-semibold text-content-tertiary shrink-0">
          <Calendar size={13} aria-hidden />
          <span className="tabular-nums">{t("finRep.target.sinceUntil", { from: monthStart.slice(5).replace("-", "/"), to: toDate.slice(5).replace("-", "/") })}</span>
        </div>
      </div>
    </section>
  );
}