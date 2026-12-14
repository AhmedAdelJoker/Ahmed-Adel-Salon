import { CheckCircle2 } from "lucide-react";
import {
  hiddenFormSteps,
  visibleFormTabs,
  type FormStep,
} from "@/features/hr/utils/constants";

type Translator = (key: string, options?: Record<string, unknown>) => string;

const TAB_LABEL_KEYS: Record<string, string> = {
  personal: "hr.tabPersonal",
  work: "hr.tabWork",
  system: "hr.tabSystem",
  skills: "hr.tabSkills",
  financial: "hr.tabFinancial",
  assistant: "hr.tabAssistant",
  documents: "hr.tabDocuments",
};

/**
 * The wizard stepper for a job title: the role's visible steps (labels in
 * the reader's language) plus the review step pinned last. Pure — the hook
 * memoizes it on `[jobTitle, t]` exactly as the inline version did.
 */
export function getDynamicTabs(
  jobTitle: string | undefined | null,
  t: Translator,
): Array<FormStep & { id: string }> {
  const visible = visibleFormTabs(jobTitle).map((tab) => ({
    ...tab,
    label: t(TAB_LABEL_KEYS[tab.id] || "hr.reviewAndApprove", {
      defaultValue: tab.label,
    }),
  }));

  // Add Review step at the end
  return [
    ...visible,
    {
      id: "review" as const,
      label: t("hr.reviewAndApprove"),
      icon: CheckCircle2,
    },
  ] as Array<FormStep & { id: string }>;
}

const HIDDEN_STEP_KEYS: Record<string, string> = {
  skills: "hr.stepSkillsNotApplicable",
  assistant: "hr.stepAssistantNotApplicable",
};

const HIDDEN_TAB_KEYS: Record<string, string> = {
  skills: "hr.tabSkills",
  assistant: "hr.tabAssistant",
};

/**
 * The steps this job title does not ask for, with the reason for each, so
 * the wizard can explain the shrinking stepper instead of leaving a hole in
 * it.
 */
export function getHiddenSteps(jobTitle: string | undefined | null, t: Translator) {
  return hiddenFormSteps(jobTitle).map((s) => ({
    ...s,
    label: t(HIDDEN_TAB_KEYS[s.id] || s.id, { defaultValue: s.label }),
    reason: t(HIDDEN_STEP_KEYS[s.id] || "", { defaultValue: s.reason }),
  }));
}
