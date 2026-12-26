import { useMemo, useState, useCallback, useEffect } from "react";
import { toast } from "react-hot-toast";
import { useTranslation } from "react-i18next";
import api, { staticURL } from "@/services/api";
import {
  archiveEmployee,
  createEmployee,
  findIdentityConflicts,
  getArchiveImpact,
  syncEmployeeServices,
  updateEmployee,
} from "@/features/hr/api/employees";
import {
  JOB_TITLE_BLUEPRINTS,
  defaultForm,
  visibleFormTabs,
} from "@/features/hr/utils/constants";
import {
  SERVICE_PROVIDER_JOB_TITLES,
  isCustomJobTitleValue,
  normalizeEmployeeRecord,
} from "@/features/hr/utils/helpers";
import {
  validatePhone,
  validateEmployeeEmail,
} from "@/features/hr/utils/phone";
import { analyzeNationalId } from "@/features/hr/utils/nationalId";
import {
  validatePersonName,
  validateUsername,
  validateMoney,
  validateCommission,
  validateBankAccount,
  passwordRequirements,
} from "@/features/hr/utils/validators";
import {
  collectEmployeeFormIssues,
  issuesForStep,
} from "@/features/hr/utils/formIssues";
import { useEmployeeDraft } from "@/features/hr/hooks/useEmployeeDraft";
import { useEmployeeImage } from "@/features/hr/hooks/useEmployeeImage";
import { getDynamicTabs, getHiddenSteps } from "@/features/hr/utils/formTabs";
import { buildEmployeePayload } from "@/features/hr/utils/payload";
import type { EmployeeRecord } from "@/types/employee";
import type { ArchiveForm, EmployeeArchiveImpact } from "@/features/hr/types";

/** An untouched dialog: no reason, and "as of now" for the leaving date. */
const EMPTY_ARCHIVE_FORM: ArchiveForm = { reason: "", effectiveDate: "" };

/**
 * The system roles the backend accepts, and which job title maps to each.
 *
 * `UserRole` in the backend is `owner, admin, manager, cashier, barber,
 * accountant` — there is no `employee` and no `barber_assistant`. Sending
 * either made `create_employee` raise 400 "الدور غير صالح" for *every* employee
 * whose job title was not manager/accountant/cashier/owner, which is the
 * default: adding a barber with a login account could not succeed at all.
 *
 * A job title with no natural system role maps to `barber`; the owner can then
 * change it in the System tab.
 */
const JOB_TITLE_TO_USER_ROLE: Record<string, string> = {
  owner: "owner",
  manager: "manager",
  accountant: "accountant",
  cashier: "cashier",
  barber: "barber",
  hairstylist: "barber",
  colorist: "barber",
  esthetician: "barber",
  nail_technician: "barber",
  barber_assistant: "barber",
  receptionist: "cashier",
  cleaner: "barber",
  other: "barber",
};

/**
 * Employee form wizard state: modal, tabs, image upload, submit and
 * status toggle. Extracted from pages/owner/HRManagement (Phase 3).
 */
export function useEmployeeForm(fetchEmployees: () => Promise<void>) {
  const { t } = useTranslation("owner");
  const [activeTab, setActiveTab] = useState("personal");
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingEmp, setEditingEmp] = useState<EmployeeRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<EmployeeRecord | null>(null);
  // Moving someone to the archive (they left the salon) is a separate,
  // heavier decision than "on vacation": distinct target and confirmation.
  const [archiveTarget, setArchiveTarget] = useState<EmployeeRecord | null>(null);
  // Read before the dialog opens, so the warning about stranded bookings lands
  // in front of the decision rather than after it.
  const [archiveImpact, setArchiveImpact] = useState<EmployeeArchiveImpact | null>(null);
  const [archiveForm, setArchiveForm] = useState<ArchiveForm>(EMPTY_ARCHIVE_FORM);
  const [formData, setFormData] = useState<EmployeeRecord>(
    defaultForm as EmployeeRecord,
  );
  const { imagePreview, setImagePreview, uploading, handleImageChange } =
    useEmployeeImage({ setFormData });
  const [isActionLoading, setIsActionLoading] = useState(false);
  const [customJobTitle, setCustomJobTitle] = useState(false);
  const {
    draftOffer,
    draftSavedAt,
    offerDraftIfAny,
    keepDraftOnClose,
    saveDraft,
    resumeDraft,
    dismissDraft,
    clearDraftState,
  } = useEmployeeDraft({
    editingEmp,
    formData,
    activeTab,
    customJobTitle,
    setFormData,
    setCustomJobTitle,
    setActiveTab,
    setIsModalOpen,
  });

  const DYNAMIC_TABS = useMemo(
    () => getDynamicTabs(formData.jobTitle, t),
    [formData.jobTitle, t],
  );

  const hiddenSteps = useMemo(
    () => getHiddenSteps(formData.jobTitle, t),
    [formData.jobTitle, t],
  );

  /*
    Everything currently wrong, per step, from one pure function — the same
    answer feeds the red dots on the stepper, the "next" gate below and a final
    re-check at submit, so the three can never disagree about the form.
  */
  const stepIssues = useMemo(
    () => collectEmployeeFormIssues(formData, t),
    [formData, t],
  );

  /**
   * Advance one step, refusing when the current step has something wrong.
   *
   * Before this, "next" always moved forward: an invalid phone or an impossible
   * national id was carried all the way to the review screen, and the owner
   * found out at the save, with no indication of which step to walk back to.
   * The first message is shown as a toast; the offending step also carries a
   * red dot on the stepper.
   */
  const goNext = useCallback(() => {
    const idx = DYNAMIC_TABS.findIndex((t) => t.id === activeTab);
    if (idx < 0 || idx >= DYNAMIC_TABS.length - 1) return;
    const problems = issuesForStep(stepIssues, activeTab);
    if (problems.length > 0) {
      toast.error(problems[0]);
      return;
    }
    setActiveTab(DYNAMIC_TABS[idx + 1].id);
  }, [activeTab, DYNAMIC_TABS, stepIssues]);

  /*
    Job title drives which steps exist, but the owner can change it *after*
    landing on one of them: pick "barber", fill in skills, then change the title
    to "manager" in the Work tab. The step disappears from the stepper while
    `activeTab` still points at it — the body kept rendering a step with no way
    to reach it, and the footer's indexOf returned -1, so "previous" dereferenced
    `tabs[-2]` and blew up. Land on the work step, which is where the change was
    just made.
  */
  useEffect(() => {
    if (activeTab === "review") return;
    if (visibleFormTabs(formData.jobTitle).some((tab) => tab.id === activeTab)) return;
    setActiveTab("work");
  }, [activeTab, formData.jobTitle]);

  // Role auto-configuration — applied ONLY when the user actively picks a job
  // title (WorkTab calls applyJobTitleDefaults). It used to live in a
  // [formData.jobTitle] effect, which also fired when openEdit populated the
  // form, wiping the owner's saved showInPos/showInBooking/role choices with
  // job-title defaults on every edit — and re-deriving on every keystroke of
  // a custom title.
  const applyJobTitleDefaults = useCallback((role: string) => {
    setFormData((prev) => ({
      ...prev,
      jobTitle: role,
      // Booking and POS visibility are classification decisions, not free
      // toggles: only service providers can be on the public booking site,
      // and the till adds cashiers to that list.
      showInBooking: SERVICE_PROVIDER_JOB_TITLES.includes(role),
      showInPos: [...SERVICE_PROVIDER_JOB_TITLES, "cashier"].includes(role),
      hasLoginAccount:
        prev.hasLoginAccount ||
        ["manager", "accountant", "cashier", "owner"].includes(role),
      // A job title with no natural system role still needs a valid one, or
      // the backend refuses the whole create. `role` is the *system* role, not
      // the job title, and the two are not the same list.
      role: JOB_TITLE_TO_USER_ROLE[role] || "barber",
    }));
  }, []);

  const openCreate = () => {
    setEditingEmp(null);
    setFormData(defaultForm);
    setImagePreview(null);
    setCustomJobTitle(false);
    setActiveTab("personal");
    setIsModalOpen(true);
    // Ask after the dialog is up, not before: a resume prompt shown while the
    // owner is still deciding would be an interruption, not an offer.
    offerDraftIfAny();
  };


  const openEdit = async (emp: any) => {
    try {
      setIsActionLoading(true);
      const res = await api.get(`/employees/${emp.id}`);
      const data = normalizeEmployeeRecord(res.data);
      setEditingEmp(data);
      setFormData(data);
      setCustomJobTitle(isCustomJobTitleValue(data.jobTitle));
      // The stored path is relative (`/uploads/...`) and served from the API
      // origin, so it needs the prefix. Concatenating without checking produced
      // `http://host/https://…` for any absolute value, and the `<img>` broke.
      setImagePreview(
        data.profileImageUrl
          ? data.profileImageUrl.startsWith("http")
            ? data.profileImageUrl
            : `${staticURL}${data.profileImageUrl}`
          : null,
      );
      setActiveTab("personal");
      setIsModalOpen(true);
    } catch (error) {
      const apiErr = error as { response?: { data?: { detail?: unknown } }; message?: string };
      const msg = (apiErr?.response?.data?.detail as string) || apiErr?.message || t("hr.toastLoadEmployeeFailed");
      toast.error(String(msg));
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleSubmit = async () => {
    if (!formData.fullName || !formData.phonePrimary) {
      toast.error(t("hr.toastNamePhoneRequired"));
      return;
    }
    // Shape first (free, instant), then identity against the roster.
    const nameError = validatePersonName(formData.fullName, t);
    if (nameError) {
      toast.error(nameError);
      return;
    }
    const phoneError = validatePhone(formData.phonePrimary, t);
    if (phoneError) {
      toast.error(phoneError);
      return;
    }
    /*
      The steps can also be reached directly by clicking the stepper, so the
      gate on "next" is not enough on its own: everything is re-checked here,
      where it actually matters.
    */
    const idAnalysis = analyzeNationalId(formData.nationalId, t);
    if (idAnalysis.error) {
      toast.error(idAnalysis.error);
      return;
    }
    if (
      idAnalysis.info &&
      formData.birthDate &&
      formData.birthDate !== idAnalysis.info.birthDate
    ) {
      toast.error(t("hr.toastBirthDateMismatch", { date: idAnalysis.info.birthDate }));
      return;
    }
    if (formData.hasLoginAccount) {
      if (!formData.username) {
        toast.error(t("hr.toastUsernameRequired"));
        return;
      }
      const usernameError = validateUsername(formData.username, t);
      if (usernameError) {
        toast.error(usernameError);
        return;
      }
    }
    // Only when something was typed: an empty address is a legitimate "no
    // address", not a failed entry.
    if (String(formData.email ?? "").trim()) {
      const emailError = validateEmployeeEmail(formData.email, t);
      if (emailError) {
        toast.error(emailError);
        return;
      }
    }
    // A contract that ends before it starts is the kind of typo that silently
    // excludes someone from renewal reminders forever.
    const contractEnd = String(formData.contractEndDate ?? "").trim();
    const hiredOn = String(formData.hireDate ?? "").trim();
    if (contractEnd && hiredOn && contractEnd < hiredOn) {
      toast.error(t("hr.toastContractEndBeforeHire"));
      return;
    }
    if (formData.hasLoginAccount && !editingEmp && !formData.password) {
      toast.error(t("hr.toastPasswordRequired"));
      return;
    }
    if (formData.hasLoginAccount && formData.password) {
      const unmet = passwordRequirements(formData.password, t).find((r) => !r.met);
      if (unmet) {
        toast.error(t("hr.toastPasswordRule", { rule: unmet.label }));
        return;
      }
    }
    const moneyChecks: Array<[string, unknown]> = [
      [t("hr.salaryLabel"), formData.baseSalary],
      [t("hr.fixedBonusLabel", { defaultValue: "Fixed bonus" }), formData.fixedBonus],
      [t("hr.defaultDeductionsLabel", { defaultValue: "Default deductions" }), formData.defaultDeductions],
    ];
    for (const [label, value] of moneyChecks) {
      const moneyError = validateMoney(value, label, t);
      if (moneyError) {
        toast.error(moneyError);
        return;
      }
    }
    const commissionIssue = validateCommission(formData.commissionRate, t);
    if (commissionIssue) {
      toast.error(commissionIssue);
      return;
    }
    const paymentMethod = String(formData.paymentMethod ?? "cash");
    const wallet = String(formData.walletNumber ?? "").trim();
    if (paymentMethod === "wallet" && !wallet) {
      toast.error(t("hr.toastWalletRequired"));
      return;
    }
    if (wallet) {
      const walletError = validatePhone(wallet, t);
      if (walletError) {
        toast.error(t("hr.toastWalletInvalid", { error: walletError }));
        return;
      }
    }
    const bank = String(formData.bankAccount ?? "").trim();
    if (paymentMethod === "bank" && !bank) {
      toast.error(t("hr.toastBankRequired"));
      return;
    }
    if (bank) {
      const bankIssue = validateBankAccount(bank, t);
      if (bankIssue) {
        toast.error(bankIssue);
        return;
      }
    }
    try {
      setIsActionLoading(true);
      /*
        Duplicate check before the write: a server-side rejection mid-save would
        leave the form half-applied. Query rather than read the roster prop,
        because the roster on screen may be filtered or paginated and would
        miss a number held by someone else. The scan itself lives in the API
        layer (`findIdentityConflicts`); the server's 409 stays the final word.
      */
      try {
        const { phoneConflict, nationalIdConflict } = await findIdentityConflicts({
          phone: formData.phonePrimary,
          nationalIdDigits: idAnalysis.digits,
          excludeId: editingEmp?.id,
        });
        if (phoneConflict) {
          toast.error(
            t("hr.toastPhoneDuplicate", {
              name: phoneConflict.name,
              id: phoneConflict.id ? ` (${t("hr.idShort")} ${phoneConflict.id})` : "",
            }),
          );
          return;
        }
        if (nationalIdConflict) {
          toast.error(
            t("hr.toastNationalIdDuplicate", {
              name: nationalIdConflict.name,
              id: nationalIdConflict.id ? ` (${t("hr.idShort")} ${nationalIdConflict.id})` : "",
            }),
          );
          return;
        }
      } catch {
        // Roster unavailable: let the save proceed and let the server decide,
        // rather than blocking a valid entry on a failed read.
      }
      const payload = buildEmployeePayload(formData, {
        nationalIdDigits: idAnalysis.digits,
        isEditing: Boolean(editingEmp),
      });

      let empId;
      if (editingEmp) {
        await updateEmployee(editingEmp.id as string | number, payload);
        empId = editingEmp.id;
        toast.success(t("hr.toastEmployeeUpdated"));
      } else {
        const created = await createEmployee(payload);
        empId = created.id;
        toast.success(t("hr.toastEmployeeAdded"));
      }

      // Save services (backend also handles inline, but keep for compatibility)
      if (Array.isArray((formData.serviceIds ?? [])) && (formData.serviceIds ?? []).length > 0) {
        try {
          await syncEmployeeServices(empId, formData.serviceIds ?? []);
        } catch (_e) {
          console.warn("Services sync failed, but employee was saved:", _e);
        }
      } else if (Array.isArray((formData.serviceIds ?? [])) && (formData.serviceIds ?? []).length === 0 && editingEmp) {
        try {
          await syncEmployeeServices(empId, []);
        } catch (_e) {
          // ignore
        }
      }

      setIsModalOpen(false);
      // The record now exists, so the local copy is both redundant and a hazard:
      // resuming it later would create the same person twice.
      clearDraftState();
      fetchEmployees();
    } catch (_error) {
      const apiErr = _error as { response?: { data?: { detail?: unknown } }; message?: string };
      const detail = apiErr?.response?.data?.detail;
      let text = "";
      if (Array.isArray(detail)) text = detail.map((m) => m?.msg || m?.detail || JSON.stringify(m)).join(" | ");
      else if (typeof detail === "string") text = detail;
      else text = apiErr?.message || "";
      toast.error(text || t("hr.toastSaveFailed"));
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleToggleStatus = async () => {
    if (!deleteTarget) return;
    try {
      setIsActionLoading(true);
      const nextStatus =
        deleteTarget.status === "active" ? "suspended" : "active";
      await updateEmployee(deleteTarget.id as string | number, { status: nextStatus });
      toast.success(
        nextStatus === "suspended"
          ? t("hr.toastStatusLeave")
          : t("hr.toastStatusReturn"),
      );
      setDeleteTarget(null);
      fetchEmployees();
    } catch (_error) {
      toast.error(t("hr.toastStatusUpdateFailed"));
    } finally {
      setIsActionLoading(false);
    }
  };

  /**
   * Open the archive dialog and read what it would touch, in the same action.
   * The count of bookings still in that person's name is the one fact that
   * changes the decision, and asking for it after the owner pressed archive is
   * too late to be anything but a surprise.
   */
  const openArchive = useCallback((emp: EmployeeRecord) => {
    setArchiveTarget(emp);
    setArchiveForm(EMPTY_ARCHIVE_FORM);
    setArchiveImpact(null);
    getArchiveImpact(emp.id as string | number)
      .then(setArchiveImpact)
      .catch(() => setArchiveImpact(null));
  }, []);

  /**
   * Move an employee to the archive: they left the salon (resigned). The row
   * keeps its history, and the archive keeps the date, the reason and the name
   * of whoever decided.
   *
   * The `showInPos` / `showInBooking` switches are deliberately not touched.
   * Archiving used to flip both off "so a return starts clean", but every
   * operational surface already filters on `status` and `is_active`, so the
   * wipe hid nothing extra -- and restore never flipped them back, so an
   * employee who came back was invisible at the till and on the booking site
   * until someone found the two switches again.
   */
  const handleArchiveEmployee = async () => {
    if (!archiveTarget) return;
    try {
      setIsActionLoading(true);
      await archiveEmployee(archiveTarget.id as string | number, {
        reason: archiveForm.reason || null,
        effectiveDate: archiveForm.effectiveDate || null,
      });
      toast.success(t("hr.archivedToast"));
      setArchiveTarget(null);
      setArchiveImpact(null);
      fetchEmployees();
    } catch (_error) {
      const detail = (_error as { response?: { data?: { detail?: unknown } } })
        ?.response?.data?.detail;
      toast.error(
        typeof detail === "string" ? detail : t("hr.archiveFailedToast"),
      );
    } finally {
      setIsActionLoading(false);
    }
  };

  const currentBlueprint =
    JOB_TITLE_BLUEPRINTS[formData.jobTitle ?? ""] || JOB_TITLE_BLUEPRINTS.other;

  return {
    activeTab,
    setActiveTab,
    isModalOpen,
    setIsModalOpen,
    editingEmp,
    setEditingEmp,
    deleteTarget,
    setDeleteTarget,
    archiveTarget,
    setArchiveTarget,
    archiveImpact,
    archiveForm,
    setArchiveForm,
    openArchive,
    formData,
    setFormData,
    imagePreview,
    setImagePreview,
    uploading,
    isActionLoading,
    customJobTitle,
    setCustomJobTitle,
    DYNAMIC_TABS,
    hiddenSteps,
    stepIssues,
    goNext,
    draftOffer,
    draftSavedAt,
    saveDraft,
    resumeDraft,
    dismissDraft,
    keepDraftOnClose,
    currentBlueprint,
    handleImageChange,
    applyJobTitleDefaults,
    openCreate,
    openEdit,
    handleSubmit,
    handleToggleStatus,
    handleArchiveEmployee,
  };
}
