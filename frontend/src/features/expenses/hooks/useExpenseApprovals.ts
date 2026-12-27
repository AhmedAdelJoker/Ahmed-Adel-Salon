import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "react-hot-toast";
import api from "@/services/api";
import type { ExpenseEditRequest, LockedExpenseMonth } from "@/types/expenses";
import { getApiErrorMessage } from "@/lib/core/utils";

/**
 * The approvals slice of the expenses page: open edit requests, locked
 * (approved) months, and the review actions on them (decide an edit request,
 * approve or reopen a month).
 *
 * Extracted verbatim from useExpensesData (same behaviour) so the review
 * workflow is testable on its own and the parent hook keeps one
 * responsibility less. `fetchData` is the parent's ledger refresh: every
 * decision re-reads the list through it, exactly as before the split.
 */
export function useExpenseApprovals({
  fetchData,
}: {
  fetchData: () => Promise<void>;
}) {
  const { t } = useTranslation("owner");
  // Approval-gated edit requests + months whose expenses are immutable.
  const [editRequests, setEditRequests] = useState<ExpenseEditRequest[]>([]);
  const [lockedMonths, setLockedMonths] = useState<LockedExpenseMonth[]>([]);
  const [reviewBusy, setReviewBusy] = useState<number | string | null>(null);
  // A failed load must never read as "nothing here": both lists carry their
  // own error so the panel can say which it is.
  const [editRequestsError, setEditRequestsError] = useState<string | null>(null);
  const [lockedMonthsError, setLockedMonthsError] = useState<string | null>(null);

  const fetchEditRequests = useCallback(async () => {
    try {
      const res = await api.get("/expense-edit-requests", { params: { status: "open", limit: 100 } });
      setEditRequests(Array.isArray(res.data) ? res.data : []);
      setEditRequestsError(null);
    } catch (err) {
      setEditRequests([]);
      setEditRequestsError(getApiErrorMessage(err, t("expenses.loadFailed")));
    }
  }, [t]);

  const fetchLockedMonths = useCallback(async () => {
    try {
      const res = await api.get("/expenses/months/locked");
      setLockedMonths(Array.isArray(res.data) ? res.data : []);
      setLockedMonthsError(null);
    } catch (err) {
      setLockedMonths([]);
      setLockedMonthsError(getApiErrorMessage(err, t("expenses.loadFailed")));
    }
  }, [t]);

  const decideEditRequest = useCallback(async (id: number | string, approve: boolean, note?: string) => {
    setReviewBusy(id);
    try {
      await api.post(`/expense-edit-requests/${id}/${approve ? "approve" : "reject"}`, { manager_note: note || null });
      toast.success(approve ? t("expenses.editApproved") : t("expenses.editRejected"));
      await Promise.all([fetchEditRequests(), fetchData()]);
    } catch (err) {
      toast.error(getApiErrorMessage(err, t("expenses.reviewFailed")));
    } finally { setReviewBusy(null); }
  }, [fetchEditRequests, fetchData, t]);

  const approveMonth = useCallback(async (year: number, month: number) => {
    setReviewBusy(`${year}-${month}`);
    try {
      await api.post(`/expenses/months/${year}/${month}/approve`);
      toast.success(t("expenses.monthApproved"));
      await Promise.all([fetchLockedMonths(), fetchData()]);
    } catch (_err) {
      const apiErr = _err as { response?: { data?: { detail?: unknown } } };
      const msg = apiErr?.response?.data?.detail;
      toast.error(typeof msg === "string" ? msg : t("expenses.monthApproveFailed"));
    } finally { setReviewBusy(null); }
  }, [fetchLockedMonths, fetchData, t]);

  const reopenMonth = useCallback(async (year: number, month: number, reason: string) => {
    if (reason.trim().length < 3) {
      toast.error(t("expenses.reopenReasonRequired"));
      return false;
    }
    setReviewBusy(`${year}-${month}`);
    try {
      await api.request({ method: "DELETE", url: `/expenses/months/${year}/${month}`, data: { reason: reason.trim() } });
      toast.success(t("expenses.monthReopened"));
      await Promise.all([fetchLockedMonths(), fetchData()]);
      return true;
    } catch (err) {
      toast.error(getApiErrorMessage(err, t("expenses.monthReopenFailed")));
      return false;
    }
    finally { setReviewBusy(null); }
  }, [fetchLockedMonths, fetchData, t]);

  useEffect(() => { void fetchEditRequests(); void fetchLockedMonths(); }, [fetchEditRequests, fetchLockedMonths]);

  return {
    editRequests, lockedMonths, reviewBusy,
    editRequestsError, lockedMonthsError,
    fetchEditRequests, fetchLockedMonths,
    decideEditRequest, approveMonth, reopenMonth,
  };
}
