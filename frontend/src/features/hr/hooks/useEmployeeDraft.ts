import { useCallback, useState, type Dispatch, type SetStateAction } from "react";
import { defaultForm } from "@/features/hr/utils/constants";
import {
  clearEmployeeDraft,
  formIsWorthKeeping,
  readEmployeeDraft,
  writeEmployeeDraft,
  type EmployeeDraft,
} from "@/features/hr/utils/draft";
import type { EmployeeRecord } from "@/types/employee";

/**
 * The resumable-draft lifecycle of the employee form, extracted from
 * `useEmployeeForm` so it can be tested without the whole wizard.
 *
 * Closing a half-filled new-employee form is the case worth protecting.
 * Seven steps, a salary and a commission — all lost to a misclick on the X.
 * Only for a create: editing has the saved row to fall back on, and a stale
 * local copy silently overwriting a colleague's later correction is a worse
 * failure than retyping.
 *
 * `keepDraftOnClose` writes the *live* form, not whatever was last explicitly
 * saved. The work exists in component state whether or not anyone pressed
 * the button, and an owner who closes the dialog mid-way through has just
 * demonstrated that they mean to come back.
 */
export function useEmployeeDraft({
  editingEmp,
  formData,
  activeTab,
  customJobTitle,
  setFormData,
  setCustomJobTitle,
  setActiveTab,
  setIsModalOpen,
}: {
  editingEmp: EmployeeRecord | null;
  formData: EmployeeRecord;
  activeTab: string;
  customJobTitle: boolean;
  setFormData: Dispatch<SetStateAction<EmployeeRecord>>;
  setCustomJobTitle: Dispatch<SetStateAction<boolean>>;
  setActiveTab: Dispatch<SetStateAction<string>>;
  setIsModalOpen: Dispatch<SetStateAction<boolean>>;
}) {
  // A resume offer for an unfinished new-employee form, and when the current
  // draft was written (for the "saved" note beside the button).
  const [draftOffer, setDraftOffer] = useState<EmployeeDraft | null>(null);
  const [draftSavedAt, setDraftSavedAt] = useState<string | null>(null);

  const offerDraftIfAny = useCallback(() => {
    setDraftOffer(readEmployeeDraft());
  }, []);

  const keepDraftOnClose = useCallback(() => {
    if (editingEmp) return;
    if (!formIsWorthKeeping(formData as unknown as Record<string, unknown>, customJobTitle)) {
      return;
    }
    if (writeEmployeeDraft({ formData: formData as unknown as Record<string, unknown>, activeTab, customJobTitle })) {
      setDraftSavedAt(new Date().toISOString());
    }
  }, [editingEmp, formData, activeTab, customJobTitle]);

  const saveDraft = useCallback(() => {
    if (editingEmp) return false;
    const ok = writeEmployeeDraft({
      formData: formData as unknown as Record<string, unknown>,
      activeTab,
      customJobTitle,
    });
    if (ok) {
      setDraftSavedAt(new Date().toISOString());
      setDraftOffer(null);
      setIsModalOpen(false);
    }
    return ok;
  }, [editingEmp, formData, activeTab, customJobTitle, setIsModalOpen]);

  const resumeDraft = useCallback(() => {
    const draft = readEmployeeDraft();
    if (!draft) return;
    // Merge onto `defaultForm`, not onto whatever the form currently holds: a
    // field added to the form after the draft was written would otherwise stay
    // undefined and submit as `undefined`.
    setFormData({ ...defaultForm, ...draft.formData } as EmployeeRecord);
    setCustomJobTitle(draft.customJobTitle);
    setActiveTab(draft.activeTab || "personal");
    setIsModalOpen(true);
    setDraftOffer(null);
  }, [setFormData, setCustomJobTitle, setActiveTab, setIsModalOpen]);

  const dismissDraft = useCallback(() => {
    clearEmployeeDraft();
    setDraftOffer(null);
  }, []);

  const clearDraftState = useCallback(() => {
    clearEmployeeDraft();
    setDraftOffer(null);
    setDraftSavedAt(null);
  }, []);

  return {
    draftOffer,
    draftSavedAt,
    offerDraftIfAny,
    keepDraftOnClose,
    saveDraft,
    resumeDraft,
    dismissDraft,
    clearDraftState,
  };
}
