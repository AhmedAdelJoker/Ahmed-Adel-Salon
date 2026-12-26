import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { toast } from "react-hot-toast";
import {
  AlertTriangle,
  ArrowRight,
  CalendarDays,
  Clock,
  Eye,
  FileText,
  History,
  Pencil,
  Phone,
  Save,
  ShieldCheck,
  Users,
  Wallet,
} from "lucide-react";
import api, { staticURL } from "@/services/api";
import { adaptList } from "@/services/apiAdapter";
import { getIntlLocale } from "@/lib/format/locale";
import { cn } from "@/lib/core/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { EmployeePhoto } from "@/components/shared/EmployeePhoto";
import {
  ArchiveEmployeeDialog,
  OnboardingChecklist,
  AssistantTab,
  DocumentsTab,
  FinancialTab,
  PersonalTab,
  ReviewTab,
  SkillsTab,
  SystemTab,
  WorkTab,
  blueprintText,
  employmentTypeLabel,
  formatEmployeeDate,
  formatEmployeeMoney,
  isCustomJobTitleValue,
  jobTitleLabel,
  normalizeEmployeeRecord,
  tenureLabel,
  useEmployeeDocuments,
  useEmployeeForm,
} from "@/features/hr";
import { issuesForStep } from "@/features/hr/utils/formIssues";
import type { EmployeeRecord } from "@/types/employee";
import type {
  EmployeeActivityItem,
  EmployeeCompensationRecord,
  EmployeeContractRecord,
  OnboardingStepRecord,
} from "@/features/hr/types";
import {
  archiveEmployee,
  getEmployeeActivity,
  getEmployeeCompensations,
  getEmployeeContracts,
  getOnboardingSteps,
  setOnboardingStepStatus,
} from "@/features/hr/api/employees";
import type { ServiceRecord } from "@/types/catalog";

type PayrollSnapshot = {
  net_salary?: number | string;
  earned_base_salary?: number | string;
  commission_amount?: number | string;
  fixed_deductions?: number | string;
  auto_deduction?: number | string;
  advance_amount?: number | string;
  metrics?: { attendance_percent?: number; actual_days?: number; expected_days?: number };
};

const maskMiddle = (value?: string | null): string => {
  const text = String(value || "").trim();
  if (!text) return "—";
  return text.length > 3 ? `•••${text.slice(-3)}` : text;
};

/**
 * The employee file as a page: overview first (who they are, what they earn,
 * what is pending against them), then the same form tabs the HR wizard uses
 * as the edit surface. Replaces the full-screen wizard modal for edits —
 * refreshable, linkable, and back-button friendly. Creating stays in the
 * wizard on the roster page.
 */
export default function EmployeeProfile() {
  const { t, i18n } = useTranslation("owner");
  const locale = getIntlLocale(i18n.resolvedLanguage || i18n.language || "ar");
  const navigate = useNavigate();
  const { id } = useParams();
  const [searchParams] = useSearchParams();

  const [loadState, setLoadState] = useState<"loading" | "ready" | "failed">("loading");
  const [viewTab, setViewTab] = useState<string>(() =>
    searchParams.get("tab") === "edit" ? "personal" : "overview",
  );
  const [payroll, setPayroll] = useState<PayrollSnapshot | null>(null);
  const [payrollUnavailable, setPayrollUnavailable] = useState(false);
  const [penaltyTotal, setPenaltyTotal] = useState<number | null>(null);
  const [allServices, setAllServices] = useState<ServiceRecord[]>([]);
  const [roster, setRoster] = useState<EmployeeRecord[]>([]);
  const [archiving, setArchiving] = useState(false);
  const [activity, setActivity] = useState<EmployeeActivityItem[]>([]);
  const [contracts, setContracts] = useState<EmployeeContractRecord[]>([]);
  const [compensations, setCompensations] = useState<EmployeeCompensationRecord[]>([]);
  const [onboardingSteps, setOnboardingSteps] = useState<OnboardingStepRecord[]>([]);

  // The form hook reloads through this ref after every successful save so
  // the page keeps the current step instead of resetting to "personal".
  const reloadRef = useRef<() => Promise<void>>(async () => undefined);
  const form = useEmployeeForm(() => reloadRef.current());

  const {
    activeTab,
    setActiveTab,
    editingEmp,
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
    stepIssues,
    handleImageChange,
    applyJobTitleDefaults,
    handleSubmit,
    handleToggleStatus,
  } = form;

  const { employeeDocs, docLoading, setDocLoading, fetchDocuments } =
    useEmployeeDocuments();

  const loadEmployee = useCallback(async () => {
    if (!id) return;
    setLoadState("loading");
    try {
      const res = await api.get(`/employees/${id}`);
      const data = normalizeEmployeeRecord(res.data) as EmployeeRecord;
      form.setEditingEmp(data);
      form.setFormData(data);
      form.setCustomJobTitle(isCustomJobTitleValue(data.jobTitle));
      form.setImagePreview(
        data.profileImageUrl
          ? data.profileImageUrl.startsWith("http")
            ? data.profileImageUrl
            : `${staticURL}${data.profileImageUrl}`
          : null,
      );
      setLoadState("ready");
    } catch {
      setLoadState("failed");
    }
    // form setters are stable enough for a mount fetch; id is the trigger.
  }, [id]);

  useEffect(() => {
    reloadRef.current = async () => {
      const step = activeTabRef.current;
      await loadEmployee();
      setActiveTab(step);
    };
  });

  const activeTabRef = useRef(activeTab);
  useEffect(() => {
    activeTabRef.current = activeTab;
  }, [activeTab]);

  useEffect(() => {
    void loadEmployee();
  }, [loadEmployee]);

  // Overview context: expected net + this month's penalties (same optional
  // pattern as the quick view — a payroll failure hides tiles, not the file).
  useEffect(() => {
    if (!editingEmp?.id) return;
    let cancelled = false;
    const now = new Date();
    const monthStart = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`;
    const employeeId = editingEmp.id;
    void fetchDocuments(employeeId);
    void (async () => {
      const [payrollResult, penaltiesResult, activityResult, contractsResult, compensationsResult, onboardingResult] = await Promise.allSettled([
        api.get("/payroll/expected-net", { params: { employee_id: editingEmp.id } }),
        api.get("/barber-presence/penalties", {
          params: { employee_id: editingEmp.id, start_date: monthStart },
        }),
        getEmployeeActivity(employeeId),
        getEmployeeContracts(employeeId),
        getEmployeeCompensations(employeeId),
        getOnboardingSteps(employeeId),
      ]);
      if (cancelled) return;
      if (payrollResult.status === "fulfilled") {
        setPayroll(payrollResult.value.data as PayrollSnapshot);
        setPayrollUnavailable(false);
      } else {
        setPayrollUnavailable(true);
      }
      if (penaltiesResult.status === "fulfilled") {
        const rows = Array.isArray(penaltiesResult.value.data)
          ? penaltiesResult.value.data
          : [];
        setPenaltyTotal(
          rows
            .filter((row: any) => !row.is_excused)
            .reduce((sum: number, row: any) => sum + Number(row.penalty_amount || 0), 0),
        );
      }
      if (activityResult.status === "fulfilled") {
        setActivity(activityResult.value);
      }
      if (contractsResult.status === "fulfilled") {
        setContracts(contractsResult.value);
      }
      if (compensationsResult.status === "fulfilled") {
        setCompensations(compensationsResult.value);
      }
      if (onboardingResult.status === "fulfilled") {
        setOnboardingSteps(onboardingResult.value);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [editingEmp?.id]);

  // Documents load with their tab (mirror of the roster page).
  useEffect(() => {
    if (viewTab === "documents" && editingEmp) {
      void fetchDocuments(editingEmp.id);
    }
  }, [viewTab, editingEmp, fetchDocuments]);

  // Skills/assistant reference data loads only when its tab opens.
  useEffect(() => {
    if (viewTab === "skills" && allServices.length === 0) {
      void api
        .get("/services", { params: { limit: 1000 } })
        .then((res) => setAllServices((res.data?.items ?? res.data ?? []) as ServiceRecord[]))
        .catch(() => undefined);
    }
    if (viewTab === "assistant" && roster.length === 0) {
      void api
        .get("/employees", { params: { excludeStatus: "resigned", limit: 500 } })
        .then((res) =>
          setRoster(adaptList(res).map((row: any) => normalizeEmployeeRecord(row) as EmployeeRecord)),
        )
        .catch(() => undefined);
    }
  }, [viewTab, allServices.length, roster.length]);

  const blueprint = blueprintText(formData.jobTitle, t);
  const today = useMemo(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  }, []);
  const tenure = tenureLabel(editingEmp?.hireDate as string | null | undefined, today, t);

  const selectStep = useCallback(
    (stepId: string) => {
      setActiveTab(stepId);
      setViewTab(stepId);
    },
    [setActiveTab],
  );

  const confirmArchive = async () => {
    if (!editingEmp || archiving) return;
    setArchiving(true);
    try {
      await archiveEmployee(editingEmp.id as string | number, {
        reason: archiveForm.reason || null,
        effectiveDate: archiveForm.effectiveDate || null,
      });
      toast.success(t("hr.archivedToast"));
      setArchiveTarget(null);
      navigate("/manager/hr");
    } catch (error) {
      const detail = (error as { response?: { data?: { detail?: unknown } } })?.response
        ?.data?.detail;
      toast.error(typeof detail === "string" ? detail : t("hr.archiveFailedToast"));
    } finally {
      setArchiving(false);
    }
  };

  const renderStep = () => {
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
            hiddenSteps={form.hiddenSteps}
          />
        );
      case "skills":
        return <SkillsTab allServices={allServices} formData={formData} setFormData={setFormData} />;
      case "financial":
        return <FinancialTab formData={formData} setFormData={setFormData} />;
      case "assistant":
        return <AssistantTab formData={formData} setFormData={setFormData} employees={roster} />;
      case "system":
        return <SystemTab formData={formData} setFormData={setFormData} editingEmp={editingEmp} />;
      case "documents":
        return (
          <DocumentsTab
            editingEmp={editingEmp}
            employeeDocs={employeeDocs}
            docLoading={docLoading}
            setDocLoading={setDocLoading}
            onRefreshDocs={(docId) => fetchDocuments(docId)}
          />
        );
      case "review":
        return (
          <ReviewTab
            formData={formData}
            blueprint={{ title: blueprint.title }}
            onSubmit={handleSubmit}
            isActionLoading={isActionLoading}
            isEditing
          />
        );
      default:
        return null;
    }
  };

  if (loadState === "loading") {
    return (
      <div className="space-y-4 pb-16" role="status" aria-busy="true">
        <div className="h-36 animate-pulse rounded-2xl border border-line bg-sunken" />
        <div className="h-64 animate-pulse rounded-2xl border border-line bg-sunken" />
      </div>
    );
  }

  if (loadState === "failed" || !editingEmp) {
    return (
      <div className="flex flex-col items-center gap-4 rounded-2xl border border-danger-line bg-danger-bg p-10 text-center">
        <p className="text-sm font-black text-danger">{t("hr.fileLoadFailed")}</p>
        <Button variant="outline" className="rounded-xl" onClick={() => navigate("/manager/hr")}>
          <ArrowRight size={15} className="ms-1.5" aria-hidden="true" />
          {t("empArch.backToTeam")}
        </Button>
      </div>
    );
  }

  const statusVariant =
    editingEmp.status === "active"
      ? "success"
      : editingEmp.status === "suspended"
        ? "warning"
        : "secondary";

  const activityLabel = (action: string) =>
    action === "archive_employee"
      ? t("hr.archiveEmployeeAction")
      : action === "restore_employee"
        ? t("empArch.restoreTitle")
        : action;

  const facts: Array<[string, string]> = [
    [t("hr.jobTitleLabel"), jobTitleLabel(editingEmp.jobTitle, t)],
    [t("hr.employmentTypeLabel"), employmentTypeLabel(editingEmp.employmentType, t)],
    [t("hr.hireDateLabel"), formatEmployeeDate(editingEmp.hireDate, locale) || "—"],
    [t("hr.contractEndLabel"), formatEmployeeDate(editingEmp.contractEndDate, locale) || "—"],
    [t("empArch.colTenure"), tenure || "—"],
    [t("hr.departmentLabel"), editingEmp.department || "—"],
    [t("hr.cityLabel"), [editingEmp.governorate, editingEmp.city].filter(Boolean).join(" / ") || "—"],
    [t("hr.nationalIdLabel"), editingEmp.nationalId || "—"],
    [t("hr.birthDateLabel"), formatEmployeeDate(editingEmp.birthDate, locale) || "—"],
    [t("hr.paymentMethodLabel"), editingEmp.paymentMethod || "—"],
    [t("hr.walletLabel"), maskMiddle(editingEmp.walletNumber)],
    [t("hr.bankLabel"), maskMiddle(editingEmp.bankAccount)],
  ];

  const totalDeductions =
    Number(payroll?.fixed_deductions || 0) +
    Number(payroll?.auto_deduction || 0) +
    Number(payroll?.advance_amount || 0);

  const tiles = payrollUnavailable
    ? []
    : [
        {
          key: "net",
          label: t("hr.expectedNet"),
          value: payroll ? formatEmployeeMoney(payroll.net_salary, locale, i18n.resolvedLanguage || i18n.language) : "—",
        },
        {
          key: "base",
          label: t("hr.earnedBase"),
          value: payroll ? formatEmployeeMoney(payroll.earned_base_salary, locale, i18n.resolvedLanguage || i18n.language) : "—",
        },
        {
          key: "deductions",
          label: t("hr.totalDeductionsStat"),
          value: payroll ? formatEmployeeMoney(totalDeductions, locale, i18n.resolvedLanguage || i18n.language) : "—",
        },
        {
          key: "penalties",
          label: t("hr.monthPenalties"),
          value:
            penaltyTotal === null
              ? "—"
              : formatEmployeeMoney(penaltyTotal, locale, i18n.resolvedLanguage || i18n.language),
        },
      ];

  const handleToggleOnboarding = async (
    step: OnboardingStepRecord,
    next: "done" | "pending",
  ) => {
    if (!editingEmp?.id) return;
    const previous = onboardingSteps;
    setOnboardingSteps((prev) =>
      prev.map((s) =>
        s.id === step.id
          ? {
              ...s,
              status: next,
              completedAt: next === "done" ? new Date().toISOString() : null,
              completedById: next === "done" ? s.completedById : null,
            }
          : s,
      ),
    );
    try {
      const updated = await setOnboardingStepStatus(editingEmp.id, step.id, next);
      setOnboardingSteps((prev) => prev.map((s) => (s.id === step.id ? updated : s)));
    } catch {
      setOnboardingSteps(previous);
      toast.error(t("hr.onboardingUpdateFailed"));
    }
  };

  const attentionLimit = (days: number) => {
    const d = new Date(`${today}T00:00:00`);
    d.setDate(d.getDate() + days);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  const contractAttention =
    !!editingEmp.contractEndDate &&
    String(editingEmp.contractEndDate).slice(0, 10) <= attentionLimit(30);
  const docAttentionCount = employeeDocs.filter((doc) => {
    const record = doc as Record<string, unknown>;
    const expiry = String(record.expiryDate ?? record.expiry_date ?? "").slice(0, 10);
    return expiry !== "" && expiry <= attentionLimit(15);
  }).length;
  const showAttention = contractAttention || docAttentionCount > 0;

  const totalIssues = Object.values(form.stepIssues || {}).reduce(
    (sum: number, list: any) => sum + (Array.isArray(list) ? list.length : 0),
    0,
  );

  return (
    <div className="space-y-5 pb-24">
      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        variant="info"
        title={deleteTarget?.status === "active" ? t("hr.leaveTitle") : t("hr.returnTitle")}
        confirmText={
          deleteTarget?.status === "active" ? t("hr.leaveConfirm") : t("hr.returnConfirm")
        }
        description={
          deleteTarget?.status === "active"
            ? t("hr.leaveDesc", { name: deleteTarget?.fullName })
            : t("hr.returnDesc", { name: deleteTarget?.fullName })
        }
        onConfirm={handleToggleStatus}
        loading={isActionLoading}
      />

      <ArchiveEmployeeDialog
        open={!!archiveTarget}
        onOpenChange={(open) => {
          if (!open) setArchiveTarget(null);
        }}
        targetName={archiveTarget?.fullName}
        impact={archiveImpact}
        form={archiveForm}
        setForm={setArchiveForm}
        onConfirm={confirmArchive}
        loading={archiving}
      />

      {/* Header */}
      <div className="rounded-2xl border border-line bg-raised p-5 shadow-soft">
        <div className="flex flex-wrap items-start gap-4">
          <Button
            variant="ghost"
            size="sm"
            className="h-10 rounded-xl border border-line px-3 text-xs"
            onClick={() => navigate("/manager/hr")}
          >
            <ArrowRight size={14} className="ms-1.5" aria-hidden="true" />
            {t("empArch.backToTeam")}
          </Button>
          <EmployeePhoto
            imageUrl={editingEmp.profileImageUrl || editingEmp.profile_image_url}
            name={editingEmp.fullName}
            role={jobTitleLabel(editingEmp.jobTitle, t)}
            size="lg"
            shape="rounded"
            hintMissing={false}
          />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-black tracking-tight text-content">
                {editingEmp.fullName}
              </h1>
              <Badge variant={statusVariant as any}>
                {editingEmp.status === "active"
                  ? t("hr.statusActive")
                  : editingEmp.status === "suspended"
                    ? t("hr.statusSuspended")
                    : t("hr.statusArchived")}
              </Badge>
            </div>
            <p className="mt-1 text-sm font-bold text-content-secondary">
              {blueprint.title}
              {editingEmp.department ? ` • ${editingEmp.department}` : ""}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-bold text-content-secondary">
              {editingEmp.phonePrimary && (
                <span className="inline-flex items-center gap-1.5 tabular-nums" dir="ltr">
                  <Phone size={12} className="text-accent" aria-hidden="true" />
                  {editingEmp.phonePrimary}
                </span>
              )}
              <span className="inline-flex items-center gap-1.5 tabular-nums">
                <Wallet size={12} className="text-accent" aria-hidden="true" />
                {formatEmployeeMoney(editingEmp.baseSalary, locale, i18n.resolvedLanguage || i18n.language)}
                {Number(editingEmp.commissionRate || 0) > 0
                  ? ` + ${editingEmp.commissionRate}%`
                  : ""}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Eye size={12} className="text-accent" aria-hidden="true" />
                {[
                  editingEmp.showInPos ? t("hr.rolePos") : null,
                  editingEmp.showInBooking ? t("hr.roleBooking") : null,
                ]
                  .filter(Boolean)
                  .join(" • ") || "—"}
              </span>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              className="h-10 rounded-xl"
              onClick={() => navigate(`/attendance?employeeId=${editingEmp.id}`)}
            >
              <Clock size={14} className="ms-1.5" aria-hidden="true" />
              {t("hr.navAttendance")}
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-10 rounded-xl"
              onClick={() => navigate("/owner/payroll")}
            >
              <Wallet size={14} className="ms-1.5" aria-hidden="true" />
              {t("hr.navPayroll")}
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-10 rounded-xl"
              onClick={() => setDeleteTarget(editingEmp)}
            >
              {editingEmp.status === "active" ? t("hr.leaveTitle") : t("hr.returnTitle")}
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-10 rounded-xl text-danger hover:text-danger"
              onClick={() => openArchive(editingEmp)}
            >
              {t("hr.archiveEmployeeAction")}
            </Button>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1 overflow-x-auto rounded-2xl border border-line bg-sunken p-1" role="tablist" aria-label={editingEmp.fullName}>
        <button
          type="button"
          role="tab"
          aria-selected={viewTab === "overview"}
          onClick={() => setViewTab("overview")}
          className={cn(
            "inline-flex h-10 shrink-0 items-center gap-2 rounded-xl px-4 text-sm font-bold transition-colors",
            viewTab === "overview"
              ? "bg-raised text-content shadow-elev1"
              : "text-content-secondary hover:text-content",
          )}
        >
          <Users size={15} aria-hidden="true" />
          {t("hr.tabOverview")}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={viewTab === "edit"}
          onClick={() => selectStep(DYNAMIC_TABS[0]?.id ?? "personal")}
          className={cn(
            "inline-flex h-10 shrink-0 items-center gap-2 rounded-xl px-4 text-sm font-bold transition-colors",
            viewTab !== "overview"
              ? "bg-raised text-content shadow-elev1"
              : "text-content-secondary hover:text-content",
          )}
        >
          <Pencil size={15} aria-hidden="true" />
          {t("hr.tabEdit")}
          {totalIssues > 0 && (
            <span className="rounded-full bg-danger px-1.5 py-0.5 text-xs font-black tabular-nums text-white">
              {totalIssues}
            </span>
          )}
        </button>
      </div>

      {viewTab === "overview" ? (
        <div className="space-y-5">
          {showAttention && (
            <div
              role="status"
              className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-warning-line bg-warning-bg px-4 py-3 text-xs font-bold text-warning-content"
            >
              <AlertTriangle size={15} className="shrink-0 text-warning" aria-hidden="true" />
              <span>{t("hr.attentionTitle")}</span>
              {contractAttention && (
                <span>
                  {t("hr.attentionContractExpiring", {
                    date: formatEmployeeDate(editingEmp.contractEndDate, locale),
                  })}
                </span>
              )}
              {docAttentionCount > 0 && (
                <span>{t("hr.attentionDocExpired", { count: docAttentionCount })}</span>
              )}
            </div>
          )}
          {tiles.length > 0 && (
            <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
              {tiles.map((tile) => (
                <div key={tile.key} className="rounded-2xl border border-line bg-raised p-4">
                  <div className="text-xs font-black text-content-tertiary">{tile.label}</div>
                  <div className="mt-1 text-xl font-black tabular-nums text-content">{tile.value}</div>
                </div>
              ))}
            </div>
          )}
          <div className="rounded-2xl border border-line bg-raised p-5">
            <h2 className="mb-4 flex items-center gap-2 text-sm font-black text-content">
              <ShieldCheck size={15} className="text-accent" aria-hidden="true" />
              {t("hr.tabPersonal")}
            </h2>
            <div className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
              {facts.map(([label, value]) => (
                <div key={label} className="rounded-xl border border-line bg-sunken px-3.5 py-2.5">
                  <div className="text-xs font-black text-content-tertiary">{label}</div>
                  <div className="mt-0.5 break-words text-sm font-bold text-content">{value || "—"}</div>
                </div>
              ))}
            </div>
            {editingEmp.bioAr && (
              <p className="mt-4 rounded-xl border border-line bg-sunken px-4 py-3 text-sm font-bold leading-relaxed text-content">
                “{editingEmp.bioAr}”
              </p>
            )}
          </div>
          {activity.length > 0 && (
            <div className="rounded-2xl border border-line bg-raised p-5">
              <h2 className="mb-4 flex items-center gap-2 text-sm font-black text-content">
                <History size={15} className="text-accent" aria-hidden="true" />
                {t("hr.activityTitle")}
              </h2>
              <ol className="space-y-3">
                {activity.map((item) => (
                  <li
                    key={item.id}
                    className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 border-s-2 border-line ps-3"
                  >
                    <span className="text-sm font-bold text-content">
                      {activityLabel(item.action)}
                    </span>
                    <span className="text-xs text-content-secondary">
                      {formatEmployeeDate(item.at, locale) || "—"}
                    </span>
                    {item.actor && (
                      <span className="text-xs text-content-tertiary">{item.actor}</span>
                    )}
                  </li>
                ))}
              </ol>
            </div>
          )}
          {contracts.length > 0 && (
            <div className="rounded-2xl border border-line bg-raised p-5">
              <h2 className="mb-4 flex items-center gap-2 text-sm font-black text-content">
                <FileText size={15} className="text-accent" aria-hidden="true" />
                {t("hr.contractsHistory")}
              </h2>
              <ol className="space-y-3">
                {contracts.map((row) => (
                  <li
                    key={row.id}
                    className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 border-s-2 border-line ps-3"
                  >
                    <span className="text-sm font-bold text-content">
                      {employmentTypeLabel(row.contractType, t)}
                    </span>
                    <span className="text-xs text-content-secondary">
                      {row.endDate
                        ? t("hr.historyFromTo", {
                            from: formatEmployeeDate(row.startDate, locale),
                            to: formatEmployeeDate(row.endDate, locale),
                          })
                        : formatEmployeeDate(row.startDate, locale)}
                    </span>
                    <span className="text-xs font-bold text-content-tertiary">
                      {row.status === "active"
                        ? t("hr.statusActive")
                        : row.status === "superseded"
                          ? t("hr.contractSuperseded")
                          : t("hr.statusArchived")}
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          )}
          {compensations.length > 0 && (
            <div className="rounded-2xl border border-line bg-raised p-5">
              <h2 className="mb-4 flex items-center gap-2 text-sm font-black text-content">
                <Wallet size={15} className="text-accent" aria-hidden="true" />
                {t("hr.compensationHistory")}
              </h2>
              <ol className="space-y-3">
                {compensations.map((row) => (
                  <li
                    key={row.id}
                    className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 border-s-2 border-line ps-3"
                  >
                    <span className="text-sm font-bold tabular-nums text-content">
                      {formatEmployeeMoney(
                        Number(row.baseSalary),
                        locale,
                        i18n.resolvedLanguage || i18n.language,
                      )}
                    </span>
                    <span className="text-xs text-content-secondary">
                      {row.effectiveTo
                        ? t("hr.historyFromTo", {
                            from: formatEmployeeDate(row.effectiveFrom, locale),
                            to: formatEmployeeDate(row.effectiveTo, locale),
                          })
                        : formatEmployeeDate(row.effectiveFrom, locale)}
                    </span>
                    {Number(row.commissionRate) > 0 && (
                      <span className="text-xs text-content-secondary">
                        {t("hr.commissionLabel")}: {row.commissionRate}%
                      </span>
                    )}
                    {Number(row.fixedBonus) > 0 && (
                      <span className="text-xs text-content-secondary">
                        {t("hr.fixedBonus")}:{" "}
                        {formatEmployeeMoney(
                          Number(row.fixedBonus),
                          locale,
                          i18n.resolvedLanguage || i18n.language,
                        )}
                      </span>
                    )}
                  </li>
                ))}
              </ol>
            </div>
          )}
          {onboardingSteps.length > 0 && (
            <OnboardingChecklist
              steps={onboardingSteps}
              onToggleStatus={handleToggleOnboarding}
            />
          )}
        </div>
      ) : (
        <div className="space-y-5">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1" role="tablist" aria-label={t("hr.stepsTitle")}>
            {DYNAMIC_TABS.map((tab) => {
              const isActive = activeTab === tab.id;
              const problems = issuesForStep(stepIssues, tab.id);
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  title={problems[0]}
                  onClick={() => selectStep(tab.id)}
                  className={cn(
                    "inline-flex h-10 shrink-0 items-center gap-2 rounded-xl border px-3.5 text-xs font-black transition-colors",
                    isActive
                      ? "border-accent-600 bg-accent-600 text-white shadow-md"
                      : "border-line bg-raised text-content-secondary hover:border-accent hover:text-content",
                  )}
                >
                  <tab.icon size={14} aria-hidden="true" />
                  {tab.label}
                  {problems.length > 0 && (
                    <span className={cn("h-2 w-2 rounded-full", isActive ? "bg-white" : "bg-danger")} aria-hidden="true" />
                  )}
                </button>
              );
            })}
          </div>

          <div className="rounded-2xl border border-line bg-raised p-5 sm:p-7">
            <div className="mx-auto w-full max-w-3xl">{renderStep()}</div>
          </div>
        </div>
      )}

      {/* Save bar (edit view) */}
      {viewTab !== "overview" && (
        <div className="sticky bottom-4 z-10 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-raised/95 px-4 py-3 shadow-premium backdrop-blur">
          <span className="text-xs font-bold text-content-secondary">
            {totalIssues > 0
              ? t("hr.issuesRemaining", { count: totalIssues })
              : t("hr.readyToSave")}
          </span>
          <div className="flex items-center gap-2">
            <Button variant="outline" className="h-11 rounded-xl" onClick={() => setViewTab("overview")}>
              {t("hr.cancel")}
            </Button>
            <Button
              className="h-11 rounded-xl px-6"
              onClick={() => void handleSubmit()}
              loading={isActionLoading}
            >
              <Save size={15} className="ms-1.5" aria-hidden="true" />
              {t("hr.saveEmployee")}
            </Button>
          </div>
        </div>
      )}

      {/* Cross-links */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[
          { label: t("hr.navAttendance"), desc: t("hr.navAttendanceDesc"), href: `/attendance?employeeId=${editingEmp.id}`, icon: Clock },
          { label: t("hr.navPayroll"), desc: t("hr.navPayrollDesc"), href: "/owner/payroll", icon: Wallet },
          { label: t("hr.navReports"), desc: t("hr.navReportsDesc"), href: "/owner/employee-reports", icon: CalendarDays },
        ].map((link) => (
          <button
            key={link.href}
            type="button"
            onClick={() => navigate(link.href)}
            className="flex items-center gap-3 rounded-2xl border border-line bg-raised p-4 text-start shadow-sm transition-colors hover:border-accent"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-line bg-sunken text-accent">
              <link.icon size={17} aria-hidden="true" />
            </span>
            <span className="min-w-0">
              <span className="block truncate text-sm font-black text-content">{link.label}</span>
              <span className="block truncate text-xs font-medium text-content-tertiary">{link.desc}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
