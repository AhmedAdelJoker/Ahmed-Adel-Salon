import { motion, AnimatePresence } from "framer-motion";
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  Clock,
  FileClock,
  Info,
  Pencil,
  Phone,
  Save,
  Sparkles,
  User,
  UserPlus,
  X,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/core/utils";
import { staticURL } from "@/services/api";
import { getIntlLocale } from "@/lib/format/locale";
import { describeDraftAge } from "@/features/hr/utils/draft";
import { issuesForStep } from "@/features/hr/utils/formIssues";
import { blueprintText, formatEmployeeMoney } from "@/features/hr/utils/helpers";
import type { useEmployeeForm } from "@/features/hr/hooks/useEmployeeForm";
import type { useEmployeeDocuments } from "@/features/hr/hooks/useEmployeeDocuments";
import type { EmployeeRecord } from "@/types/employee";
import type { ServiceRecord } from "@/types/catalog";
import PersonalTab from "./form/PersonalTab";
import WorkTab from "./form/WorkTab";
import SkillsTab from "./form/SkillsTab";
import FinancialTab from "./form/FinancialTab";
import AssistantTab from "./form/AssistantTab";
import SystemTab from "./form/SystemTab";
import DocumentsTab from "./form/DocumentsTab";
import ReviewTab from "./form/ReviewTab";

type EmployeeWizardProps = {
  form: ReturnType<typeof useEmployeeForm>;
  allServices: ServiceRecord[];
  employees: EmployeeRecord[];
  documents: {
    employeeDocs: ReturnType<typeof useEmployeeDocuments>["employeeDocs"];
    docLoading: boolean;
    setDocLoading: ReturnType<typeof useEmployeeDocuments>["setDocLoading"];
    onRefreshDocs: (id: string | number) => void;
  };
};

/**
 * The create/edit wizard dialog, extracted from the roster page.
 *
 * The page owns the roster (data, filters, list); this component owns the
 * half-filled form — live preview, stepper, draft offer and the step
 * content — driven entirely by the shared `useEmployeeForm` state object
 * the profile edit page also uses.
 */
export default function EmployeeWizard({
  form,
  allServices,
  employees,
  documents,
}: EmployeeWizardProps) {
  const { t, i18n } = useTranslation("owner");
  const locale = getIntlLocale(i18n.resolvedLanguage || i18n.language || "ar");
  const {
    activeTab,
    setActiveTab,
    isModalOpen,
    setIsModalOpen,
    editingEmp,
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
    handleSubmit,
  } = form;
  const {
    employeeDocs,
    docLoading,
    setDocLoading,
    onRefreshDocs: fetchDocuments,
  } = documents;
  const blueprint = blueprintText(formData.jobTitle, t);

  const renderTabContent = () => {
    switch (activeTab) {
      case "personal":
        return (
          <PersonalTab
            formData={formData}
            setFormData={setFormData}
            imagePreview={imagePreview}
            setImagePreview={setImagePreview}
            uploading={uploading}
            onImageChange={handleImageChange}
            blueprint={{ title: blueprint.title }}
          />
        );
      case "work":
        return (
<WorkTab
              formData={formData}
              setFormData={setFormData}
              customJobTitle={customJobTitle}
              setCustomJobTitle={setCustomJobTitle}
              applyJobTitleDefaults={applyJobTitleDefaults}
              hiddenSteps={hiddenSteps}
            />
        );
      case "skills":
        return (
          <SkillsTab
            allServices={allServices}
            formData={formData}
            setFormData={setFormData}
          />
        );
      case "financial":
        return (
          <FinancialTab formData={formData} setFormData={setFormData} />
        );
      case "assistant":
        return (
          <AssistantTab
            formData={formData}
            setFormData={setFormData}
            employees={employees}
          />
        );
      case "system":
        return (
          <SystemTab
            formData={formData}
            setFormData={setFormData}
            editingEmp={editingEmp}
          />
        );
      case "documents":
        return (
          <DocumentsTab
            editingEmp={editingEmp}
            employeeDocs={employeeDocs}
            docLoading={docLoading}
            setDocLoading={setDocLoading}
            onRefreshDocs={(id) => {
              if (id != null) fetchDocuments(id);
            }}
          />
        );
      case "review":
        return (
          <ReviewTab
            formData={formData}
            blueprint={{ title: blueprint.title }}
            onSubmit={handleSubmit}
            isActionLoading={isActionLoading}
            isEditing={!!editingEmp}
          />
        );
      default:
        return null;
    }
  };

  return (
    <>
      {/* ═══ EMPLOYEE WIZARD MODAL ═══ */}
      <Dialog open={isModalOpen} onOpenChange={(open) => {
            // Only on the way shut, and only for a half-filled new hire: an
            // edit has the saved row, so nothing would be lost.
            if (!open) keepDraftOnClose();
            setIsModalOpen(open);
          }}>
        <DialogContent
          className="flex h-[100dvh] sm:h-[94vh] w-[100vw] sm:w-[96vw] max-w-350 flex-col overflow-hidden rounded-none sm:rounded-[2rem] border-0 bg-raised p-0 shadow-[0_50px_150px_-30px_rgba(0,0,0,0.4)]"
        >
          {/* Header */}
          <div className="flex items-center justify-between border-b border-line bg-raised/60 px-4 sm:px-8 py-4 sm:py-6 backdrop-blur-xl shrink-0">
            <div className="flex items-center gap-5">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-accent text-white shadow-xl shadow-accent/20">
                {editingEmp ? (
                  <Pencil size={24} strokeWidth={3} />
                ) : (
                  <UserPlus size={24} strokeWidth={3} />
                )}
              </div>
              {/*
                Close the form halfway through and everything typed is gone:
                name, phone, salary, commission, a password. Offer the way back
                in rather than making the owner remember and retype it.
              */}
              {draftOffer && (
                <div className="rounded-2xl border border-accent/25 bg-accent-soft/60 p-4">
                  <div className="flex items-start gap-3">
                    <FileClock size={20} className="mt-0.5 shrink-0 text-accent" />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-black text-content">
                        {t("hr.draftFound")}
                      </p>
                      <p className="mt-0.5 text-xs font-bold leading-relaxed text-content-secondary">
                        {draftOffer.formData.fullName
                          ? t("hr.draftOffer", { name: String(draftOffer.formData.fullName) })
                          : t("hr.draftOfferFallback")}
                        {t("hr.draftAge", { age: describeDraftAge(draftOffer.savedAt, t) })}
                      </p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <Button
                          size="sm"
                          onClick={resumeDraft}
                          className="rounded-xl font-black"
                        >
                          {t("hr.resumeDraft")}
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={dismissDraft}
                          className="rounded-xl font-black"
                        >
                          {t("hr.discardDraft")}
                        </Button>
                      </div>
                    </div>
                  </div>
                </div>
              )}
              <div>
                <DialogTitle className="text-2xl font-black text-content tracking-tight">
                  {editingEmp ? t("hr.editEmployee") : t("hr.newEmployee")}
                </DialogTitle>
                <DialogDescription className="text-xs font-bold text-content-secondary uppercase tracking-[0.2em]">
                  {editingEmp ? formData.fullName : t("hr.newEmployeeDesc")}
                </DialogDescription>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setIsModalOpen(false)}
              aria-label={t("hr.close")}
              className="flex h-12 w-12 items-center justify-center rounded-2xl bg-sunken text-content-secondary transition-all hover:bg-danger-soft hover:text-danger focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <X size={24} strokeWidth={3} aria-hidden="true" />
            </button>
          </div>

          <div className="flex flex-1 overflow-hidden">
            {/* LEFT: Live Preview - Professional & Responsive */}
            <aside className="hidden w-[380px] xl:flex flex-col border-e border-line bg-gradient-to-b from-card to-soft/30 p-6 lg:p-8 backdrop-blur-md overflow-y-auto custom-scrollbar">
              <div className="mb-6 text-center">
                <div className="inline-flex items-center gap-2 rounded-full bg-accent/10 border border-accent/15 px-3 py-1">
                  <div className="h-2 w-2 rounded-full bg-success animate-pulse" />
                  <span className="text-xs font-black text-accent uppercase tracking-[0.2em]">{t("hr.livePreview")}</span>
                </div>
                <p className="mt-3 text-xs font-bold text-content-secondary">{t("hr.livePreviewDesc")}</p>
              </div>

              <div className={cn("relative overflow-hidden rounded-[2rem] border bg-raised shadow-xl", currentBlueprint.cardBg)}>
                <div className={cn("absolute inset-x-0 top-0 h-1", currentBlueprint.accent)} />
                <div className={cn("absolute -end-12 -top-12 h-40 w-40 rounded-full opacity-[0.07]", currentBlueprint.accent)} />
                <div className="relative z-10 flex flex-col items-center gap-5 p-7">
                  <div className="relative">
                    {/* Decorative ring */}
                    <div className="absolute inset-0 rounded-[1.7rem] bg-gradient-to-br from-accent/20 to-transparent blur-xl" />
                    <div className="relative rounded-[1.6rem] p-1.5 bg-raised shadow-xl ring-1 ring-border/50">
                      <div className="h-28 w-28 rounded-[1.3rem] overflow-hidden bg-sunken flex items-center justify-center">
                        {imagePreview || formData.profileImageUrl ? (
                          <img src={imagePreview || (formData.profileImageUrl?.startsWith("http") ? formData.profileImageUrl : `${staticURL}${formData.profileImageUrl}`)} alt={formData.fullName || t("hr.employeeImage")} className="h-full w-full object-cover" onError={(e)=> { e.currentTarget.style.display='none'; setImagePreview(null); }} />
                        ) : (
                          <div className="flex flex-col items-center gap-1 text-content-secondary/40">
                            <User size={32} strokeWidth={1.5} />
                            <span className="text-xs font-black uppercase">{t("hr.noImage")}</span>
                          </div>
                        )}
                      </div>
                    </div>
                    <div className={cn("absolute -bottom-1.5 -end-1.5 h-7 w-7 rounded-full border-[3px] border-card shadow-md flex items-center justify-center text-white", formData.status === "active" ? "bg-success" : formData.status === "suspended" ? "bg-warning" : "bg-danger") }>
                      {formData.status === "active" ? <CheckCircle2 size={14} strokeWidth={3} /> : formData.status === "suspended" ? <Clock size={14} strokeWidth={3} /> : <X size={14} strokeWidth={3} />}
                    </div>
                  </div>
                  <div className="text-center space-y-2 w-full">
                    <h4 className="text-[18px] font-black text-content tracking-tight line-clamp-1 px-2">
                      {formData.fullName || t("hr.employeeName")}
                    </h4>
                    <div className="flex items-center justify-center">
                      <Badge className={cn("rounded-full px-3.5 py-1 text-xs font-black tracking-widest border shadow-sm", currentBlueprint.badgeClass)}>
                        {blueprint.title}
                      </Badge>
                    </div>
                    {formData.phonePrimary && (
                      <div className="flex items-center justify-center gap-1.5 text-xs font-bold text-content-secondary" dir="ltr">
                        <Phone size={12} className="text-accent" /> {formData.phonePrimary}
                      </div>
                    )}
                  </div>

                  <div className="w-full grid grid-cols-2 gap-2.5 pt-5 border-t border-line/60">
                    <div className="rounded-2xl bg-sunken border border-line/50 p-3 text-center">
                      <div className="text-xs font-black text-content-secondary mb-1">{t("hr.statusLabel")}</div>
                      <div className="flex items-center justify-center gap-1.5">
                        <div className={cn("h-2 w-2 rounded-full", formData.status==="active"?"bg-success animate-pulse":formData.status==="suspended"?"bg-warning":"bg-danger")} />
                        <span className="text-xs font-black text-content">{formData.status==="active"?t("hr.statusActive"):formData.status==="suspended"?t("hr.statusSuspended"):t("hr.statusArchived")}</span>
                      </div>
                    </div>
                    <div className="rounded-2xl bg-sunken border border-line/50 p-3 text-center">
                      <div className="text-xs font-black text-content-secondary mb-1">{t("hr.salaryLabel")}</div>
                      <div className="text-xs font-black tabular-nums text-content">
                        {formatEmployeeMoney(
                          formData.baseSalary || 0,
                          locale,
                          i18n.resolvedLanguage || i18n.language,
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="w-full grid grid-cols-3 gap-1.5">
                    {[
                      {k:"POS", v:formData.showInPos, label:t("hr.rolePos")},
                      {k:"Booking", v:formData.showInBooking, label:t("hr.roleBooking")},
                      {k:"Login", v:formData.hasLoginAccount, label:t("hr.roleLogin")},
                    ].map((f) => (
                      <div key={f.k} className={cn("flex flex-col items-center gap-1 py-2.5 rounded-xl border text-xs font-black transition-all", f.v ? "bg-accent border-accent text-white shadow-md" : "bg-sunken border-line text-content-secondary/50")}>
                        <span className="tracking-widest">{f.k}</span>
                        {f.v ? <CheckCircle2 size={12} strokeWidth={2.5} /> : <X size={12} strokeWidth={2.5} />}
                        <span className="text-[7px] opacity-80">{f.label}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="mt-6 space-y-5">
                <div className="space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-black text-content-secondary">
                    <div className="h-6 w-6 rounded-lg bg-accent/10 flex items-center justify-center text-accent"><Sparkles size={12} /></div> {t("hr.rolePriorities")}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {blueprint.focus.map((f) => (
                      <span key={f} className="inline-flex items-center gap-1 rounded-full bg-raised border border-line px-2.5 py-1 text-xs font-bold text-content shadow-sm">
                        <span className="h-1.5 w-1.5 rounded-full bg-accent" /> {f}
                      </span>
                    ))}
                  </div>
                </div>
                <div className="rounded-2xl border border-line bg-sunken p-4 shadow-sm relative overflow-hidden">
                  <div className="absolute -end-6 -top-6 h-20 w-20 rounded-full bg-accent/5" />
                  <div className="relative flex items-center gap-2.5 mb-2">
                    <div className="h-7 w-7 rounded-lg bg-accent/10 text-accent flex items-center justify-center"><Building2 size={14} /></div>
                    <span className="text-xs font-black text-content-secondary">{t("hr.roleSummary")}</span>
                  </div>
                  <p className="relative text-xs font-medium leading-relaxed text-content line-clamp-3">{blueprint.summary}</p>
                </div>
                {formData.bioAr && (
                  <div className="rounded-2xl border border-line bg-raised p-4">
                    <div className="text-xs font-black text-content-secondary mb-2">{t("hr.professionalBio")}</div>
                    <p className="text-xs font-bold leading-relaxed text-content line-clamp-3">“{formData.bioAr}”</p>
                  </div>
                )}
              </div>
            </aside>

            {/* CENTER: Form Content */}
            <main className="flex-1 overflow-y-auto bg-raised/50 p-4 sm:p-8 lg:p-10 custom-scrollbar relative flex flex-col">
              {/* Mobile Stepper */}
              <div className="xl:hidden mb-6 -mx-1">
                <div className="flex items-center gap-2 overflow-x-auto pb-2 no-scrollbar px-1">
                  {DYNAMIC_TABS.map((tab, idx) => {
                    const isActive = activeTab === tab.id;
                    const isPast = DYNAMIC_TABS.findIndex((t) => t.id === activeTab) > idx;
                    const problems = issuesForStep(stepIssues, tab.id);
                    return (
                      <button key={tab.id} onClick={() => setActiveTab(tab.id)} title={problems[0]} className={cn("flex items-center gap-2 px-3 py-2.5 rounded-xl border text-xs font-black whitespace-nowrap transition-all shrink-0", isActive ? "bg-accent text-white border-accent shadow-md" : isPast ? "bg-success-soft text-success border-success/20" : "bg-raised text-content-secondary border-line")}>
                        {isPast ? <CheckCircle2 size={14} /> : <tab.icon size={14} />} {tab.label}
                        {problems.length > 0 && (
                          <span className={cn("h-2 w-2 rounded-full", isActive ? "bg-white" : "bg-danger")} aria-hidden="true" />
                        )}
                      </button>
                    );
                  })}
                </div>
                {/* Mobile Live Preview collapsed */}
                <div className="mt-4 rounded-2xl border border-line bg-raised p-4 flex items-center gap-4">
                  <div className="h-14 w-14 rounded-xl overflow-hidden bg-sunken flex items-center justify-center shrink-0 ring-1 ring-border">
                    {imagePreview || formData.profileImageUrl ? (
                      <img src={imagePreview || (formData.profileImageUrl?.startsWith("http") ? formData.profileImageUrl : `${staticURL}${formData.profileImageUrl}`)} alt="preview" className="h-full w-full object-cover" onError={(e) => { e.currentTarget.style.display = "none"; }} />
                    ) : (
                      <User size={20} className="text-content-secondary/40" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-black text-content truncate">{formData.fullName || t("hr.noName")}</div>
                    <div className="text-xs font-bold text-accent">{blueprint.title}</div>
                    <div className="flex gap-1 mt-1">
                      <span className={cn("text-xs px-1.5 py-0.5 rounded-full font-black border", formData.status==="active"?"bg-success text-white border-success":formData.status==="suspended"?"bg-warning text-white border-warning":"bg-danger text-white border-danger")}>{formData.status==="active"?t("hr.statusActive"):formData.status==="suspended"?t("hr.statusSuspended"):t("hr.statusArchived")}</span>
                      <span className="text-xs px-1.5 py-0.5 rounded-full bg-sunken border border-line font-bold tabular-nums text-content-secondary">
                        {formatEmployeeMoney(
                          formData.baseSalary || 0,
                          locale,
                          i18n.resolvedLanguage || i18n.language,
                        )}
                      </span>
                    </div>
                  </div>
                  <div className="text-xs font-black text-content-secondary">{Math.round(((DYNAMIC_TABS.findIndex(t=>t.id===activeTab)+1)/DYNAMIC_TABS.length)*100)}%</div>
                </div>
              </div>

              <div className="flex-1 max-w-2xl mx-auto w-full">
                <AnimatePresence>
                  <motion.div
                    key={activeTab}
                    initial={{ opacity: 0, scale: 0.98, x: 20 }}
                    animate={{ opacity: 1, scale: 1, x: 0 }}
                    exit={{ opacity: 0, scale: 0.98, x: -20 }}
                    transition={{ duration: 0.3, ease: "easeOut" }}
                  >
                    {renderTabContent()}
                  </motion.div>
                </AnimatePresence>
              </div>

              {/* Wizard Footer Navigation */}
              <div className="mt-8 sm:mt-12 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 border-t border-line pt-6 sm:pt-8 max-w-2xl mx-auto w-full">
                <Button
                  variant="outline"
                  onClick={() => {
                    const idx = DYNAMIC_TABS.findIndex((t) => t.id === activeTab);
                    if (idx > 0) setActiveTab(DYNAMIC_TABS[idx - 1].id);
                  }}
                  disabled={DYNAMIC_TABS.findIndex((t) => t.id === activeTab) === 0}
                  className="h-11 sm:h-12 px-6 sm:px-8 rounded-xl font-black text-xs order-2 sm:order-1"
                >
                  <ArrowRight size={16} className="ms-2" /> {t("hr.prev")}
                </Button>
                <div className="hidden sm:flex items-center gap-2 order-2">
                  {DYNAMIC_TABS.map((tab) => (
                    <div key={tab.id} className={cn("h-1.5 rounded-full transition-all duration-300", activeTab === tab.id ? "w-8 bg-accent" : "w-1.5 bg-border")} />
                  ))}
                </div>
                {activeTab !== "review" ? (
                  <Button
                    onClick={goNext}
                    className="h-11 sm:h-12 px-6 sm:px-8 rounded-xl bg-accent text-white font-black text-xs order-1 sm:order-3"
                  >
                    {t("hr.next")} <ArrowLeft size={16} className="me-2" />
                  </Button>
                ) : (
                  <div className="hidden sm:block w-[100px] order-3" />
                )}
              </div>
              {/*
                The way out that does not lose the work. Offered only for a new
                hire: an edit already has a saved row to fall back on, so a local
                copy here would only risk restoring stale data over a newer one.
              */}
              {!editingEmp && activeTab !== "review" && (
                <div className="mt-4 flex flex-col sm:flex-row items-center justify-center gap-2">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={saveDraft}
                    className="rounded-xl font-black text-xs text-content-secondary"
                  >
                    <Save size={14} className="ms-2" />
                    {t("hr.saveDraft")}
                  </Button>
                  {draftSavedAt && (
                    <span className="text-xs font-bold text-content-secondary">
                      {t("hr.draftSaved", { age: describeDraftAge(draftSavedAt, t) })}
                    </span>
                  )}
                </div>
              )}
              {/*
                The approval button moved onto the review step, so the phone no
                longer needs a second one pinned here — it was a duplicate of
                the same action, and on the review step both showed at once.
              */}
              <div className="xl:hidden mt-6">
                {activeTab !== "review" && (
                  <p className="text-center text-xs font-bold text-content-secondary">
                    {t("hr.completeSteps")}
                  </p>
                )}
              </div>
            </main>

            {/* RIGHT: Step Progress Sidebar */}
            <nav className="hidden w-80 flex-col border-s border-line bg-raised/80 p-10 backdrop-blur-md xl:flex">
              <div className="mb-10 space-y-2">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-black text-content-secondary uppercase tracking-[0.3em]">
                    {t("hr.stepsTitle")}
                  </div>
                  <div className="text-xs font-black text-accent tabular-nums">
                    {Math.round(
                      ((DYNAMIC_TABS.findIndex((t) => t.id === activeTab) + 1) /
                        DYNAMIC_TABS.length) *
                        100,
                    )}%
                  </div>
                </div>
                <div className="h-1.5 w-full rounded-full bg-sunken overflow-hidden">
                  <div
                    className="h-full rounded-full bg-accent transition-all duration-300"
                    style={{
                      width: `${Math.round(((DYNAMIC_TABS.findIndex((t) => t.id === activeTab) + 1) / DYNAMIC_TABS.length) * 100)}%`,
                    }}
                  />
                </div>
              </div>

              <div className="relative space-y-2">
                <div className="absolute start-5.75 top-4 bottom-4 w-px bg-border/40" />
                {DYNAMIC_TABS.map((tab, idx) => {
                  const isActive = activeTab === tab.id;
                  const isPast =
                    DYNAMIC_TABS.findIndex((t) => t.id === activeTab) > idx;
                  /*
                    A red dot instead of a silent step: the step that holds the
                    mistake is visible from anywhere in the wizard, and its
                    title carries the message for the mouse.
                  */
                  const problems = issuesForStep(stepIssues, tab.id);
                  return (
                    <button
                      key={tab.id}
                      onClick={() => setActiveTab(tab.id)}
                      title={problems[0]}
                      className={cn(
                        "group relative z-10 flex w-full items-center gap-4 rounded-2xl p-3 transition-all",
                        isActive
                          ? "bg-raised shadow-xl shadow-border/50"
                          : "hover:bg-raised/50",
                      )}
                    >
                      <div
                        className={cn(
                          "relative flex h-12 w-12 shrink-0 items-center justify-center rounded-xl transition-all",
                          isActive
                            ? "bg-accent text-white shadow-lg shadow-accent/20 scale-110"
                            : isPast
                              ? "bg-success text-white"
                              : "bg-sunken text-content-secondary/40",
                        )}
                      >
                        {isPast ? (
                          <CheckCircle2 size={18} strokeWidth={3} />
                        ) : (
                          <tab.icon size={18} strokeWidth={isActive ? 3 : 2} />
                        )}
                        {problems.length > 0 && (
                          <span
                            className="absolute -top-1 -end-1 h-3.5 w-3.5 rounded-full border-2 border-card bg-danger"
                            aria-hidden="true"
                          />
                        )}
                      </div>
                      <div className="text-start">
                        <div
                          className={cn(
                            "text-xs font-black transition-colors",
                            isActive ? "text-accent" : "text-content-secondary",
                          )}
                        >
                          {tab.label}
                        </div>
                        {isActive && (
                          <div className="text-xs font-bold text-content-secondary/60 uppercase">
                            {t("hr.inProgress")}
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/*
                The approval button now lives on the review step itself, where
                the owner is looking when they decide. It used to sit here too,
                disabled until `review`, which made two buttons for one action
                and left the phone with no visible way to finish.
              */}
              <div className="mt-auto pt-10">
                {/*
                  Steps come and go with the job title. Say which ones dropped
                  and why: a stepper that silently loses entries reads as a
                  bug, and the owner filling the form has no way to tell a
                  deliberate skip from a lost one.
                */}
                {hiddenSteps.length > 0 && (
                  <div className="mb-6 rounded-2xl border border-line/60 bg-sunken/60 p-3.5">
                    <p className="flex items-center gap-1.5 text-xs font-black text-content-secondary">
                      <Info size={12} className="shrink-0" />
                      {t("hr.notApplicable")}
                    </p>
                    <ul className="mt-2 space-y-2">
                      {hiddenSteps.map((step) => (
                        <li key={step.id} className="text-xs leading-relaxed">
                          <span className="font-bold text-content-secondary-foreground line-through decoration-muted/40">
                            {step.label}
                          </span>
                          <span className="block text-content-secondary/70">{step.reason}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {activeTab !== "review" && (
                  <p className="text-center text-xs font-bold text-content-secondary-foreground animate-pulse">
                    {t("hr.completeSteps")}
                  </p>
                )}
              </div>
            </nav>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
