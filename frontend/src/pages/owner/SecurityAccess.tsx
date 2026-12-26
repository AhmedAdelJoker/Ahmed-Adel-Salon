import React from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  Activity,
  Download,
  Lightbulb,
  Lock,
  RefreshCw,
  Save,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  UserCheck,
  Users,
  Wallet,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PageShell } from "@/components/shared/PageShell";
import { PageHeader, PremiumCard, SkeletonCard, StatCard } from "@/components/shared/PremiumUI";
import InlineNotice from "@/components/shared/InlineNotice";
import SecondarySwitcher from "@/components/shared/SecondarySwitcher";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { Pagination, createPaginationState } from "@/components/shared/Pagination";
import { TABLE_PAGE_SIZE, usePagedRows } from "@/lib/ui/tablePagination";
import { cn } from "@/lib/core/utils";
import {
  useSecurityAccess,
  OverviewPanel,
  PoliciesPanel,
  ActivityPanel,
} from "@/features/security";
import SuggestionsPanel from "@/features/security/components/SuggestionsPanel";
import {
  usePermissions,
  PermissionsMatrix,
  PermissionsModal,
} from "@/features/permissions";

export default function SecurityAccess({
  embedded = false,
  onDirtyChange,
}: {
  embedded?: boolean;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const { t, i18n } = useTranslation("owner");
  const navigate = useNavigate();
  const {
    loading,
    refreshing,
    dirty,
    metrics,
    syncStatus,
    tabs,
    activeTab,
    setActiveTab,
    settings,
    updateSetting,
    exportSecurityReport,
    saveSettings,
    loadSecurityData,
    revokeSession,
    logs,
    sessions,
    suggestions,
    suggestionsLoading,
    addSuggestion,
  } = useSecurityAccess();

  const {
    loading: permsLoading,
    isActionLoading,
    searchTerm: permsSearch,
    setSearchTerm: setPermsSearch,
    isModalOpen,
    setIsModalOpen,
    editingUser,
    confirmAction,
    setConfirmAction,
    formData,
    setFormData,
    filteredUsers: permsFiltered,
    handleEdit,
    handleConfirmAction,
    handleSubmit,
    openCreate,
  } = usePermissions();

  const { pageRows, page, setPage, total } = usePagedRows(
    permsFiltered,
    TABLE_PAGE_SIZE,
  );

  React.useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  const tabIcon = (icon: string) => {
    switch (icon) {
      case "Shield":
        return Shield;
      case "Users":
        return Users;
      case "Lock":
        return Lock;
      case "Activity":
        return Activity;
      case "Lightbulb":
        return Lightbulb;
      default:
        return Shield;
    }
  };

  const quickLinks = [
    { label: t("security.navUsers"), desc: t("security.navUsersDesc"), icon: Users, href: "/owner/users", color: "bg-accent text-white" },
    { label: t("security.navActivity"), desc: t("security.navActivityDesc"), icon: Activity, href: "/activity-logs", color: "bg-info text-white" },
    { label: t("security.navHR"), desc: t("security.navHRDesc"), icon: ShieldAlert, href: "/manager/hr", color: "bg-warning text-white" },
    { label: t("security.navPayroll"), desc: t("security.navPayrollDesc"), icon: Wallet, href: "/owner/payroll", color: "bg-success text-white" },
  ];

  const headerActions = (
    <div className="flex flex-wrap gap-2 sm:gap-3">
      <Button
        type="button"
        variant="outline"
        disabled={loading}
        onClick={() => loadSecurityData({ background: true })}
        className={cn("h-10 rounded-xl border-line bg-raised/60", embedded && "h-9")}
      >
        <RefreshCw size={16} className={cn("ms-2", refreshing && "animate-spin")} />
        {!embedded && t("security.refresh")}
      </Button>
      <Button
        type="button"
        variant="outline"
        disabled={loading}
        onClick={exportSecurityReport}
        className={cn("h-10 rounded-xl border-line bg-raised/60", embedded && "h-9")}
      >
        <Download size={16} className={cn(!embedded && "ms-2")} />
        {!embedded && t("security.exportReport")}
      </Button>
      <Button
        type="button"
        disabled={loading}
        onClick={async () => {
          await saveSettings();
          onDirtyChange?.(false);
        }}
        className={cn("h-10 rounded-xl bg-accent text-white shadow-lg shadow-accent/20 hover:bg-accent/90", embedded && "h-9")}
      >
        <Save size={16} className="ms-2" />
        {embedded ? t("security.save") : t("security.savePolicies")}
      </Button>
    </div>
  );

  const body = (
    <>
      <ConfirmDialog
        open={!!confirmAction}
        onOpenChange={(open) => !open && setConfirmAction(null)}
        title={confirmAction?.type === "delete" ? t("permissions.revokeTitle") : t("permissions.changeTitle")}
        description={
          confirmAction?.type === "delete"
            ? t("permissions.revokeDesc")
            : t("permissions.changeDesc")
        }
        onConfirm={handleConfirmAction}
        loading={isActionLoading}
      />

      {!embedded ? (
        <PageHeader
          title={t("security.title")}
          subtitle={t("security.subtitle")}
          badge={t("security.badge")}
          icon={ShieldCheck}
          actions={headerActions}
        />
      ) : (
        <div className="flex flex-col gap-3 rounded-2xl border border-line bg-raised p-4 shadow-elev1 sm:p-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-center gap-3">
            <span
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-accent/15 bg-accent/10 text-accent"
              aria-hidden="true"
            >
              <ShieldCheck size={18} />
            </span>
            <div className="min-w-0">
              <h3 className="font-display text-[15px] font-bold leading-snug text-content">
                {t("security.title")}
              </h3>
              <p className="mt-0.5 text-[13px] leading-relaxed text-content-secondary">
                {t("security.embeddedDesc")}
              </p>
            </div>
          </div>
          {headerActions}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <SkeletonCard key={i} variant="stats" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard
            label={t("security.activeUsers")}
            value={metrics.activeUsers}
            icon={UserCheck}
            variant="success"
            trend={undefined}
            trendValue={undefined}
          />
          <StatCard
            label={t("security.activeSessions")}
            value={metrics.activeSessions}
            icon={Smartphone}
            variant="info"
            trend={undefined}
            trendValue={undefined}
          />
          <StatCard
            label={t("security.sensitiveOps")}
            value={metrics.sensitiveLogs}
            icon={ShieldAlert}
            variant={metrics.sensitiveLogs > 0 ? "warning" : "success"}
            trend={undefined}
            trendValue={undefined}
          />
          <StatCard
            label={t("security.inactiveUsers")}
            value={metrics.inactiveUsers}
            icon={XCircle}
            variant="secondary"
            trend={undefined}
            trendValue={undefined}
          />
        </div>
      )}

      {!embedded && (
        <PremiumCard className="p-0 overflow-hidden" hoverable={false} animate={false}>
          <div className="flex flex-wrap items-center gap-2 p-3 sm:p-4">
            <span className="hidden sm:inline-flex items-center gap-1.5 text-[11px] font-black tracking-widest text-content-secondary uppercase ms-1">
              <ShieldCheck size={12} className="text-accent" />
              {t("security.quickNav")}
            </span>
            {quickLinks.map((l) => (
              <button
                key={l.href}
                type="button"
                onClick={() => navigate(l.href)}
                className="inline-flex items-center gap-2.5 rounded-xl border border-line bg-raised px-3.5 py-2.5 text-start hover:border-accent/20 hover:bg-sunken transition-colors group"
              >
                <span className={cn("h-8 w-8 rounded-lg flex items-center justify-center shrink-0", l.color)}>
                  <l.icon size={14} />
                </span>
                <span className="text-start">
                  <span className="block text-xs font-black text-content group-hover:text-accent transition-colors">{l.label}</span>
                  <span className="block text-[11px] font-bold text-content-secondary leading-none">{l.desc}</span>
                </span>
              </button>
            ))}
          </div>
        </PremiumCard>
      )}

      {syncStatus.settingsSource === "server" &&
      syncStatus.sessionsAvailable &&
      syncStatus.usersAvailable &&
      syncStatus.logsAvailable ? (
        <InlineNotice tone="success">{t("security.serverConnected")}</InlineNotice>
      ) : null}

      {syncStatus.lastMessage ? (
        <InlineNotice tone={syncStatus.settingsSource === "local" ? "warning" : "info"}>
          {syncStatus.lastMessage}
        </InlineNotice>
      ) : null}

      <Card className="rounded-3xl border border-line bg-raised p-2 shadow-sm">
        <SecondarySwitcher
          tabs={tabs.map((tab) => ({
            id: tab.id,
            label: tab.label,
            icon: tabIcon(tab.icon),
          }))}
          value={activeTab}
          onChange={setActiveTab}
          label={t("security.title")}
          disabled={loading}
        />
      </Card>

      {activeTab === "overview" ? (
        <OverviewPanel settings={settings} logs={logs} sessions={sessions} onRevokeSession={revokeSession} />
      ) : null}

      {activeTab === "users" ? (
        <div className="flex flex-col gap-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-lg font-black text-content">
                {t("securityHub.tabs.users")}
              </h2>
              <p className="text-xs font-bold text-content-secondary">
                {t("securityHub.permissions.matrixDesc")}
              </p>
            </div>
            <Button
              type="button"
              onClick={openCreate}
              className="h-10 rounded-xl bg-accent text-white hover:bg-accent/90"
            >
              {t("securityHub.permissions.addUser")}
            </Button>
          </div>

          <PermissionsMatrix
            searchTerm={permsSearch}
            setSearchTerm={setPermsSearch}
            filteredUsers={pageRows as any}
            loading={permsLoading}
            isActionLoading={isActionLoading}
            onEdit={handleEdit as any}
            onToggle={(u) => setConfirmAction({ type: "toggle", payload: u as any })}
            onDelete={(id) => setConfirmAction({ type: "delete", id })}
          />

          {total > TABLE_PAGE_SIZE ? (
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
          ) : null}

          <PermissionsModal
            open={isModalOpen}
            onOpenChange={setIsModalOpen}
            editingUser={editingUser as any}
            formData={formData}
            setFormData={setFormData}
            isActionLoading={isActionLoading}
            loading={permsLoading}
            onSubmit={handleSubmit}
          />
        </div>
      ) : null}

      {activeTab === "policies" ? (
        <PoliciesPanel settings={settings} updateSetting={updateSetting} />
      ) : null}

      {activeTab === "activity" ? <ActivityPanel logs={logs} /> : null}

      {activeTab === "suggestions" ? (
        <SuggestionsPanel
          suggestions={suggestions}
          onAdd={addSuggestion}
          loading={suggestionsLoading}
        />
      ) : null}
    </>
  );

  if (embedded) {
    return <div className="space-y-6">{body}</div>;
  }

  return <PageShell>{body}</PageShell>;
}