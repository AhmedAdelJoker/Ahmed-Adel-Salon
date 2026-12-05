import { useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";

import type { Period } from "@/types/payroll";
import { prevPeriodOf } from "./payrollMath";

/** Parses `?period=YYYY-MM` (the payroll URL state) or returns null. */
export function parsePeriodParam(raw: string | null): Period | null {
  if (!raw) return null;
  const match = raw.match(/^(\d{4})-(\d{1,2})$/);
  if (!match) return null;
  const month = Number(match[2]);
  if (month < 1 || month > 12) return null;
  return { month, year: Number(match[1]) };
}

export function usePayrollPeriod() {
  const { t, i18n } = useTranslation("owner");
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const employeeIdFilter = searchParams.get("employeeId");
  const employeeNameFilter = searchParams.get("employeeName") || "";

  const [period, setPeriod] = useState<Period>(
    () =>
      parsePeriodParam(searchParams.get("period")) ?? {
        month: new Date().getMonth() + 1,
        year: new Date().getFullYear(),
      },
  );
  /**
   * The period the figures on screen belong to.
   *
   * The picker and the data are one thing: while the selected period and this
   * one differ, the screen shows a loading state instead of the previous
   * period's figures under the new period's name.
   */
  const [dataPeriod, setDataPeriod] = useState<Period | null>(null);

  /**
   * True when the figures on screen belong to the selected period.
   *
   * While it is false the screen shows a loading state: the previous period's
   * numbers under the new period's name are worse than no numbers at all.
   */
  const periodSynced = dataPeriod?.month === period.month && dataPeriod?.year === period.year;

  const applyPreset = (preset: "current" | "prev") => {
    const now = new Date();
    setPeriod(
      preset === "current"
        ? { month: now.getMonth() + 1, year: now.getFullYear() }
        : prevPeriodOf({ month: now.getMonth() + 1, year: now.getFullYear() }),
    );
  };

  const isCurrentPreset = useMemo(() => {
    const now = new Date();
    return period.month === now.getMonth() + 1 && period.year === now.getFullYear();
  }, [period]);

  const periodLabel = useMemo(
    () => `${t(`payroll.months.m${period.month}`)} ${period.year}`,
    [period, i18n.language, t],
  );

  const prevLabel = useMemo(() => {
    const previous = prevPeriodOf(period);
    return `${t(`payroll.months.m${previous.month}`)} ${previous.year}`;
  }, [period, i18n.language, t]);
  return {
    navigate,
    employeeIdFilter,
    employeeNameFilter,
    period,
    setPeriod,
    setDataPeriod,
    periodSynced,
    applyPreset,
    isCurrentPreset,
    periodLabel,
    prevLabel,
  };
}
