import { Calendar, Target } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatCurrency } from "@/lib/core/utils";
import { useTranslation } from "react-i18next";

export interface MonthlyTargetProgressProps {
  /** null = owner never set a target: render the explicit unset state. */
  monthlyTarget: number | null;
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
  const progress = Math.min(100, Math.max(0, targetProgress));
  const unset = monthlyTarget === null || monthlyTarget <= 0;

  if (unset && !editingTarget) {
    return (
      <section className="rounded-2xl border border-dashed border-line bg-raised p-4 shadow-soft sm:p-5">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sunken text-content-tertiary" aria-hidden>
            <Target size={18} />
          </span>
          <h2 className="text-sm font-bold text-content">{t("finRep.target.title")}</h2>
        </div>
        <p className="mt-3 text-label-sm font-medium leading-relaxed text-content-secondary">
          {t("finRep.target.unsetHint")}
        </p>
        {canEditTarget && (
          <Button variant="outline" onClick={onEditTarget} className="mt-4 min-h-11 rounded-xl text-label-sm font-bold print:hidden">
            {t("finRep.target.unsetCta")}
          </Button>
        )}
      </section>
    );
  }

  return (
    <section className="rounded-2xl border border-line bg-raised p-4 shadow-soft sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-accent" aria-hidden>
            <Target size={18} />
          </span>
          <h2 className="text-sm font-bold text-content">{t("finRep.target.title")}</h2>
        </div>
        {!editingTarget && canEditTarget && (
          <button type="button" onClick={onEditTarget} className="inline-flex min-h-11 items-center rounded-xl border border-line bg-sunken/40 px-3 text-label-sm font-bold text-content-secondary transition-colors hover:border-accent/30 hover:text-accent print:hidden">
            {t("common.edit")}
          </button>
        )}
      </div>

      {disabledReason && (
        <p className="mt-4 rounded-xl border border-dashed border-line bg-sunken/50 px-3 py-2 text-label-sm font-medium leading-relaxed text-content-secondary">{disabledReason}</p>
      )}

      {editingTarget && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <input
            type="number"
            min={1}
            value={targetDraft}
            onChange={(event) => onTargetDraftChange(event.target.value)}
            className="h-11 min-w-0 flex-1 rounded-xl border border-line bg-sunken/40 px-3 text-sm font-bold tabular-nums text-content outline-none focus:border-accent focus:ring-2 focus:ring-accent/20"
            aria-label={t("finRep.target.aria")}
          />
          <Button onClick={onSaveTarget} loading={savingTarget} className="min-h-11 rounded-xl text-label-sm font-bold">{t("common.save")}</Button>
          <Button variant="ghost" onClick={onCancelEditTarget} className="min-h-11 rounded-xl text-label-sm font-bold">{t("common.cancel")}</Button>
        </div>
      )}

      <div className="mt-5 flex items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="break-words font-display text-xl font-bold tabular-nums text-content" dir="ltr">{formatCurrency(currentMonthRevenue)}</p>
          <p className="mt-1 text-label-sm font-medium text-content-secondary">
            {t("finRep.target.of", { target: formatCurrency(monthlyTarget ?? 0) })}
          </p>
        </div>
        <p className={`shrink-0 min-w-[5.5rem] text-end font-display text-3xl font-bold tabular-nums ${achieved ? "text-success" : "text-accent"}`} dir="ltr">
          {targetProgress.toFixed(1)}%
        </p>
      </div>

      <div
        className="mt-4 h-2.5 overflow-hidden rounded-full bg-sunken"
        role="progressbar"
        aria-label={t("finRep.target.aria")}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(progress)}
      >
        <div className={`h-full rounded-full transition-all duration-base ${achieved ? "bg-success" : "bg-accent"}`} style={{ width: `${progress}%` }} />
      </div>
      <p className={`mt-3 text-label-sm font-semibold leading-relaxed ${achieved ? "text-success-content" : "text-content-secondary"}`}>
        {achieved
          ? t("finRep.target.achieved", { pct: (targetProgress - 100).toFixed(1) })
          : t("finRep.target.remaining", { amount: formatCurrency(Math.max(0, (monthlyTarget ?? 0) - currentMonthRevenue)) })}
      </p>
      <div className="mt-4 flex items-center gap-2 border-t border-line pt-3 text-label-sm font-semibold text-content-tertiary">
        <Calendar size={13} aria-hidden />
        <span className="tabular-nums">{t("finRep.target.sinceUntil", { from: monthStart.slice(5).replace("-", "/"), to: toDate.slice(5).replace("-", "/") })}</span>
      </div>
    </section>
  );
}
