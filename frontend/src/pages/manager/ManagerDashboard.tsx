import { useTranslation } from "react-i18next";
import { useAuth } from "@/context/AuthContext";
import { EmptyState } from "@/components/shared/EmptyState";
import { TableCard } from "@/components/shared/TableCard";
import React, { useCallback, useEffect, useState } from "react";

import {
  Users,
  Clock,
  ShieldCheck,
  UserCheck,
  Activity,
  Zap,
  ArrowRight,
  BarChart3,
  Calendar,
  ChevronRight,
  Monitor,
} from "lucide-react";
import { dashboardService } from "@/services/dashboardService";
import { barberService } from "@/services/barberService";
import { adaptList, adaptObject } from "@/services/apiAdapter";
import { useNavigate } from "react-router-dom";
import {
  PageHeader,
  PremiumCard,
  StatCard,
  ContentPanel,
} from "@/components/shared/PremiumUI";
import { Button } from "@/components/ui/button";
import i18n from "@/i18n";
import { getIntlLocale } from "@/lib/format/locale";
import { cn } from "@/lib/core/utils";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Pagination, createPaginationState } from "@/components/shared/Pagination";
import { TABLE_PAGE_SIZE, usePagedRows } from "@/lib/ui/tablePagination";

const ManagerDashboard = () => {
  const navigate = useNavigate();
  const { t } = useTranslation("owner");
  const { user } = useAuth();

  interface ManagerStats {
    active_barbers?: number;
    today_appointments?: number;
    open_shifts?: number;
    /** Percent of due appointments completed; null = nothing due yet. */
    operational_efficiency?: number | null;
    pending_discounts?: number;
    pending_approvals?: number;
    [key: string]: unknown;
  }

  interface ManagerBarber {
    id?: string | number;
    full_name?: string;
    display_name?: string;
    job_title?: string;
    is_active?: boolean;
    commission_rate?: number;
    hire_date?: string;
    created_at?: string;
    [key: string]: unknown;
  }

  const [stats, setStats] = useState<ManagerStats | null>(null);
  const [barbers, setBarbers] = useState<ManagerBarber[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError(null);
      const [summary, barbersList] = await Promise.all([
        dashboardService.managerSummary(),
        barberService.list(),
      ]);
      setStats(adaptObject(summary, {}));
      setBarbers(adaptList(barbersList));
    } catch (error) {
      // A failed load must not render as an all-zero dashboard: the manager
      // cannot tell "quiet day" from "the request failed".
      console.error("Manager dashboard error", error);
      setLoadError(t("manager.loadFailed"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const barberRows = Array.isArray(barbers) ? barbers : [];
  const { pageRows, page, setPage, total } = usePagedRows(
    barberRows,
    TABLE_PAGE_SIZE,
  );

  if (loading)
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <div className="flex flex-col items-center gap-4 text-accent">
          <Monitor className="w-10 h-10 animate-pulse" />
          <p className="text-content-secondary font-bold text-[10px] text-center">
            {t("manager.loading")}
          </p>
        </div>
      </div>
    );

  return (
    <div className="erp-page space-y-8 pb-12">
      <PageHeader
        title={t("manager.title")}
        subtitle={t("manager.subtitle")}
        badge={t("manager.badge")}
        icon={Activity}
        actions={
          <Badge
            variant="success"
            className="h-10 px-4 rounded-xl font-black text-[10px]"
          >
            <div className="h-1.5 w-1.5 rounded-full ms-2 bg-white animate-pulse" />
            {t("manager.activeBadge")}
          </Badge>
        }
      />

      {loadError && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3 rounded-xl border border-danger/20 bg-danger-soft px-4 py-3 text-danger"
        >
          <p className="min-w-[200px] flex-1 text-xs font-bold">{loadError}</p>
          <Button variant="outline" size="sm" onClick={() => void loadData()} className="shrink-0">
            {t("manager.retry")}
          </Button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label={t("manager.activeBarbers")}
          value={`${stats?.active_barbers || 0} ${t("manager.expert")}`}
          icon={UserCheck}
          variant="primary"
        />
        <StatCard
          label={t("manager.todayAppointments")}
          value={stats?.today_appointments || 0}
          icon={Calendar}
          variant="info"
        />
        <StatCard
          label={t("manager.openShifts")}
          value={stats?.open_shifts || 0}
          icon={Users}
          variant="warning"
        />
        <StatCard
          label={t("manager.efficiency")}
          value={
            stats?.operational_efficiency == null
              ? "—"
              : `${stats.operational_efficiency}%`
          }
          icon={Zap}
          variant="success"
        />
      </div>

      <div className="grid grid-cols-1 gap-8 xl:grid-cols-3">
        <TableCard
          className="xl:col-span-2"
          title={t("manager.teamPerformanceTitle")}
          description={t("manager.teamPerformanceSubtitle")}
          count={barberRows.length}
          tools={
            <Button
              variant="ghost"
              size="sm"
              onClick={() => navigate("/manager/hr")}
              className="text-[10px] font-black uppercase"
            >
              {t("manager.manageEmployees")}{" "}
              <ArrowRight size={14} className="me-2 rotate-180" />
            </Button>
          }
          footer={
            total > TABLE_PAGE_SIZE ? (
              <div className="border-t border-line px-2 py-1">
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
            ) : undefined
          }
        >
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="border-b border-line bg-sunken/50">
                  <TableHead className="px-4 py-4 text-right text-[10px] font-black text-content-secondary sm:px-6">
                    {t("manager.barber")}
                  </TableHead>
                  <TableHead className="px-4 py-4 text-center text-[10px] font-black text-content-secondary">
                    {t("manager.status")}
                  </TableHead>
                  <TableHead className="hidden px-4 py-4 text-center text-[10px] font-black text-content-secondary md:table-cell">
                    {t("manager.commission")}
                  </TableHead>
                  <TableHead className="hidden px-4 py-4 text-center text-[10px] font-black text-content-secondary lg:table-cell">
                    {t("manager.joinDate")}
                  </TableHead>
                  <TableHead className="px-4 py-4 text-center text-[10px] font-black text-content-secondary sm:px-6">
                    {t("manager.action")}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="divide-y divide-border/40">
                {pageRows.map((barber) => (
                  <TableRow
                    key={barber.id}
                    className="group transition-all hover:bg-sunken/30"
                  >
                    <TableCell className="px-4 py-4 sm:px-6">
                      <div className="flex items-center gap-3">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-accent/10 bg-accent-soft text-xs font-black text-accent shadow-sm transition-transform group-hover:scale-110">
                          {(barber.display_name || barber.full_name)?.charAt(0) || "U"}
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-black text-content">
                            {barber.display_name || barber.full_name || t("manager.notSpecified")}
                          </p>
                          <p className="text-[11px] font-bold text-content-secondary">
                            {barber.job_title
                              ? t(`manager.jobTitles.${barber.job_title}`, {
                                  defaultValue: barber.job_title,
                                })
                              : t("manager.notSpecified")}
                          </p>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="px-4 py-4 text-center">
                      <Badge
                        variant={barber.is_active ? "success" : "secondary"}
                        className="h-5 px-2 text-[8px] font-black"
                      >
                        {barber.is_active ? t("manager.active") : t("manager.inactive")}
                      </Badge>
                    </TableCell>
                    <TableCell className="hidden px-4 py-4 text-center md:table-cell">
                      <span className="text-xs font-black text-accent">
                        {barber.commission_rate || 0}%
                      </span>
                    </TableCell>
                    <TableCell className="hidden px-4 py-4 text-center lg:table-cell">
                      <span className="text-[11px] font-bold tabular-nums text-content-secondary">
                        {barber.hire_date || barber.created_at
                          ? new Date((barber.hire_date || barber.created_at) as string).toLocaleDateString(
                              getIntlLocale(i18n.language),
                            )
                          : "—"}
                      </span>
                    </TableCell>
                    <TableCell className="px-4 py-4 text-center sm:px-6">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 rounded-lg group-hover:text-accent"
                        aria-label={t("manager.viewProfile")}
                        disabled={barber.id == null}
                        onClick={() => barber.id != null && navigate(`/manager/hr/${barber.id}`)}
                      >
                        <ChevronRight
                          className="rotate-180"
                          size={14}
                          strokeWidth={3}
                        />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </TableCard>

        <div className="space-y-8">
          <ContentPanel
            title={t("manager.quickActionsTitle")}
            subtitle={t("manager.quickActionsSubtitle")}
          >
            <div className="space-y-3">
              {[
                {
                  label: t("manager.attendanceLog"),
                  icon: UserCheck,
                  to: "/attendance",
                  variant: "success",
                },
                {
                  label: t("manager.approvalsCenter"),
                  icon: ShieldCheck,
                  to: "/approvals",
                  variant: "warning",
                },
                {
                  label: t("manager.schedule"),
                  icon: Clock,
                  to: "/bookings",
                  variant: "info",
                },
              ].map((btn, i) => (
                <button
                  key={i}
                  onClick={() => navigate(btn.to)}
                  className="group flex w-full items-center justify-between rounded-2xl border border-line bg-raised/60 p-4 text-right transition-all hover:bg-raised hover:shadow-md"
                >
                  <div className="flex items-center gap-4">
                    <div
                      className={cn(
                        "w-10 h-10 rounded-xl flex items-center justify-center transition-all group-hover:scale-110",
                        btn.variant === "success"
                          ? "bg-success-soft text-success"
                          : btn.variant === "warning"
                            ? "bg-warning-soft text-warning"
                            : "bg-info-soft text-info",
                      )}
                    >
                      <btn.icon size={18} />
                    </div>
                    <span className="text-[11px] font-black text-content-secondary group-hover:text-content">
                      {btn.label}
                    </span>
                  </div>
                  <ChevronRight
                    size={14}
                    className="text-content-secondary/30 rotate-180 group-hover:text-content"
                  />
                </button>
              ))}
            </div>
          </ContentPanel>

          <PremiumCard className="bg-raised border-2 border-warning/20 relative overflow-hidden group">
            <div className="absolute top-0 right-0 w-24 h-24 bg-warning/5 rounded-full blur-2xl -mr-12 -mt-12 group-hover:scale-150 transition-transform" />
            <div className="relative z-10 space-y-6">
              <div className="flex items-center justify-between">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-warning-soft text-warning border border-warning/10 shadow-sm">
                  <ShieldCheck size={20} />
                </div>
                <Badge
                  variant="warning"
                  className="text-[9px] font-black px-2 py-0.5"
                >
                  {t("manager.approvalsBadge")}
                </Badge>
              </div>

              {((stats?.pending_approvals ?? stats?.pending_discounts) ?? 0) > 0 ? (
                <div className="space-y-4">
                  <div>
                    <h4 className="text-2xl font-black text-content tracking-tight leading-none mb-1">
                      {stats?.pending_approvals ?? stats?.pending_discounts} {t("manager.requests")}
                    </h4>
                    <p className="text-[10px] font-bold text-content-secondary">
                      {t("manager.awaitingDecision")}
                    </p>
                  </div>
                  <Button
                    onClick={() => navigate("/approvals")}
                    variant="warning"
                    className="h-11 w-full gap-2 rounded-xl text-xs font-black"
                  >
                    {t("manager.viewRequests")} <ArrowRight size={16} />
                  </Button>
                </div>
              ) : (
                <EmptyState
                  variant="inline"
                  icon={BarChart3}
                  title={t("manager.noPending")}
                />
              )}
            </div>
          </PremiumCard>
        </div>
      </div>
    </div>
  );
};

export default ManagerDashboard;
