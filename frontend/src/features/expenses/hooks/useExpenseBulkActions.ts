import { useState, useCallback } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "react-hot-toast";
import api from "@/services/api";
import type { ExpenseBulkDecisionResult } from "@/types/expenses";
import { getApiErrorMessage } from "@/lib/core/utils";

/**
 * The bulk-review slice of the expenses ledger: which rows are selected and
 * the approve/reject decisions applied to them in bulk.
 *
 * Extracted verbatim from useExpensesData (same behaviour) so the bulk
 * workflow is testable on its own and the parent hook keeps one responsibility
 * less. The parent keeps the `selectedExpenseIds` state (its ledger refetch
 * clears stale selections) and passes the setter + its `fetchData` in, so
 * `bulkDecideExpenses` can refresh the ledger after a decision without a
 * circular hook dependency. EXP-005 Stage A.
 */
export function useExpenseBulkActions({
  setSelectedExpenseIds,
  fetchData,
}: {
  setSelectedExpenseIds: React.Dispatch<React.SetStateAction<string[]>>;
  fetchData: () => Promise<void>;
}) {
  const { t } = useTranslation("owner");
  const [bulkBusy, setBulkBusy] = useState(false);

  const toggleExpenseSelection = useCallback((id: number | string, checked: boolean) => {
    const key = String(id);
    setSelectedExpenseIds((previous) => {
      if (checked) return previous.includes(key) ? previous : [...previous, key];
      return previous.filter((item) => item !== key);
    });
  }, [setSelectedExpenseIds]);

  const clearExpenseSelection = useCallback(() => setSelectedExpenseIds([]), [setSelectedExpenseIds]);

  const bulkDecideExpenses = useCallback(async (
    action: "approve" | "reject",
    ids: Array<number | string>,
  ): Promise<ExpenseBulkDecisionResult | null> => {
    const numericIds = Array.from(
      new Set(ids.map((id) => Number(id)).filter((id) => Number.isFinite(id))),
    );
    if (numericIds.length === 0) return null;
    setBulkBusy(true);
    try {
      const res = await api.post("/expenses/bulk-decision", { action, ids: numericIds });
      const result = (res.data || null) as ExpenseBulkDecisionResult | null;
      const decided = Number(result?.decided_count ?? result?.decided_ids?.length ?? 0);
      const skipped = Number(result?.skipped?.length ?? 0);
      if (skipped === 0) {
        toast.success(
          t(action === "approve" ? "expenses.bulkApproveSuccess" : "expenses.bulkRejectSuccess", {
            count: decided,
          }),
        );
      } else {
        toast(t("expenses.bulkPartial", { decided, skipped }), { icon: "⚠️" });
      }
      await fetchData();
      return result;
    } catch (err) {
      toast.error(
        getApiErrorMessage(
          err,
          t(action === "approve" ? "expenses.bulkApproveFailed" : "expenses.bulkRejectFailed"),
        ),
      );
      return null;
    } finally {
      setBulkBusy(false);
    }
  }, [fetchData, t]);

  return { bulkBusy, toggleExpenseSelection, clearExpenseSelection, bulkDecideExpenses };
}