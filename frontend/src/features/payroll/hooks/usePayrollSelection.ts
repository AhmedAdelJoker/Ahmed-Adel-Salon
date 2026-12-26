import { useMemo } from "react";

import type { PayrollRecord } from "@/types/payroll";
import { toNumber } from "./payrollMath";

export function usePayrollSelection(
  rawRows: PayrollRecord[],
  selectedIds: Set<string>,
  setSelectedIds: React.Dispatch<React.SetStateAction<Set<string>>>,
) {
  const selectableRows = useMemo(
    () => rawRows.filter((r) => r.status !== "paid" && r.status !== "cancelled"),
    [rawRows],
  );
  const allSelected =
    selectableRows.length > 0 && selectableRows.every((r) => selectedIds.has(String(r.id)));

  const selectedRows = useMemo(
    () => rawRows.filter((r) => selectedIds.has(String(r.id))),
    [rawRows, selectedIds],
  );
  const selectedTotal = useMemo(
    () => selectedRows.reduce((sum, row) => sum + toNumber(row.net_salary), 0),
    [selectedRows],
  );

  const toggleSelect = (id: string | number) => {
    const sid = String(id);
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(sid)) next.delete(sid);
      else next.add(sid);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (allSelected) setSelectedIds(new Set());
    else setSelectedIds(new Set(selectableRows.map((r) => String(r.id))));
  };
  const clearSelection = () => setSelectedIds(new Set());
  return {
    selectableRows,
    selectedRows,
    selectedTotal,
    allSelected,
    toggleSelect,
    toggleSelectAll,
    clearSelection,
  };
}
