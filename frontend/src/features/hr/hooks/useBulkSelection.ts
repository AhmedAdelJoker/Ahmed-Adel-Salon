import { useCallback, useEffect, useMemo, useState } from "react";
import type { EmployeeRecord } from "@/types/employee";

/**
 * Multi-selection for roster bulk actions (archive/export), shared by the
 * table and card views.
 *
 * Selection is a map of id → row snapshot, not just ids: paging away and
 * back must not lose who was picked, and the bulk bar needs names/counts
 * even for rows no longer on screen. The parent clears it by changing
 * `selectionResetKey` — on filter/page change or after a bulk operation has
 * been applied to the freshly refetched roster — so a stale selection can
 * never outlive the view it was made in.
 */
export function useBulkSelection(selectionResetKey?: string | number) {
  const [selected, setSelected] = useState<Record<string, EmployeeRecord>>({});

  useEffect(() => {
    setSelected({});
  }, [selectionResetKey]);

  const selectedList = useMemo(() => Object.values(selected), [selected]);

  const isSelected = useCallback(
    (id: string | number | undefined | null) => id != null && !!selected[String(id)],
    [selected],
  );

  const toggleOne = useCallback((emp: EmployeeRecord) => {
    if (emp.id == null) return;
    const key = String(emp.id);
    setSelected((prev) => {
      const next = { ...prev };
      if (next[key]) delete next[key];
      else next[key] = emp;
      return next;
    });
  }, []);

  const selectMany = useCallback((emps: EmployeeRecord[]) => {
    setSelected((prev) => {
      const next = { ...prev };
      emps.forEach((e) => {
        if (e.id != null) next[String(e.id)] = e;
      });
      return next;
    });
  }, []);

  const deselectMany = useCallback((emps: EmployeeRecord[]) => {
    setSelected((prev) => {
      const next = { ...prev };
      emps.forEach((e) => {
        if (e.id != null) delete next[String(e.id)];
      });
      return next;
    });
  }, []);

  const clear = useCallback(() => setSelected({}), []);

  return { selected, selectedList, isSelected, toggleOne, selectMany, deselectMany, clear };
}
