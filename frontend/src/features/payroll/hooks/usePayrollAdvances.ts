import { useState } from "react";
import toast from "react-hot-toast";
import { useTranslation } from "react-i18next";

import salaryAdvanceService from "@/features/payroll/services/salaryAdvanceService";
import { getApiErrorMessage } from "@/lib/core/utils";
import { salonDayKey } from "@/lib/format/salonTime";
import { toNumber } from "./payrollMath";
import type { AdvanceData } from "@/types/payroll";

export function usePayrollAdvances({ invalidate }: { invalidate: () => void }) {
  const { t } = useTranslation("owner");
  const [isAdvanceModalOpen, setIsAdvanceModalOpen] = useState(false);
  const [isSavingAdvance, setIsSavingAdvance] = useState(false);
  const [advanceDeleteId, setAdvanceDeleteId] = useState<number | string | null>(null);
  const [deletingAdvance, setDeletingAdvance] = useState(false);
  const [advanceData, setAdvanceData] = useState<AdvanceData>({
    employee_id: "",
    amount: "",
    description: "",
    // The salon day, not the UTC day: `toISOString()` is a day behind for the
    // hours around midnight in Cairo.
    advance_date: salonDayKey(new Date()),
  });

  const handleCreateAdvance = async () => {
    if (!advanceData.employee_id || !advanceData.amount) {
      toast.error(t("payroll.advanceIncomplete"));
      return;
    }
    const amount = toNumber(advanceData.amount);
    if (amount <= 0) {
      toast.error(t("payroll.amountPositive"));
      return;
    }
    try {
      setIsSavingAdvance(true);
      await toast.promise(salaryAdvanceService.create({ ...advanceData, amount }), {
        loading: t("payroll.advanceLoading"),
        success: t("payroll.advanceSuccess"),
        error: (err) => getApiErrorMessage(err) || t("payroll.advanceError"),
      });
      setIsAdvanceModalOpen(false);
      setAdvanceData({
        employee_id: "",
        amount: "",
        description: "",
        advance_date: salonDayKey(new Date()),
      });
      invalidate();
    } finally {
      setIsSavingAdvance(false);
    }
  };

  const requestDeleteAdvance = (id: number | string) => setAdvanceDeleteId(id);

  const handleDeleteAdvance = async () => {
    if (!advanceDeleteId) return;
    try {
      setDeletingAdvance(true);
      await salaryAdvanceService.remove(advanceDeleteId);
      toast.success(t("payroll.deleteOk"));
      setAdvanceDeleteId(null);
      invalidate();
    } catch (err) {
      toast.error(getApiErrorMessage(err) || t("payroll.deleteFailed"));
    } finally {
      setDeletingAdvance(false);
    }
  };
  return {
    isAdvanceModalOpen,
    setIsAdvanceModalOpen,
    isSavingAdvance,
    advanceDeleteId,
    setAdvanceDeleteId,
    deletingAdvance,
    advanceData,
    setAdvanceData,
    handleCreateAdvance,
    requestDeleteAdvance,
    handleDeleteAdvance,
  };
}
