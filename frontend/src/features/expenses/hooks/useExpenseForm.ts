import { useCallback, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "react-hot-toast";
import api from "@/services/api";
import type { ExpenseFormData, ExpenseRecord } from "@/types/expenses";
import { salonDayKey } from "@/lib/format/salonTime";

/** The salon calendar day the browser is looking at (Africa/Cairo). */
function salonToday(): string {
  return salonDayKey(new Date());
}

export type ExpenseFormErrors = Partial<
  Record<"title" | "amount" | "category" | "recipient_name" | "editReason", string>
>;

/**
 * The create/edit form slice of the expenses page: the add/edit modal state,
 * the sectioned form payload, inline field errors, the invoice upload and the
 * submit path (owner direct edit vs approval-gated edit request, idempotent
 * create).
 *
 * Extracted verbatim from useExpensesData (same behaviour) so the form's
 * lifecycle is testable on its own and the parent hook keeps one
 * responsibility less. The parent owns the ledger refresh callbacks passed in
 * here: after a save the list and the open edit requests are re-read through
 * them, exactly as before the split.
 */
export function useExpenseForm({
  isOwner,
  fetchData,
  fetchEditRequests,
  setViewItem,
}: {
  isOwner: boolean;
  fetchData: () => Promise<void>;
  fetchEditRequests: () => Promise<void>;
  setViewItem: (item: ExpenseRecord | null) => void;
}) {
  const { t } = useTranslation("owner");
  // Phase 0 idempotency: one key per create intent. resetForm (runs on
  // open-for-create and after a successful save) rotates it; a failed
  // submit keeps it, so a retry replays the same intent server-side.
  const expenseCreateKeyRef = useRef<string>("");
  const rotateExpenseCreateKey = useCallback(() => {
    expenseCreateKeyRef.current =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `exp-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }, []);
  // Same guarantee for owner/admin direct edits (PUT /expenses/{id}): one key
  // per edit attempt, kept across failed submits so a retry replays the same
  // intent, rotated by resetForm / handleEdit for a fresh edit session.
  const expenseEditKeyRef = useRef<string>("");
  const rotateExpenseEditKey = useCallback(() => {
    expenseEditKeyRef.current =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `exp-edit-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }, []);
  const invoiceInputRef = useRef<HTMLInputElement | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [currentId, setCurrentId] = useState<number | string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [formData, setFormDataInternal] = useState<ExpenseFormData>({
    title: "", description: "", amount: "", category: "other",
    payment_method: "cash", expense_date: salonToday(),
    status: "recorded", invoice_image_url: "",
    recipient_name: "", reference_type: "", reference_id: "", internal_notes: "",
  });
  // Phase 2 inline field errors (were toast-only): set on a failed
  // submit, cleared as soon as the user edits the form again.
  const [formErrors, setFormErrors] = useState<ExpenseFormErrors>({});
  const setFormData = useCallback<typeof setFormDataInternal>((value) => {
    setFormDataInternal(value);
    setFormErrors({});
  }, []);
  // Reason recorded on an edit request — mandatory before an edit is submitted.
  const [editReason, setEditReason] = useState("");
  const setEditReasonWithClear = useCallback((value: string) => {
    setEditReason(value);
    setFormErrors((previous) => (previous.editReason ? { ...previous, editReason: undefined } : previous));
  }, []);

  const resetForm = useCallback(() => {
    rotateExpenseCreateKey();
    rotateExpenseEditKey();
    setFormData({ title: "", description: "", amount: "", category: "أخرى", payment_method: "cash", expense_date: salonToday(), status: "recorded", invoice_image_url: "", recipient_name: "", reference_type: "", reference_id: "", internal_notes: "" });
    setIsEditing(false);
    setCurrentId(null);
    setEditReason("");
  }, [rotateExpenseCreateKey, rotateExpenseEditKey, setFormData]);

  const handleSubmit = useCallback(async () => {
    // Phase 2 inline field errors: collect all field problems at once
    // and render them under their fields (focus stays usable) instead
    // of one toast per rule. Server errors still toast below.
    const errors: ExpenseFormErrors = {};
    if (!formData.title?.trim()) errors.title = t("expenses.titleRequired");
    const parsedAmount = Number(formData.amount);
    if (!formData.amount || !Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      errors.amount = t("expenses.invalidAmount");
    }
    if (["rent", "purchases", "إيجار", "مشتريات"].includes(formData.category) && !formData.recipient_name?.trim()) {
      errors.recipient_name = t("expenses.recipientRequired");
    }
    if (isEditing && editReason.trim().length < 3) {
      errors.editReason = t("expenses.editReasonRequired");
    }
    if (Object.keys(errors).length > 0) {
      setFormErrors(errors);
      return;
    }
    try {
      setIsSubmitting(true);
      const payload: Record<string, unknown> = {
        ...formData,
        amount: Number(formData.amount),
        // A naive UTC stamp of the chosen salon day — the same shape the
        // server stores, so a save never moves the record to another day.
        expense_date: `${formData.expense_date || salonToday()}T00:00:00`,
        recipient_name: formData.recipient_name?.trim() || null,
        reference_type: formData.reference_type || null,
        reference_id: formData.reference_id ? Number(formData.reference_id) : null,
        internal_notes: formData.internal_notes?.trim() || null,
      };
      if (!isOwner) delete payload.internal_notes;
      if (isEditing) {
        if (isOwner) {
          if (currentId == null) throw new Error("Missing expense id");
          delete payload.status;
          if (!expenseEditKeyRef.current) rotateExpenseEditKey();
          await api.put(`/expenses/${currentId}`, {
            ...payload,
            reason: editReason.trim(),
            idempotency_key: expenseEditKeyRef.current,
          });
          toast.success(t("expenses.ownerEditSaved"));
        } else {
          const requested_values = { ...payload };
          delete requested_values.status;
          delete requested_values.reference_type;
          delete requested_values.reference_id;
          delete requested_values.internal_notes;
          await api.post(`/expenses/${currentId}/edit-requests`, {
            reason: editReason.trim(),
            requested_values,
          });
          toast.success(t("expenses.editRequestSent"));
        }
      } else {
        if (!expenseCreateKeyRef.current) rotateExpenseCreateKey();
        await api.post("/expenses", { ...payload, idempotency_key: expenseCreateKeyRef.current });
        toast.success(t("expenses.createSuccess"));
      }
      setIsModalOpen(false); resetForm(); fetchData(); fetchEditRequests();
    } catch (_err) {
      const apiErr = _err as { response?: { data?: { detail?: unknown } } };
      const msg = apiErr?.response?.data?.detail;
      toast.error(typeof msg === "string" ? msg : t("expenses.saveFailed"));
    } finally { setIsSubmitting(false); }
  }, [formData, editReason, currentId, isEditing, isOwner, fetchData, fetchEditRequests, resetForm, rotateExpenseCreateKey, rotateExpenseEditKey, t]);

  const handleEdit = useCallback((exp: ExpenseRecord) => {
    setViewItem(null);
    setFormData({
      title: exp.title || "",
      description: exp.description || "",
      amount: exp.amount?.toString() || "",
      category: exp.category || "أخرى",
      payment_method: exp.payment_method || "cash",
      // The server stores naive UTC stamps — `salonDayKey` reads the salon
      // calendar day out of them instead of letting the browser's own offset
      // slide the record one day back.
      expense_date: exp.expense_date ? salonDayKey(exp.expense_date) : "",
      status: exp.status || "recorded",
      invoice_image_url: (exp.invoice_image_url as string) || "",
      recipient_name: (exp.recipient_name as string) || "",
      reference_type: (exp.reference_type as string) || "",
      reference_id: exp.reference_id != null ? String(exp.reference_id) : "",
      internal_notes: (exp.internal_notes as string) || "",
    });
    setCurrentId(exp.id != null ? exp.id : null);
    setEditReason("");
    rotateExpenseEditKey();
    setIsEditing(true); setIsModalOpen(true);
  }, [setFormData, setViewItem, rotateExpenseEditKey]);

  const handleInvoiceUpload = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; if (!file) return;
    try {
      setUploading(true);
      const fd = new FormData(); fd.append("file", file);
      const res = await api.post("/expenses/upload-invoice", fd, { headers: { "Content-Type": "multipart/form-data" } });
      setFormData((p) => ({ ...p, invoice_image_url: res.data?.url || "" })); toast.success(t("expenses.uploadSuccess"));
    } catch (_err) { toast.error(t("expenses.uploadFailed")); }
    finally { setUploading(false); if (invoiceInputRef.current) invoiceInputRef.current.value = ""; }
  }, [setFormData, t]);

  return {
    isModalOpen, setIsModalOpen, isEditing, isSubmitting, uploading,
    formData, setFormData, formErrors, invoiceInputRef,
    handleSubmit, handleEdit, handleInvoiceUpload, resetForm,
    editReason, setEditReason: setEditReasonWithClear,
  };
}
