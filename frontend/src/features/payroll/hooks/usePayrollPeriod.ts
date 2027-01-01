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
  // `periodSynced` now derives in usePayrollData from the applied query
  // bundle (React Query placeholder data carries the previous period until
  // the new key resolves) — the picker and the data are still one thing.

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
    applyPreset,
    isCurrentPreset,
    periodLabel,
    prevLabel,
  };
}
