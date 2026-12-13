/**
 * Monthly revenue target: settings sync, editing, and pace maths.
 *
 * Extracted from the monolithic hook. `monthlyTarget === null` means the
 * owner never set one — the panel renders an explicit unset state instead
 * of judging pacing against an invented 500,000.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "react-hot-toast";
import { useTranslation } from "react-i18next";

import { businessSettingsService } from "@/services/businessSettingsService";
import { monthKeyOfDate, toISODate } from "@/features/financial-reports/hooks/financialRange";
import { safeNum } from "@/features/financial-reports/hooks/financialSummaryMapper";
import type { TrendPoint } from "@/types/reports";

export interface UseFinancialTargetArgs {
  dailyTrends: TrendPoint[];
  fromDate: string;
  toDate: string;
}

export function useFinancialTarget({ dailyTrends, fromDate, toDate }: UseFinancialTargetArgs) {
  const { t } = useTranslation("owner");

  const [monthlyTarget, setMonthlyTarget] = useState<number | null>(null);
  const [editingTarget, setEditingTarget] = useState(false);
  const [targetDraft, setTargetDraft] = useState("");
  const [savedTargetValue, setSavedTargetValue] = useState("");
  const [savingTarget, setSavingTarget] = useState(false);

  const editingTargetRef = useRef(false);
  useEffect(() => {
    editingTargetRef.current = editingTarget;
  }, [editingTarget]);

  /**
   * Fold a business-settings payload into target state. Keeps the exact
   * decimal string from the server (regression-tested precision) and
   * never overwrites an in-progress edit with an unset refresh.
   */
  const applySettingsTarget = useCallback((settings: Record<string, unknown> | null) => {
    const targetValue = settings?.monthlyRevenueTarget ?? settings?.monthly_revenue_target;
    const target = safeNum(targetValue);
    if (target > 0) {
      const exactTarget = String(targetValue);
      setMonthlyTarget(target);
      setTargetDraft(exactTarget);
      setSavedTargetValue(exactTarget);
    } else {
      setMonthlyTarget(null);
      setSavedTargetValue("");
      setTargetDraft((draft) => (editingTargetRef.current ? draft : ""));
    }
  }, []);

  /* -------------------------- pace maths ---------------------------------- */
  const monthStart = useMemo(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`;
  }, []);
  const isCurrentMonth = fromDate <= monthStart && toDate >= monthStart;

  // Current-month revenue comes from the server's daily series, not from a
  // second client-side sum over raw invoices.
  const currentMonthRevenue = useMemo(() => {
    if (!isCurrentMonth) return 0;
    const currentKey = monthKeyOfDate(toISODate(new Date()));
    return dailyTrends.reduce(
      (sum, point) => sum + (point.date.startsWith(currentKey) ? safeNum(point.rev) : 0),
      0,
    );
  }, [isCurrentMonth, dailyTrends]);

  const targetProgress =
    monthlyTarget !== null && monthlyTarget > 0
      ? Math.min(100, (currentMonthRevenue / monthlyTarget) * 100)
      : 0;

  /* -------------------------- editing ------------------------------------- */
  const handleSaveTarget = useCallback(async () => {
    const value = Number(targetDraft);
    if (!Number.isFinite(value) || value <= 0) {
      toast.error(t("finFeat.toast.targetInvalid"));
      return;
    }
    setSavingTarget(true);
    try {
      const updated = await businessSettingsService.updateFinancial({ monthlyRevenueTarget: value });
      const updatedTarget =
        (updated as Record<string, unknown>)?.monthlyRevenueTarget ??
        (updated as Record<string, unknown>)?.monthly_revenue_target ??
        targetDraft;
      const next = safeNum(updatedTarget);
      const exactTarget = String(next > 0 ? updatedTarget : targetDraft);
      setMonthlyTarget(next > 0 ? next : value);
      setTargetDraft(exactTarget);
      setSavedTargetValue(exactTarget);
      setEditingTarget(false);
      toast.success(t("finFeat.toast.targetSaved"));
    } catch {
      toast.error(t("finFeat.toast.targetSaveFailed"));
    } finally {
      setSavingTarget(false);
    }
  }, [targetDraft, t]);

  const handleCancelTarget = useCallback(() => {
    setTargetDraft(savedTargetValue);
    setEditingTarget(false);
  }, [savedTargetValue]);

  return {
    monthlyTarget,
    editingTarget,
    setEditingTarget,
    targetDraft,
    setTargetDraft,
    savingTarget,
    monthStart,
    isCurrentMonth,
    currentMonthRevenue,
    targetProgress,
    applySettingsTarget,
    handleSaveTarget,
    handleCancelTarget,
  };
}
