import { useAuth } from "@/context/AuthContext";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useHrData, useEmployeeDocuments, useEmployeeForm } from "@/features/hr";
import { useUI } from "@/context/UIContext";
import { Pagination, createPaginationState } from "@/components/shared/Pagination";
import {
  Archive,
  AlertTriangle,
  BarChart3,
  Clock,
  Plus,
  Sparkles,
  Users,
  Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";




import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { AnimatePresence } from "framer-motion";
import {
  PageHeader,
  PremiumCard,
} from "@/components/shared/PremiumUI";
import { cn } from "@/lib/core/utils";
import {
  archiveEmployee,
  downloadEmployeeExport,
  getDepartments,
  getExpiringContracts,
} from "@/features/hr/api/employees";

import {
  HrStatsGrid,
  HrToolbar,
  ExpiringDocsAlert,
  EmployeeCardGrid,
  EmployeeTable,
  ArchiveEmployeeDialog,
  EmployeeWizard,
  BulkArchiveDialog,
  useSavedViews,
} from "@/features/hr";
import { useTranslation } from "react-i18next";
import { getIntlLocale } from "@/lib/format/locale";
import { toast } from "react-hot-toast";
import type { ArchiveForm } from "@/features/hr/types";
import type { EmployeeRecord } from "@/types/employee";

const HRManagement = () => {
  const { t, i18n } = useTranslation("owner");
  const locale = getIntlLocale(i18n.resolvedLanguage || i18n.language || "ar");

  const navigate = useNavigate();
  const { user: _user } = useAuth();
  const { openEmployeeQuickView } = useUI();
  const [searchParams, setSearchParams] = useSearchParams();
  const handledEmployeeIdRef = useRef<string | null>(null);
  const handledEditRef = useRef<string | null>(null);
  void _user;

  const {
    employees,
    allServices,
    loading,
    isInitialLoading,
    loadError,
    searchPending,
    searchTerm,
    setSearchTerm,
    statusFilter,
    setStatusFilter,
    jobTitleFilter,
    setJobTitleFilter,
    departmentFilter,
    setDepartmentFilter,
    contractSoonOnly,
    setContractSoonOnly,
    documentState,
    setDocumentState,
    activeView,
    setActiveView,
    filteredEmployees,
    stats,
    fetchEmployees,
    page,
    setPage,
    size,
    totalCount,
  } = useHrData();
  const { views: savedViews, saveView, deleteView } = useSavedViews();
  const [bulkArchiveTargets, setBulkArchiveTargets] = useState<EmployeeRecord[]>([]);
  const [selectionEpoch, setSelectionEpoch] = useState(0);

  // Sequential on purpose: each archive is its own audited transaction, and
  // a failure halfway must leave a knowable remainder, not a guessed one.
  const handleBulkArchive = async (form: ArchiveForm): Promise<number> => {
    const targets = bulkArchiveTargets;
    const failed: EmployeeRecord[] = [];
    for (const emp of targets) {
      if (emp.id == null) {
        failed.push(emp);
        continue;
      }
      try {
        await archiveEmployee(emp.id, {
          reason: form.reason || null,
          effectiveDate: form.effectiveDate || null,
        });
      } catch {
        failed.push(emp);
      }
    }
    await fetchEmployees();
    setSelectionEpoch((n) => n + 1);
    if (failed.length === 0) {
      toast.success(t("hr.bulkArchived", { count: targets.length }));
      setBulkArchiveTargets([]);
    } else {
      setBulkArchiveTargets(failed);
    }
    return failed.length;
  };

  const {
    employeeDocs,
    expiringDocs,
    docLoading,
    setDocLoading,
    fetchDocuments,
    fetchExpiringDocs,
  } = useEmployeeDocuments();
  const employeeForm = useEmployeeForm(fetchEmployees);
  const {
    activeTab,
    setActiveTab,
    isModalOpen,
    setIsModalOpen,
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
    handleSubmit,
    handleToggleStatus,
    handleArchiveEmployee,
  } = employeeForm;
  useEffect(() => {
    if (editingEmp && activeTab === "documents") {
      fetchDocuments(editingEmp.id);
    }
  }, [editingEmp, activeTab, fetchDocuments]);

  // Deep links: /manager/hr?employeeId=ID opens the employee file,
  // /manager/hr?edit=ID opens the edit form. Consume each param once.
  useEffect(() => {
    const employeeId = searchParams.get("employeeId");
    if (!employeeId || handledEmployeeIdRef.current === employeeId) return;
    handledEmployeeIdRef.current = employeeId;
    openEmployeeQuickView(employeeId);
    const next = new URLSearchParams(searchParams);
    next.delete("employeeId");
    setSearchParams(next, { replace: true });
  }, [openEmployeeQuickView, searchParams, setSearchParams]);

  useEffect(() => {
    const editId = searchParams.get("edit");
    if (!editId || handledEditRef.current === editId) return;
    handledEditRef.current = editId;
    const next = new URLSearchParams(searchParams);
    next.delete("edit");
    setSearchParams(next, { replace: true });
    navigate(`/manager/hr/${editId}?tab=edit`);
  }, [navigate, searchParams, setSearchParams]);

  // Editing happens on the employee's own page now (same form tabs, no
  // modal); the wizard remains for creating a new hire.
  const goToProfileEdit = useCallback(
    (emp: { id: string | number }) => {
      navigate(`/manager/hr/${emp.id}?tab=edit`);
    },
    [navigate],
  );

  // Filters live in the URL so a refresh or a shared link keeps the view.
  const appliedUrlStateRef = useRef(false);
  useEffect(() => {
    if (appliedUrlStateRef.current) return;
    appliedUrlStateRef.current = true;
    const q = searchParams.get("q");
    if (q) setSearchTerm(q);
    const status = searchParams.get("status");
    if (status === "active" || status === "suspended") setStatusFilter(status);
    const job = searchParams.get("job");
    if (job) setJobTitleFilter(job);
    const dept = searchParams.get("dept");
    if (dept) setDepartmentFilter(dept);
    if (searchParams.get("contract") === "30") setContractSoonOnly(true);
    const docs = searchParams.get("docs");
    if (docs === "missing" || docs === "expired") setDocumentState(docs);
    const view = searchParams.get("view");
    if (view === "table" || view === "cards") setActiveView(view);
    const pageParam = Number(searchParams.get("page"));
    if (Number.isInteger(pageParam) && pageParam > 0) setPage(pageParam);
  }, [searchParams, setActiveView, setContractSoonOnly, setDepartmentFilter, setDocumentState, setJobTitleFilter, setPage, setSearchTerm, setStatusFilter]);

  useEffect(() => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        const sync = (key: string, value: string) => {
          if (value) next.set(key, value);
          else next.delete(key);
        };
        sync("q", searchTerm.trim());
        sync("status", statusFilter !== "all" ? statusFilter : "");
        sync("job", jobTitleFilter);
        sync("dept", departmentFilter);
        sync("contract", contractSoonOnly ? "30" : "");
        sync("docs", documentState);
        sync("view", activeView === "table" ? "table" : "");
        sync("page", page > 1 ? String(page) : "");
        return next;
      },
      { replace: true },
    );
  }, [searchTerm, statusFilter, jobTitleFilter, departmentFilter, contractSoonOnly, documentState, activeView, page, setSearchParams]);

  const [departments, setDepartments] = useState<string[]>([]);
  useEffect(() => {
    void getDepartments()
      .then(setDepartments)
      .catch(() => setDepartments([]));
  }, []);

  // Contracts ending within 30 days — stored all along, surfaced nowhere
  // until now. A quiet strip, not an alarm: renewals are routine.
  const [expiringContracts, setExpiringContracts] = useState<
    Array<{ id: number; full_name: string; contract_end_date: string; days_remaining: number }>
  >([]);
  useEffect(() => {
    void getExpiringContracts(30)
      .then(setExpiringContracts)
      .catch(() => undefined);
  }, []);




  return (
    <div className="erp-page space-y-5 pb-16">
      {/* Vacation is not a punishment: info tone, and the employee stays. */}
      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        variant="info"
        title={
          deleteTarget?.status === "active"
            ? t("hr.leaveTitle")
            : t("hr.returnTitle")
        }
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

      {/* Archive is the heavier decision: the employee actually left the salon,
          and what that strands is shown before the button, not after. */}
      <ArchiveEmployeeDialog
        open={!!archiveTarget}
        onOpenChange={(open) => {
          if (!open) setArchiveTarget(null);
        }}
        targetName={archiveTarget?.fullName}
        impact={archiveImpact}
        form={archiveForm}
        setForm={setArchiveForm}
        onConfirm={handleArchiveEmployee}
        loading={isActionLoading}
      />

      <BulkArchiveDialog
        open={bulkArchiveTargets.length > 0}
        targets={bulkArchiveTargets}
        onOpenChange={(open) => {
          if (!open) setBulkArchiveTargets([]);
        }}
        onConfirm={handleBulkArchive}
      />

      {/* ═══ HEADER SECTION ═══ */}
      <PageHeader
        title={t("hr.title")}
        subtitle={t("hr.subtitle")}
        badge={t("hr.badge")}
        icon={Users}
        actions={
          <>
            <Button
              onClick={openCreate}
              className="h-11 rounded-xl bg-accent-600 px-6 text-sm font-semibold text-white hover:bg-accent-700 shadow-sm transition-all active:scale-[0.98]"
            >
              <Plus size={18} className="ms-1.5" strokeWidth={2.5} /> {t("hr.addEmployee")}
            </Button>
            <Button
              variant="outline"
              onClick={() => navigate("/manager/hr/archive")}
              className="h-11 gap-2 rounded-xl border-line bg-raised px-4 text-xs font-semibold text-content-secondary transition-colors hover:border-accent hover:text-content"
            >
              <Archive size={16} />
              {t("hr.archiveButton")}
              {/* The count is why the button is worth clicking: it says whether
                  anyone has left since the last time the owner looked. */}
              <span className="rounded-md bg-sunken px-1.5 py-0.5 font-mono text-xs tabular-nums text-content-tertiary">
                {stats.resigned}
              </span>
            </Button>
          </>
        }
      />

      <ExpiringDocsAlert expiringDocs={expiringDocs} />

      {expiringContracts.length > 0 && (
        <button
          type="button"
          onClick={() => navigate(`/manager/hr/${expiringContracts[0].id}?tab=edit`)}
          className="flex w-full flex-wrap items-center gap-2 rounded-xl border border-warning-line bg-warning-bg px-4 py-3 text-start transition-colors hover:border-warning"
        >
          <AlertTriangle size={16} className="shrink-0 text-warning" aria-hidden="true" />
          <span className="text-sm font-black text-warning-content">
            {t("hr.contractsExpiringTitle")}
          </span>
          <span className="text-xs font-bold text-warning-content/80">
            {t("hr.contractsExpiringHint", { count: expiringContracts.length })}
          </span>
          <span className="ms-auto hidden text-xs font-bold text-warning-content sm:inline">
            {expiringContracts.slice(0, 3).map((contract) => contract.full_name).join(" • ")}
          </span>
        </button>
      )}

      <HrStatsGrid
        stats={stats}
        loading={isInitialLoading}
        onSelectFilter={setStatusFilter}
      />

      {/* ═══ FILTER & SEARCH ═══ */}
      <HrToolbar
        searchTerm={searchTerm}
        setSearchTerm={setSearchTerm}
        statusFilter={statusFilter}
        setStatusFilter={setStatusFilter}
        jobTitleFilter={jobTitleFilter}
        setJobTitleFilter={setJobTitleFilter}
        activeView={activeView}
        setActiveView={setActiveView}
        resultCount={filteredEmployees.length}
        totalCount={totalCount}
        page={page}
        size={size}
        counts={
          isInitialLoading
            ? undefined
            : {
                all: Math.max(stats.total - stats.resigned, 0),
                active: stats.active,
                suspended: stats.suspended,
              }
        }
        onRefresh={() => void fetchEmployees()}
        onExport={() =>
          void downloadEmployeeExport({
            q: searchTerm.trim() || undefined,
            jobTitle: jobTitleFilter || undefined,
            department: departmentFilter || undefined,
            contractEndWithinDays: contractSoonOnly ? 30 : undefined,
            documentState: documentState || undefined,
            ...(statusFilter === "all"
              ? { excludeStatus: "resigned" }
              : { status: statusFilter }),
          })
        }
        departments={departments}
        departmentFilter={departmentFilter}
        onDepartmentChange={setDepartmentFilter}
        contractSoonOnly={contractSoonOnly}
        onToggleContractSoon={setContractSoonOnly}
        documentState={documentState}
        onDocumentStateChange={setDocumentState}
        savedViews={savedViews}
        onApplySavedView={(view) => {
          setSearchTerm(view.q);
          setStatusFilter(view.status);
          setJobTitleFilter(view.jobTitle);
          setDepartmentFilter(view.department ?? "");
          setContractSoonOnly(view.contractSoonOnly ?? false);
          setDocumentState(view.documentState ?? "");
          setActiveView(view.view);
        }}
        onSaveSavedView={(name) =>
          saveView(name, {
            q: searchTerm.trim(),
            status: statusFilter,
            jobTitle: jobTitleFilter,
            view: activeView,
            department: departmentFilter,
            contractSoonOnly,
            documentState,
          })
        }
        onDeleteSavedView={deleteView}
        refreshing={loading && !isInitialLoading}
        searchPending={searchPending}
      />

      {/* ═══ EMPLOYEE CONTENT ═══ */}
      {isInitialLoading ? (
        <HrBoardSkeleton label={t("hr.syncing")} />
      ) : (
        <>
          {loadError && (
            <div className="flex flex-col gap-3 rounded-xl border border-warning-line bg-warning-bg p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <AlertTriangle
                  size={18}
                  className="mt-0.5 shrink-0 text-warning"
                  aria-hidden="true"
                />
                <div>
                  <p className="text-sm font-bold text-content">
                    {t("hr.loadFailed")}
                  </p>
                  <p className="mt-0.5 text-xs font-medium text-content-secondary">
                    {t("hr.loadFailedHint")}
                  </p>
                </div>
              </div>
              <Button
                variant="outline"
                onClick={() => void fetchEmployees()}
                className="h-9 shrink-0 rounded-lg border-line bg-raised px-3 text-xs font-semibold"
              >
                {t("hr.refresh")}
              </Button>
            </div>
          )}

          {!(loadError && employees.length === 0) && (
            <AnimatePresence mode="wait" initial={false}>
              {activeView === "cards" ? (
                <EmployeeCardGrid
                  key="cards"
                  employees={filteredEmployees}
                  onEdit={goToProfileEdit}
                  onDelete={setDeleteTarget}
                  onArchive={openArchive}
                  onCreate={openCreate}
                  onBulkArchive={(emps) => setBulkArchiveTargets(emps)}
                  onBulkExport={(emps) =>
                    void downloadEmployeeExport({
                      ids: emps.map((e) => e.id as string | number),
                    })
                  }
                  selectionResetKey={`${selectionEpoch}|${page}|${statusFilter}|${jobTitleFilter}|${searchTerm}`}
                  hasActiveFilters={
                    Boolean(searchTerm.trim()) ||
                    statusFilter !== "all" ||
                    Boolean(jobTitleFilter) ||
                    Boolean(departmentFilter) ||
                    contractSoonOnly ||
                    Boolean(documentState)
                  }
                  onClearFilters={() => {
                    setSearchTerm("");
                    setStatusFilter("all");
                    setJobTitleFilter("");
                    setDepartmentFilter("");
                    setContractSoonOnly(false);
                    setDocumentState("");
                  }}
                />
              ) : (
                <EmployeeTable
                  key="table"
                  employees={filteredEmployees}
                  onEdit={goToProfileEdit}
                  onDelete={setDeleteTarget}
                  onArchive={openArchive}
                  onCreate={openCreate}
                  onBulkArchive={(emps) => setBulkArchiveTargets(emps)}
                  onBulkExport={(emps) =>
                    void downloadEmployeeExport({
                      ids: emps.map((e) => e.id as string | number),
                    })
                  }
                  selectionResetKey={`${selectionEpoch}|${page}|${statusFilter}|${jobTitleFilter}|${searchTerm}`}
                  hasActiveFilters={
                    Boolean(searchTerm.trim()) ||
                    statusFilter !== "all" ||
                    Boolean(jobTitleFilter) ||
                    Boolean(departmentFilter) ||
                    contractSoonOnly ||
                    Boolean(documentState)
                  }
                  onClearFilters={() => {
                    setSearchTerm("");
                    setStatusFilter("all");
                    setJobTitleFilter("");
                    setDepartmentFilter("");
                    setContractSoonOnly(false);
                    setDocumentState("");
                  }}
                />
              )}
            </AnimatePresence>
          )}
        </>
      )}

      {totalCount > size && (() => {
        const paginator = createPaginationState({
          page,
          size,
          total: totalCount,
        });
        return (
          <div className="card-surface rounded-xl px-2 py-2">
            <Pagination
              paginator={paginator}
              onPageChange={setPage}
              showSizeChanger={false}
              locale={locale.startsWith("ar") ? "ar" : "en"}
            />
          </div>
        );
      })()}

      {/* ═══ RELATED NAV (below the roster: secondary to the team list) ═══ */}
      <PremiumCard className="p-0 overflow-hidden" hoverable={false} animate={false}>
        <div className="flex flex-wrap items-center gap-2 p-2.5">
          <span className="hidden sm:inline-flex items-center gap-1.5 text-xs font-semibold text-content-tertiary ms-1.5">
            <Sparkles size={12} className="text-accent" /> {t("hr.quickNav")}
          </span>
          {[
            { label: t("hr.navPayroll"), desc: t("hr.navPayrollDesc"), icon: Wallet, href: "/owner/payroll", tone: "text-warning" },
            { label: t("hr.navAttendance"), desc: t("hr.navAttendanceDesc"), icon: Clock, href: "/attendance", tone: "text-info" },
            { label: t("hr.navReports"), desc: t("hr.navReportsDesc"), icon: BarChart3, href: "/owner/employee-reports", tone: "text-accent" },
          ].map((l) => (
            <button
              key={l.href}
              onClick={() => navigate(l.href)}
              className="inline-flex min-h-10 items-center gap-2.5 rounded-lg border border-line bg-raised px-3 py-2 text-start transition-colors hover:border-accent hover:bg-sunken group"
            >
              <span className={cn("flex h-7 w-7 items-center justify-center rounded-md border border-line bg-sunken shrink-0", l.tone)}>
                <l.icon size={14} />
              </span>
              <span className="text-start">
                <span className="block text-xs font-semibold text-content group-hover:text-accent transition-colors">{l.label}</span>
                <span className="block text-xs font-medium text-content-tertiary leading-tight">{l.desc}</span>
              </span>
            </button>
          ))}
        </div>
      </PremiumCard>

      <EmployeeWizard
        form={employeeForm}
        allServices={allServices}
        employees={employees}
        documents={{
          employeeDocs,
          docLoading,
          setDocLoading,
          onRefreshDocs: (id) => fetchDocuments(id),
        }}
      />
    </div>
  );
};

/**
 * The first load shows the shape of the board, not a spinner that replaces it.
 * The header, stats strip and toolbar stay in place, so the page never jumps
 * when the roster arrives.
 */
function HrBoardSkeleton({ label }: { label: string }) {
  return (
    <div className="space-y-3" role="status" aria-busy="true">
      <span className="sr-only">{label}</span>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 6 }).map((_, index) => (
          <div
            key={index}
            className="h-48 animate-pulse rounded-xl border border-line bg-sunken"
          />
        ))}
      </div>
    </div>
  );
}

export default HRManagement;