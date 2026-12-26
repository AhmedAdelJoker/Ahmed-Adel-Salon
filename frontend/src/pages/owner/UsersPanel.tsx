import { useEffect, useRef } from "react";
import { ShieldCheck, Plus, Users2, CheckCircle2, Activity } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { PageHeader, StatCard } from "@/components/shared/PremiumUI";
import { Pagination, createPaginationState } from "@/components/shared/Pagination";
import { TABLE_PAGE_SIZE, usePagedRows } from "@/lib/ui/tablePagination";
import {
  useUsersData,
  UsersToolbar,
  UsersViewContent,
  UserFormModal,
  UserPermissionsDialog,
} from "@/features/users";
import { useTranslation } from "react-i18next";

export default function UsersPanel({ embedded = false, onDirtyChange }: { embedded?: boolean; onDirtyChange?: (dirty: boolean) => void }) {
  const { t, i18n } = useTranslation("owner");
  const {
    users,
    loading,
    viewMode,
    setViewMode,
    searchTerm,
    setSearchTerm,
    filteredUsers,
    stats,
    isModalOpen,
    setIsModalOpen,
    isPermsOpen,
    setIsPermsOpen,
    editingUser,
    isActionLoading,
    confirmDelete,
    setConfirmDelete,
    formData,
    setFormData,
    handleEdit,
    handleOpenPerms,
    handleSubmit,
    handleDelete,
    togglePermission,
    resetForm,
    getRolePermission,
    PERMISSION_PAGES,
  } = useUsersData();

  const formBaselineRef = useRef(JSON.stringify(formData));
  useEffect(() => {
    if (!isModalOpen) formBaselineRef.current = JSON.stringify(formData);
  }, [formData, isModalOpen]);
  const formsDirty = JSON.stringify(formData) !== formBaselineRef.current;
  useEffect(() => {
    onDirtyChange?.(formsDirty || Boolean(isModalOpen || isPermsOpen || confirmDelete));
  }, [formsDirty, isModalOpen, isPermsOpen, confirmDelete, onDirtyChange]);

  const { pageRows, page, setPage, total } = usePagedRows(
    filteredUsers,
    TABLE_PAGE_SIZE,
  );

  return (
    <div className={embedded ? "space-y-6" : "erp-page space-y-6 pb-10"}>
      <ConfirmDialog
        open={!!confirmDelete}
        onOpenChange={(open) => !open && setConfirmDelete(null)}
        title={t("usersPanel.deleteTitle")}
        description={t("usersPanel.deleteDesc")}
        onConfirm={handleDelete}
        loading={isActionLoading}
      />

      {!embedded && (
        <PageHeader
          title={t("usersPanel.title")}
          subtitle={t("usersPanel.subtitle")}
          badge={t("usersPanel.badge")}
          icon={ShieldCheck}
          className={undefined}
          actions={
            <Button
              onClick={() => {
                resetForm();
                setIsModalOpen(true);
              }}
              className="h-11 px-6 rounded-xl bg-accent text-white font-black shadow-lg shadow-accent/20 hover:scale-[1.02] transition-all flex items-center gap-2"
            >
              <Plus size={18} />
              {t("usersPanel.issueNew")}
            </Button>
          }
        />
      )}
      {embedded && (
        <div className="flex flex-col gap-3 rounded-2xl border border-line bg-raised p-4 shadow-elev1 sm:p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-3">
            <span
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-accent/15 bg-accent/10 text-accent"
              aria-hidden="true"
            >
              <ShieldCheck size={18} />
            </span>
            <div className="min-w-0">
              <h3 className="font-display text-[15px] font-bold leading-snug text-content">
                {t("usersPanel.embeddedTitle")}
              </h3>
              <p className="mt-0.5 text-[13px] leading-relaxed text-content-secondary">
                {t("usersPanel.embeddedDesc")}
              </p>
            </div>
          </div>
          <Button
            onClick={() => {
              resetForm();
              setIsModalOpen(true);
            }}
            className="h-10 shrink-0 rounded-xl px-5 font-black shadow-glow"
          >
            <Plus size={16} className="ms-1.5" /> {t("usersPanel.issue")}
          </Button>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label={t("usersPanel.totalIdentities")}
          value={stats.total}
          icon={Users2}
          variant="primary"
          trend={undefined}
          trendValue={undefined}
          delay={0}
        />
        <StatCard
          label={t("usersPanel.admins")}
          value={stats.admins}
          icon={ShieldCheck}
          variant="info"
          trend={undefined}
          trendValue={undefined}
          delay={0.05}
        />
        <StatCard
          label={t("usersPanel.activeIdentities")}
          value={stats.active}
          icon={CheckCircle2}
          variant="success"
          trend={undefined}
          trendValue={undefined}
          delay={0.1}
        />
        <StatCard
          label={t("usersPanel.activityRate")}
          value={`${stats.percActive}%`}
          icon={Activity}
          variant="warning"
          trend={undefined}
          trendValue={undefined}
          delay={0.15}
        />
      </div>

      <UsersToolbar
        searchTerm={searchTerm}
        setSearchTerm={setSearchTerm}
        viewMode={viewMode}
        setViewMode={setViewMode}
      />

      <UsersViewContent
        loading={loading}
        viewMode={viewMode}
        filteredUsers={pageRows}
        onEdit={handleEdit}
        onOpenPerms={handleOpenPerms}
        onDeleteRequest={(id) => setConfirmDelete(id)}
      />

      {!loading && total > TABLE_PAGE_SIZE && (
        <div className="rounded-2xl border border-line bg-raised px-2 py-1">
          <Pagination
            paginator={createPaginationState({
              page,
              size: TABLE_PAGE_SIZE,
              total,
            })}
            onPageChange={setPage}
            showSizeChanger={false}
            locale={i18n.language.startsWith("ar") ? "ar" : "en"}
          />
        </div>
      )}

      <UserFormModal
        open={isModalOpen}
        onOpenChange={setIsModalOpen}
        editingUser={editingUser}
        formData={formData}
        setFormData={setFormData}
        onSubmit={handleSubmit}
        isActionLoading={isActionLoading}
      />

      <UserPermissionsDialog
        open={isPermsOpen}
        onOpenChange={setIsPermsOpen}
        formData={formData}
        permissionPages={PERMISSION_PAGES}
        getRolePermission={getRolePermission}
        onTogglePermission={togglePermission}
        onSubmit={handleSubmit}
        isActionLoading={isActionLoading}
        onResetPermissions={() =>
          setFormData((prev) => ({ ...prev, permissions: {} }))
        }
      />
    </div>
  );
}
