import { useTranslation } from "react-i18next";
import { EmptyState } from "@/components/shared/EmptyState";
import { TableCard } from "@/components/shared/TableCard";
import { useCallback, useEffect, useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { dashboardQueryKeys, OWNER_STALE_MS } from "@/lib/dashboardQueryKeys";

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
} from "lucide-react";
import { dashboardService } from "@/services/dashboardService";
import { barberService } from "@/services/barberService";
import { useNavigate } from "react-router-dom";
import { PageHeader, PremiumCard, ContentPanel } from "@/components/shared/PremiumUI";
import { DashboardErrorBanner, KpiStrip } from "@/components/shared/DashboardKit";
import { NeedsAttention } from "@/features/cashbox";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import i18n from "@/i18n";
import { getIntlLocale } from "@/lib/format/locale";
import { useAuth } from "@/context/AuthContext";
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
import { TABLE_PAGE_SIZE } from "@/lib/ui/tablePagination";

/**
 * Wire shapes of the two dashboard reads.
 *
 * `/dashboard/manager-summary` is snake_case (its Pydantic schema has no alias
 * generator), while `/barbers` serializes `EmployeeListItem` with
 * `alias_generator=toCamel` → camelCase. Typing them here, instead of an
 * inline `[key: string]: unknown`, is what makes a renamed field a compile
 * error rather than a silent "غير محدد" cell.
 */
interface ManagerStats {
  active_barbers?: number;
  today_appointments?: number;
  completed_today?: number;
  open_shifts?: number;
  /** Percent of due appointments completed; null = nothing due yet. */
  operational_efficiency?: number | null;
  pending_discounts?: number;
  pending_approvals?: number;
  [key: string]: unknown;
}

interface ManagerBarber {
  id?: string | number;
  fullName?: string;
  displayName?: string;
  jobTitle?: string;
  isActive?: boolean;
  commissionRate?: number | string;
  hireDate?: string;
  [key: string]: unknown;
}

/** Waits for typing to settle before hitting the server. */
function useDebouncedValue<T>(value: T, delayMs = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

const ManagerDashboard = () => {
  const navigate = useNavigate();
  const { t } = useTranslation("owner");
  const { user } = useAuth();
  // Mirrors /owner/cashbox's route guard (OWNER/ADMIN/CASHIER/ACCOUNTANT).
  // A MANAGER sees the vault counts but must not be sent to a page that
  // bounces them back to their home route.
  const canOpenCashbox = ["OWNER", "ADMIN", "CASHIER", "ACCOUNTANT"].includes(
    String(user?.role || "").toUpperCase(),
  );

  const queryClient = useQueryClient();

  const summaryQuery = useQuery<ManagerStats>({
    queryKey: dashboardQueryKeys.managerSummary,
    queryFn: () => dashboardService.managerSummary(),
    staleTime: OWNER_STALE_MS,
  });
  const [teamSearch, setTeamSearch] = useState("");
  const [page, setPage] = useState(1);
  const debouncedSearch = useDebouncedValue(teamSearch.trim());

  // A new result set is a new first page.
  useEffect(() => {
    setPage(1);
  }, [debouncedSearch]);

  const barbersQuery = useQuery<{ items: ManagerBarber[]; total: number }>({
    // Params are part of the key: one page must never serve another page's
    // rows. Socket invalidation still matches the ["dashboard"] root.
    queryKey: [...dashboardQueryKeys.barbers, { page, search: debouncedSearch }],
    queryFn: async () => {
      const result = await barberService.list({
        limit: TABLE_PAGE_SIZE,
        offset: (page - 1) * TABLE_PAGE_SIZE,
        search: debouncedSearch || undefined,
      });
      return { items: result.items as ManagerBarber[], total: result.total };
    },
    staleTime: OWNER_STALE_MS,
    // Keep the current page on screen while the next one loads.
    placeholderData: keepPreviousData,
  });

  const stats: ManagerStats | null = summaryQuery.data ?? null;
  const barbers: ManagerBarber[] = barbersQuery.data?.items ?? [];
  const total = barbersQuery.data?.total ?? 0;
  const loading = summaryQuery.isLoading || barbersQuery.isLoading;
  // A failed load must not render as an all-zero dashboard: the manager
  // cannot tell "quiet day" from "the request failed". React Query retains
  // the previous data on background failures, so the banner doubles as the
  // stale-data signal.
  const loadError =
    summaryQuery.error || barbersQuery.error ? t("manager.loadFailed") : null;

  const loadData = useCallback(async () => {
    await Promise.all([
      queryClient.refetchQueries({
        queryKey: dashboardQueryKeys.managerSummary,
        exact: true,
      }),
      // The roster key now carries {page, search}: invalidate its prefix.
      queryClient.invalidateQueries({ queryKey: dashboardQueryKeys.barbers }),
    ]);
  }, [queryClient]);

  // `pending_approvals` already sums discounts + invoice adjustments; the old
  // `?? pending_discounts` fallback only fired when the key was missing, never
  // when it was 0, so it was dead weight.
  const pendingApprovals = stats?.pending_approvals ?? 0;

  const todayLabel = new Date().toLocaleDateString(getIntlLocale(i18n.language), {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
  const lastUpdated = Math.max(
    summaryQuery.dataUpdatedAt || 0,
    barbersQuery.dataUpdatedAt || 0,
  );
  const updatedTime = lastUpdated
    ? new Date(lastUpdated).toLocaleTimeString(getIntlLocale(i18n.language), {
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";

  if (loading)
    return (
      <div
        role="status"
        aria-live="polite"
        aria-busy="true"
        className="erp-page space-y-8 pb-12"
      >
        <span className="sr-only">{t("manager.loading")}</span>
        <div className="space-y-3">
          <Skeleton className="h-8 w-52" />
          <Skeleton className="h-4 w-72" />
        </div>
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} className="h-20 rounded-2xl" />
          ))}
        </div>
        <div className="grid gap-8 xl:grid-cols-3">
          <Skeleton className="h-80 rounded-2xl xl:col-span-2" />
          <Skeleton className="h-80 rounded-2xl" />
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
          loadError ? undefined : (
            <Badge
              variant="success"
              className="h-10 px-4 rounded-xl font-black text-[10px]"
            >
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 rounded-full ms-2 bg-white animate-pulse"
              />
              {t("manager.activeBadge")}
            </Badge>
          )
        }
      />

      {loadError && (
        <DashboardErrorBanner
          message={loadError}
          retryLabel={t("manager.retry")}
          onRetry={() => {
            void loadData().catch(() => undefined);
          }}
        />
      )}

      {/* Context strip: what day this is, whether the desk is live, and how
          fresh the numbers are. All derived from data already on the page. */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[11px] font-bold text-content-secondary">
        <span className="inline-flex items-center gap-1.5">
          <Calendar size={12} aria-hidden="true" />
          {todayLabel}
        </span>
        <span aria-hidden="true">·</span>
        <span className="inline-flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className={cn(
              "h-1.5 w-1.5 rounded-full",
              stats?.open_shifts ? "bg-success" : "bg-content-tertiary",
            )}
          />
          {stats?.open_shifts ? t("manager.shiftOpen") : t("manager.shiftClosed")}
        </span>
        {lastUpdated > 0 && (
          <span className="ms-auto inline-flex items-center gap-1.5 text-content-tertiary">
            <Clock size={12} aria-hidden="true" />
            {t("manager.lastUpdated", { time: updatedTime })}
          </span>
        )}
      </div>

      <KpiStrip
        ariaLabel={t("manager.title")}
        variant="cards"
        items={[
          {
            key: "activeBarbers",
            label: t("manager.activeBarbers"),
            value: `${stats?.active_barbers || 0} ${t("manager.expert")}`,
            icon: UserCheck,
            tone: "accent",
            onClick: () => navigate("/manager/hr"),
          },
          {
            key: "todayAppointments",
            label: t("manager.todayAppointments"),
            value: stats?.today_appointments || 0,
            hint: `${t("manager.completedToday")}: ${stats?.completed_today ?? 0}`,
            icon: Calendar,
            tone: "info",
            onClick: () => navigate("/appointments"),
          },
          {
            key: "openShifts",
            label: t("manager.openShifts"),
            value: stats?.open_shifts || 0,
            hint: stats?.open_shifts ? t("manager.shiftOpen") : t("manager.shiftClosed"),
            icon: Users,
            tone: "warning",
            onClick: () => navigate("/owner/cashbox-settlement"),
          },
          {
            key: "efficiency",
            label: t("manager.efficiency"),
            value:
              stats?.operational_efficiency == null
                ? "—"
                : `${stats.operational_efficiency}%`,
            hint: t("manager.efficiencyHint"),
            icon: Zap,
            tone: "success",
          },
        ]}
      />

      {/* Server-aggregated decisions waiting on a human (approvals, unsettled
          shifts, shortages, unclosed months) — shared with the cashbox desk. */}
      <NeedsAttention
        resolveHref={(item) =>
          !canOpenCashbox && item.href.startsWith("/owner/cashbox")
            ? null
            : item.href
        }
        blockedHint={t("manager.cashboxAccessHint")}
      />

      <div className="grid grid-cols-1 gap-8 xl:grid-cols-3">
        <TableCard
          className="xl:col-span-2"
          title={t("manager.teamPerformanceTitle")}
          description={t("manager.teamPerformanceSubtitle")}
          count={total}
          empty={barbers.length === 0}
          emptyTitle={
            barbersQuery.isError
              ? t("manager.teamLoadFailed")
              : debouncedSearch
                ? t("manager.noTeamMatches")
                : t("manager.noTeamTitle")
          }
          emptyDescription={
            barbersQuery.isError || !debouncedSearch
              ? t("manager.noTeamDescription")
              : undefined
          }
          emptyAction={
            barbersQuery.isError ? (
              <Button variant="outline" size="sm" onClick={() => void barbersQuery.refetch()}>
                {t("manager.retry")}
              </Button>
            ) : debouncedSearch ? (
              <Button variant="outline" size="sm" onClick={() => setTeamSearch("")}>
                {t("manager.clearFilters")}
              </Button>
            ) : undefined
          }
          tools={
            <div className="flex flex-wrap items-center gap-2">
              <Input
                value={teamSearch}
                onChange={(event) => setTeamSearch(event.target.value)}
                placeholder={t("manager.searchTeam")}
                aria-label={t("manager.searchTeam")}
                className="h-8 w-36 rounded-lg text-[11px] sm:w-44"
              />
              <Button
                variant="ghost"
                size="sm"
                onClick={() => navigate("/manager/hr")}
                className="text-[10px] font-black uppercase"
              >
                {t("manager.manageEmployees")}{" "}
                <ArrowRight size={14} className="me-2 rotate-180" />
              </Button>
            </div>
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
                  <TableHead className="px-4 py-4 text-start text-[10px] font-black text-content-secondary sm:px-6">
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
                {barbers.map((barber, index) => (
                  <TableRow
                    key={barber.id ?? index}
                    className="group transition-all hover:bg-sunken/30"
                  >
                    <TableCell className="px-4 py-4 sm:px-6">
                      <div className="flex items-center gap-3">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-accent/10 bg-accent-soft text-xs font-black text-accent shadow-sm transition-transform group-hover:scale-110">
                          {(barber.displayName || barber.fullName)?.charAt(0) || "U"}
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-black text-content">
                            {barber.displayName || barber.fullName || t("manager.notSpecified")}
                          </p>
                          <p className="text-[11px] font-bold text-content-secondary">
                            {barber.jobTitle
                              ? t(`manager.jobTitles.${barber.jobTitle}`, {
                                  defaultValue: barber.jobTitle,
                                })
                              : t("manager.notSpecified")}
                          </p>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="px-4 py-4 text-center">
                      <Badge
                        variant={barber.isActive ? "success" : "secondary"}
                        className="h-5 px-2 text-[8px] font-black"
                      >
                        {barber.isActive ? t("manager.active") : t("manager.inactive")}
                      </Badge>
                    </TableCell>
                    <TableCell className="hidden px-4 py-4 text-center md:table-cell">
                      <span className="text-xs font-black text-accent">
                        {Number(barber.commissionRate ?? 0)}%
                      </span>
                    </TableCell>
                    <TableCell className="hidden px-4 py-4 text-center lg:table-cell">
                      <span className="text-[11px] font-bold tabular-nums text-content-secondary">
                        {barber.hireDate
                          ? new Date(barber.hireDate).toLocaleDateString(
                              getIntlLocale(i18n.language),
                            )
                          : "—"}
                      </span>
                    </TableCell>
                    <TableCell className="px-4 py-4 text-center sm:px-6">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-10 w-10 rounded-lg group-hover:text-accent"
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
                  className="group flex w-full items-center justify-between rounded-2xl border border-line bg-raised/60 p-4 text-start transition-all hover:bg-raised hover:shadow-md"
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

          <PremiumCard className="relative overflow-hidden border border-warning/25 bg-gradient-to-br from-warning-soft via-raised to-raised group" hoverable={false}>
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

              {pendingApprovals > 0 ? (
                <div className="space-y-4">
                  <div>
                    <h4 className="text-2xl font-black text-content tracking-tight leading-none mb-1">
                      {pendingApprovals} {t("manager.requests")}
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
