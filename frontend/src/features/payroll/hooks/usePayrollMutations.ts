import { useState, useRef, useCallback } from "react";
import toast from "react-hot-toast";
import { useTranslation } from "react-i18next";

import payrollService from "@/services/payrollService";
import api from "@/services/api";
import { adaptObject } from "@/services/apiAdapter";
import { formatCurrency, getApiErrorMessage } from "@/lib/core/utils";
import type {
  EditData,
  ExpectedNetData,
  PayData,
  PayrollRecord,
  Period,
} from "@/types/payroll";
import { calculateNetSalary, readBulkPayOutcome, toNumber } from "./payrollMath";

export function usePayrollMutations({
  period,
  invalidate,
  selectedIds,
  clearSelection,
  resetPageAndSelection,
}: {
  period: Period;
  invalidate: () => void;
  selectedIds: Set<string>;
  clearSelection: () => void;
  resetPageAndSelection: () => void;
}) {
  const { t } = useTranslation("owner");
  // One idempotency key per payment intent: kept across a failed submit so a
  // retry replays/retries safely, rotated when opening a new payment dialog.
  const makeKey = useCallback(() =>
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `pay-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
  []);
  const payKeyRef = useRef<string>("");
  const bulkPayKeyRef = useRef<string>("");
  const rotatePayKey = useCallback(() => { payKeyRef.current = makeKey(); }, [makeKey]);
  const rotateBulkPayKey = useCallback(() => { bulkPayKeyRef.current = makeKey(); }, [makeKey]);
  const [isPayModalOpen, setIsPayModalOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isExpectedModalOpen, setIsExpectedModalOpen] = useState(false);
  const [isBulkPayModalOpen, setIsBulkPayModalOpen] = useState(false);
  const [expectedData, setExpectedData] = useState<ExpectedNetData | null>(null);
  const [expectedLoading, setExpectedLoading] = useState(false);
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [isPaying, setIsPaying] = useState(false);
  const [bulkPaying, setBulkPaying] = useState(false);
  const [selectedRecord, setSelectedRecord] = useState<PayrollRecord | null>(null);
  const [editingRecord, setEditingRecord] = useState<PayrollRecord | null>(null);
  const [cancelId, setCancelId] = useState<number | string | null>(null);
  const [auditingId, setAuditingId] = useState<number | string | null>(null);
  const [payData, setPayData] = useState<PayData>({ payment_method: "cash", notes: "" });
  const [editData, setEditData] = useState<EditData>({
    base_salary: 0,
    commission_amount: 0,
    bonus_amount: 0,
    deduction_amount: 0,
    advance_amount: 0,
    payment_method: "cash",
    notes: "",
  });

  const handleCalculate = async () => {
    try {
      await toast.promise(payrollService.calculate({ ...period }), {
        loading: t("payroll.calcLoading"),
        success: t("payroll.calcSuccess"),
        error: (err) => getApiErrorMessage(err) || t("payroll.calcError"),
      });
      resetPageAndSelection();
      invalidate();
    } catch {
      /* toast.promise already reported it */
    }
  };

  const openPayModal = (record: PayrollRecord) => {
    if (record.status === "paid") {
      toast.error(t("payroll.paidLockedShort"));
      return;
    }
    if (record.status === "cancelled") {
      toast.error(t("payroll.cancelledLockedShort"));
      return;
    }
    rotatePayKey();
    setSelectedRecord(record);
    setIsPayModalOpen(true);
  };

  const handlePay = async () => {
    if (!selectedRecord) return;
    if (!payKeyRef.current) rotatePayKey();
    try {
      setIsPaying(true);
      await toast.promise(
        payrollService.pay(selectedRecord.id as string | number, {
          payment_method: payData.payment_method,
          idempotency_key: payKeyRef.current,
        }),
        {
          loading: t("payroll.payLoading"),
          success: t("payroll.paySuccess"),
          error: (err) => getApiErrorMessage(err) || t("payroll.payError"),
        },
      );
      rotatePayKey();
      setIsPayModalOpen(false);
      setSelectedRecord(null);
      clearSelection();
      invalidate();
    } catch {
      /* toast.promise already reported it */
    } finally {
      setIsPaying(false);
    }
  };

  const requestBulkPay = () => {
    if (selectedIds.size === 0) {
      toast.error(t("payroll.selectPayable"));
      return;
    }
    rotateBulkPayKey();
    setIsBulkPayModalOpen(true);
  };

  const confirmBulkPay = async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) {
      toast.error(t("payroll.selectPayable"));
      return;
    }
    if (!bulkPayKeyRef.current) rotateBulkPayKey();
    try {
      setBulkPaying(true);
      const outcome = readBulkPayOutcome(
        await payrollService.bulkPay({
          ids: ids.map((id) => Number(id)),
          payment_method: payData.payment_method || "cash",
          idempotency_key: bulkPayKeyRef.current,
        }),
      );
      const count = outcome.paid_count || ids.length;
      toast.success(
        t("payroll.bulkPaySuccess", {
          count,
          amount: formatCurrency(outcome.total_amount),
        }),
      );
      rotateBulkPayKey();
      setIsBulkPayModalOpen(false);
      clearSelection();
      invalidate();
    } catch (err) {
      toast.error(getApiErrorMessage(err) || t("payroll.bulkPayFailed", { count: ids.length }));
    } finally {
      setBulkPaying(false);
    }
  };

  const handleCancel = async () => {
    if (!cancelId) return;
    try {
      await payrollService.cancel(cancelId);
      toast.success(t("payroll.cancelledOk"));
      setCancelId(null);
      invalidate();
    } catch (err) {
      toast.error(getApiErrorMessage(err) || t("payroll.cancelFailed"));
    }
  };

  const handleAudit = async (id: number | string) => {
    try {
      setAuditingId(id);
      await payrollService.audit(id);
      toast.success(t("payroll.auditSuccess"));
      invalidate();
    } catch (err) {
      toast.error(getApiErrorMessage(err) || t("payroll.auditFailed"));
    } finally {
      setAuditingId(null);
    }
  };


  const fetchExpectedNet = async (empId: number | string) => {
    setExpectedData(null);
    setIsExpectedModalOpen(true);
    try {
      setExpectedLoading(true);
      const response = await payrollService.expectedNet({ employee_id: empId, ...period });
      setExpectedData(adaptObject<ExpectedNetData>(response, null));
    } catch (err) {
      toast.error(getApiErrorMessage(err) || t("payroll.expectedNetFailed"));
    } finally {
      setExpectedLoading(false);
    }
  };

  const openEditModal = (row: PayrollRecord) => {
    if (row.status === "paid") {
      toast.error(t("payroll.paidLocked"));
      return;
    }
    if (row.status === "cancelled") {
      toast.error(t("payroll.cancelledLocked"));
      return;
    }
    setEditingRecord(row);
    setEditData({
      base_salary: toNumber(row.base_salary),
      commission_amount: toNumber(row.commission_amount),
      bonus_amount: toNumber(row.bonus_amount),
      deduction_amount: toNumber(row.deduction_amount),
      advance_amount: toNumber(row.advance_amount),
      payment_method: (row.payment_method as string) || "cash",
      notes: (row.notes as string) || "",
    });
    setIsEditModalOpen(true);
  };

  const closeEditModal = () => {
    setIsEditModalOpen(false);
    setEditingRecord(null);
  };

  const handleSaveEdit = async () => {
    if (!editingRecord) return;
    const base = toNumber(editData.base_salary);
    const commission = toNumber(editData.commission_amount);
    const bonus = toNumber(editData.bonus_amount);
    const deduction = toNumber(editData.deduction_amount);
    const advance = toNumber(editData.advance_amount);

    if (base < 0 || commission < 0 || bonus < 0 || deduction < 0 || advance < 0) {
      toast.error(t("payroll.negativeValues"));
      return;
    }
    if (deduction + advance > base + commission + bonus) {
      toast.error(t("payroll.deductionsExceed"));
      return;
    }

    try {
      setIsSavingEdit(true);
      await toast.promise(
        payrollService.update(editingRecord.id as string | number, {
          base_salary: base,
          commission_amount: commission,
          bonus_amount: bonus,
          deduction_amount: deduction,
          advance_amount: advance,
          payment_method: editData.payment_method || null,
          notes: editData.notes?.trim() || null,
          // No `net_salary` here: the server re-derives the net from the
          // components and rejects a client figure that disagrees with them.
          // Sending one wrote a wrong net for daily workers, whose components
          // are prorated by the days they were actually present for.
        }),
        {
          loading: t("payroll.saveLoading"),
          success: t("payroll.saveSuccess"),
          error: (err) => getApiErrorMessage(err) || t("payroll.saveError"),
        },
      );
      closeEditModal();
      invalidate();
    } catch {
      /* toast.promise already reported it */
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleSendPayslipWhatsapp = async (id: string | number) => {
    try {
      await api.post(`/payroll/${id}/send-whatsapp`);
      toast.success(t("payroll.sentWhatsapp"));
    } catch (err) {
      toast.error(getApiErrorMessage(err) || t("payroll.sendWhatsappFailed"));
    }
  };

  const editedNetSalary = calculateNetSalary(editData);
  return {
    isPayModalOpen,
    setIsPayModalOpen,
    isEditModalOpen,
    setIsEditModalOpen,
    isExpectedModalOpen,
    setIsExpectedModalOpen,
    isBulkPayModalOpen,
    setIsBulkPayModalOpen,
    expectedData,
    expectedLoading,
    isSavingEdit,
    isPaying,
    bulkPaying,
    selectedRecord,
    setSelectedRecord,
    openPayModal,
    editingRecord,
    setEditingRecord,
    cancelId,
    setCancelId,
    auditingId,
    payData,
    setPayData,
    editData,
    setEditData,
    handleCalculate,
    handlePay,
    requestBulkPay,
    confirmBulkPay,
    handleCancel,
    handleAudit,
    fetchExpectedNet,
    handleSendPayslipWhatsapp,
    openEditModal,
    closeEditModal,
    handleSaveEdit,
    editedNetSalary,
  };
}
