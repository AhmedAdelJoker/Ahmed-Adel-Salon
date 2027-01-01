/**
 * Customers dialogs + form state (moved from Customers page, no logic changes).
 */
import { useEffect, useState } from "react";
import { toast } from "react-hot-toast";
import api from "@/services/api";
import { normalizeItemResponse } from "@/services/apiAdapter";
import { EMPTY_CUSTOMER_FORM } from "@/features/customers/constants";
import {
  customerId,
  customerName,
  isValidPhone,
  secondPhone,
} from "@/features/customers/utils/customer";
import { useTranslation } from "react-i18next";

export function useCustomerDialogs(
  refresh: () => Promise<void> | void,
  removeCustomer: (id: number | string) => void,
) {
  const { t } = useTranslation("customers");
  const [selectedCustomer, setSelectedCustomer] = useState<any>(null);
  const [isDetailsOpen, setIsDetailsOpen] = useState(false);
   
  const [deleteTarget, setDeleteTarget] = useState<any>(null);
  const [isCustomerFormOpen, setIsCustomerFormOpen] = useState(false);
  const [isSavingCustomer, setIsSavingCustomer] = useState(false);
   
  const [editingCustomer, setEditingCustomer] = useState<any>(null);
  const [customerForm, setCustomerForm] = useState(EMPTY_CUSTOMER_FORM);
  useEffect(() => {
    const onKey = (e) => {
      const t = e.target;
      if (
        t.tagName === "INPUT" ||
        t.tagName === "TEXTAREA" ||
        t.tagName === "SELECT" ||
        t.isContentEditable
      )
        return;
      if (e.key === "Escape" && isDetailsOpen) setIsDetailsOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isDetailsOpen]);
  function openDetails(customer) {
    setSelectedCustomer(customer);
    setIsDetailsOpen(true);
  }

  function closeCustomerForm() {
    setIsCustomerFormOpen(false);
    setEditingCustomer(null);
    setCustomerForm(EMPTY_CUSTOMER_FORM);
  }

  function openCreateCustomer() {
    setEditingCustomer(null);
    setCustomerForm(EMPTY_CUSTOMER_FORM);
    setIsCustomerFormOpen(true);
  }

  function openEditCustomer(customer) {
    setEditingCustomer(customer);
    setCustomerForm({
      name: customerName(customer),
      phone: customer.phone || "",
      phone2: secondPhone(customer) || "",
    });
    setIsCustomerFormOpen(true);
    setIsDetailsOpen(false);
  }
  async function handleCustomerFormSubmit() {
    const name = customerForm.name.trim();
    const phone = customerForm.phone.trim();
    const phone2 = customerForm.phone2?.trim() || "";
    if (!name || !phone) {
      toast.error(t("toasts.namePhoneRequired"));
      return;
    }
    // Same rule as the backend schema (CUST-16): international "+20…" is
    // valid, letters are not.
    if (!isValidPhone(phone) || (phone2 && !isValidPhone(phone2))) {
      toast.error(t("toasts.invalidPhone"));
      return;
    }

    const [firstName, ...lastNameParts] = name.split(" ");
    const lastName = lastNameParts.join(" ");

    // Preserve the fields the quick form doesn't show so PUT doesn't wipe them.
    const payload = {
      first_name: firstName,
      last_name: lastName,
      phone,
      second_phone: phone2 || null,
      email: editingCustomer?.email || null,
      notes: editingCustomer?.notes || null,
    };

    try {
      setIsSavingCustomer(true);
      const id = customerId(editingCustomer);
      const response = id
        ? await api.put(`/customers/${id}`, payload)
        : await api.post("/customers", payload);
      toast.success(id ? t("toasts.updateSuccess") : t("toasts.saveSuccess"));
      await refresh();
      closeCustomerForm();
      const saved = normalizeItemResponse(response, null);
      if (saved) openDetails(saved);
    } catch (error) {
      console.error("Customer save error:", error);
        
      const apiErr2 = error as { response?: { data?: { detail?: unknown } } };
      toast.error((apiErr2?.response?.data?.detail as string) || t("toasts.saveFailed"));
    } finally {
      setIsSavingCustomer(false);
    }
  }
  async function handleDelete(reason?: string) {
    if (!deleteTarget) return;
    const deletedId = customerId(deleteTarget);
    if (deletedId == null) return;
    const archiveReason = reason?.trim() || t("delete.defaultReason");
    setDeleteTarget(null);
    removeCustomer(deletedId);
    try {
      await api.delete(`/customers/${deletedId}`, {
        data: { archive_reason: archiveReason },
      });
      toast.success(
        (toastObj) => (
          <span className="flex items-center gap-3">
            <span>{t("toasts.deleteSuccess")}</span>
            <button
              type="button"
              onClick={async () => {
                toast.dismiss(toastObj.id);
                try {
                  await api.post(`/customers/${deletedId}/restore`);
                  toast.success(t("toasts.restoreSuccess"));
                } catch {
                  toast.error(t("toasts.restoreFailed"));
                }
                refresh();
              }}
              className="shrink-0 font-black underline underline-offset-2"
            >
              {t("toasts.undo")}
            </button>
          </span>
        ),
        { duration: 6000 },
      );
      // The KPI row and the segment counts are system-wide and do not know
      // about the optimistic local removal above, so refresh them instead of
      // leaving stale totals until the next navigation (CUST-28).
      await refresh();
    } catch (error) {
      console.error("Customer delete error:", error);
      toast.error(t("toasts.deleteFailed"));
      refresh();
    }
  }

  /**
   * Bulk soft-archive via the server (never local-only): POST
   * /customers/bulk/archive, then offer a real Undo through bulk/restore.
   * Returns the archived ids so the caller can clear its selection.
   */
  async function bulkArchiveCustomers(ids: Array<number | string>, reason: string) {
    const numericIds = ids
      .map((id) => Number(id))
      .filter((id) => Number.isFinite(id));
    if (numericIds.length === 0) return [];
    try {
      const res = await api.post("/customers/bulk/archive", {
        ids: numericIds,
        reason,
      });
      const archivedIds: number[] =
        res.data?.archived_ids ?? numericIds;
      const skippedIds: number[] = Array.isArray(res.data?.skipped_ids)
        ? res.data.skipped_ids
        : [];
      // Every id was already archived/missing: a green "archived 0" toast
      // would claim success for doing nothing (CUST-30).
      if (archivedIds.length === 0) {
        toast.error(t("bulk.nothingArchived"));
        refresh();
        return [];
      }
      const successMessage =
        skippedIds.length > 0
          ? t("bulk.archivedPartial", {
              count: archivedIds.length,
              skipped: skippedIds.length,
            })
          : t("bulk.archived", { count: archivedIds.length });
      toast.success(
        (toastObj) => (
          <span className="flex items-center gap-3">
            <span>{successMessage}</span>
            <button
              type="button"
              onClick={async () => {
                toast.dismiss(toastObj.id);
                try {
                  await api.post("/customers/bulk/restore", {
                    customer_ids: archivedIds,
                  });
                  toast.success(t("bulk.restored"));
                } catch {
                  toast.error(t("bulk.restoreFailed"));
                }
                refresh();
              }}
              className="shrink-0 font-black underline underline-offset-2"
            >
              {t("bulk.undo")}
            </button>
          </span>
        ),
        { duration: 8000 },
      );
      await refresh();
      return archivedIds;
    } catch (error) {
      console.error("Customer bulk archive error:", error);
      toast.error(t("bulk.archiveFailed"));
      refresh();
      return [];
    }
  }

  return {
    bulkArchiveCustomers,
    selectedCustomer,
    isDetailsOpen,
    setIsDetailsOpen,
    setIsCustomerFormOpen,
    deleteTarget,
    setDeleteTarget,
    isCustomerFormOpen,
    isSavingCustomer,
    editingCustomer,
    customerForm,
    setCustomerForm,
    openDetails,
    closeCustomerForm,
    openCreateCustomer,
    openEditCustomer,
    handleCustomerFormSubmit,
    handleDelete,
  };
}
