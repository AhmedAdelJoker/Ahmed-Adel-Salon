import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import toast from "react-hot-toast";
import payrollService from "@/services/payrollService";
import { adaptList } from "@/services/apiAdapter";
import { getApiErrorMessage } from "@/lib/core/utils";
import { toNumber } from "@/features/payroll/hooks/usePayroll";

import type { Period, SalaryDischarge } from "@/types/payroll";

export function monthDays(year: number, month: number) {
  return new Date(year, month, 0).getDate();
}

export function monthEndPassed(year: number, month: number) {
  const end = new Date(year, month - 1, monthDays(year, month));
  return new Date() >= end;
}

/**
 * The discharge sheets of the selected period.
 *
 * The panel used to own a period of its own, so the month its picker showed
 * and the month the payroll table showed could be two different months. The
 * period now comes from the page: one selection, one period, one set of
 * figures.
 */
export function usePayrollDischarge(
  period: Period,
  setPeriod: React.Dispatch<React.SetStateAction<Period>>,
) {
  const { t } = useTranslation("owner");
  const [discharges, setDischarges] = useState<SalaryDischarge[]>([]);
  const [building, setBuilding] = useState(false);
  const [approvingId, setApprovingId] = useState<number | null>(null);
  const [payingId, setPayingId] = useState<number | null>(null);
  const [cancellingId, setCancellingId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);

  const fetchDischarges = useCallback(
    async (isRefresh = false) => {
      try {
        if (isRefresh) setLoading(true);
        const response = await payrollService.discharges({ month: period.month, year: period.year });
        setDischarges(adaptList<SalaryDischarge>(response));
      } catch (err) {
        toast.error(getApiErrorMessage(err) || t("payroll.loadFailed"));
      } finally {
        setLoading(false);
      }
    },
    [period.month, period.year, t],
  );

  useEffect(() => {
    void fetchDischarges(false);
  }, [fetchDischarges]);

  const monthSheets = useMemo(
    () => discharges.filter((d) => d.month === period.month && d.year === period.year),
    [discharges, period.month, period.year],
  );

  const buildSheet = async () => {
    try {
      setBuilding(true);
      await toast.promise(payrollService.createDischarge({ month: period.month, year: period.year }), {
        loading: t("payroll.dischargeBuilding"),
        success: t("payroll.dischargeBuilt"),
        error: (err) => getApiErrorMessage(err) || t("payroll.dischargeBuildFailed"),
      });
      await fetchDischarges(true);
    } finally {
      setBuilding(false);
    }
  };

  const approveSheet = async (discharge: SalaryDischarge) => {
    setApprovingId(discharge.id);
    try {
      await toast.promise(payrollService.approveDischarge(discharge.id), {
        loading: t("payroll.dischargeApproving"),
        success: t("payroll.dischargeApproved"),
        error: (err) => getApiErrorMessage(err) || t("payroll.dischargeApproveFailed"),
      });
      await fetchDischarges(true);
    } finally {
      setApprovingId(null);
    }
  };

  // One key per discharge pay attempt; kept across a failed submit so a retry
  // replays/retries safely, rotated after success or when switching sheets.
  const payKeyRef = useRef<{ id: number; key: string } | null>(null);
  const paySheet = async (discharge: SalaryDischarge) => {
    setPayingId(discharge.id);
    if (payKeyRef.current?.id !== discharge.id) {
      payKeyRef.current = {
        id: discharge.id,
        key: typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `discharge-pay-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
      };
    }
    try {
      const result = await payrollService.payDischarge(discharge.id, payKeyRef.current.key);
      toast.success(t("payroll.dischargePaid", { count: toNumber(result?.paid_count) }));
      payKeyRef.current = null;
      await fetchDischarges(true);
    } catch (err) {
      toast.error(getApiErrorMessage(err) || t("payroll.dischargePayFailed"));
    } finally {
      setPayingId(null);
    }
  };

  const cancelSheet = async (discharge: SalaryDischarge) => {
    setCancellingId(discharge.id);
    try {
      await toast.promise(payrollService.cancelDischarge(discharge.id), {
        loading: t("payroll.dischargeCancelling"),
        success: t("payroll.dischargeCancelled"),
        error: (err) => getApiErrorMessage(err) || t("payroll.dischargeCancelFailed"),
      });
      await fetchDischarges(true);
    } finally {
      setCancellingId(null);
    }
  };

  return {
    period,
    setPeriod,
    discharges,
    monthSheets,
    loading,
    building,
    approvingId,
    payingId,
    cancellingId,
    buildSheet,
    approveSheet,
    paySheet,
    cancelSheet,
    refresh: fetchDischarges,
  };
}
