import React, { useEffect, useState, useCallback } from "react";
import { toast } from "react-hot-toast";
import {
  Activity,
  AlertTriangle,
  ClipboardList,
  Download,
  Printer,
  RefreshCw,
  Search,
  ShieldCheck,
  RotateCcw,
} from "lucide-react";
import { activityLogService } from "@/services/activityLogService";
import api from "@/services/api";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { EmptyState } from "@/components/shared/EmptyState";
import { Pagination, createPaginationState } from "@/components/shared/Pagination";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { TableCard } from "@/components/shared/TableCard";
import { PageHeader, PremiumCard, SkeletonCard } from "@/components/shared/PremiumUI";
import { formatDateTime, formatNumber } from "@/lib/core/utils";
import { useTranslation } from "react-i18next";
import { useAuth } from "@/context/AuthContext";
import type { TFunction } from "i18next";

const PAGE_SIZE = 15;

const ACTION_OPTIONS = [
  { value: "all", label: "activityLogs.actionAll" },
  { value: "create", label: "activityLogs.actCreate" },
  { value: "update", label: "activityLogs.actUpdate" },
  { value: "delete", label: "activityLogs.actDelete" },
  { value: "login", label: "activityLogs.actLogin" },
  { value: "logout", label: "activityLogs.actLogout" },
  { value: "cancel", label: "activityLogs.actCancel" },
  { value: "refund", label: "activityLogs.actRefund" },
  { value: "discount", label: "activityLogs.actDiscount" },
  { value: "permission", label: "activityLogs.actPermission" },
  { value: "UPDATE_BUSINESS_SETTINGS", label: "activityLogs.actSettings" },
  { value: "UPDATE_WORKING_HOURS", label: "activityLogs.actHours" },
  { value: "PUBLISH_PUBLIC_SITE", label: "activityLogs.actPublish" },
] as const;

const ENTITY_OPTIONS = [
  { value: "all", label: "activityLogs.entityAll" },
  { value: "user", label: "activityLogs.entUser" },
  { value: "employee", label: "activityLogs.entEmployee" },
  { value: "customer", label: "activityLogs.entCustomer" },
  { value: "product", label: "activityLogs.entProduct" },
  { value: "service", label: "activityLogs.entService" },
  { value: "invoice", label: "activityLogs.entInvoice" },
  { value: "expense", label: "activityLogs.entExpense" },
  { value: "appointment", label: "activityLogs.entAppointment" },
  { value: "BusinessSettings", label: "activityLogs.entSettings" },
] as const;

const ACTION_LABEL: Record<string, string> = {
  create: "activityLogs.actCreate",
  update: "activityLogs.actUpdate",
  delete: "activityLogs.actDelete",
  login: "activityLogs.actLogin",
  logout: "activityLogs.actLogout",
  cancel: "activityLogs.actCancel",
  refund: "activityLogs.actRefund",
  discount: "activityLogs.actDiscount",
  permission: "activityLogs.actPermission",
  update_business_settings: "activityLogs.actSettings",
  update_working_hours: "activityLogs.actHours",
  publish_public_site: "activityLogs.actPublish",
};

const ENTITY_LABEL: Record<string, string> = {
  user: "activityLogs.entUser",
  employee: "activityLogs.entEmployee",
  customer: "activityLogs.entCustomer",
  product: "activityLogs.entProduct",
  service: "activityLogs.entService",
  invoice: "activityLogs.entInvoice",
  expense: "activityLogs.entExpense",
  appointment: "activityLogs.entAppointment",
  businesssettings: "activityLogs.entSettings",
};

function formatAction(value: unknown, t: TFunction) {
  if (!value) return t("activityLogs.unspecified");
  const k = String(value).trim().toLowerCase();
  return ACTION_LABEL[k] ? t(ACTION_LABEL[k]) : String(value).replace(/_/g, " ");
}

function formatEntity(value: unknown, t: TFunction) {
  if (!value) return t("activityLogs.generalEntity");
  const k = String(value).trim().toLowerCase();
  return ENTITY_LABEL[k] ? t(ENTITY_LABEL[k]) : String(value).replace(/_/g, " ");
}

export default function ActivityLogs() {
  const { t, i18n } = useTranslation("common");
  const { user } = useAuth();
  const [searchTerm, setSearchTerm] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [actionFilter, setActionFilter] = useState("all");
  const [entityFilter, setEntityFilter] = useState("all");
  const [userFilter, setUserFilter] = useState("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");

  const [logs, setLogs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [page, setPage] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchTerm.trim());
      setPage(1);
    }, 400);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  const buildParams = useCallback(
    (overrides: Record<string, unknown> = {}) => {
      const base: Record<string, unknown> = {
        page,
        page_size: PAGE_SIZE,
        ...(debouncedSearch ? { search: debouncedSearch } : {}),
        ...(actionFilter !== "all" ? { action: actionFilter } : {}),
        ...(entityFilter !== "all" ? { entity_type: entityFilter } : {}),
        ...(userFilter !== "all" ? { user_id: userFilter === "me" ? user?.id : userFilter } : {}),
        ...(fromDate ? { start_date: fromDate } : {}),
        ...(toDate ? { end_date: toDate } : {}),
        ...overrides,
      };
      return base;
    },
    [page, debouncedSearch, actionFilter, entityFilter, userFilter, fromDate, toDate, user?.id],
  );

  const fetchLogs = useCallback(
    async ({ background = false }: { background?: boolean } = {}) => {
      try {
        if (background) setRefreshing(true);
        else setLoading(true);
        setLoadError(null);

        const response = await activityLogService.list(buildParams() as Record<string, unknown>);
        setLogs(response.items || []);
        setTotalCount(response.total || 0);
      } catch (error) {
        console.error("Activity logs load error:", error);
        setLoadError(t("activityLogs.loadError"));
        toast.error(t("activityLogs.loadErrorTitle"));
        setLogs([]);
        setTotalCount(0);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [buildParams, t],
  );

  useEffect(() => {
    fetchLogs();
  }, [fetchLogs]);

  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));

  const hasActiveFilters =
    debouncedSearch !== "" || actionFilter !== "all" || entityFilter !== "all" || userFilter !== "all" || fromDate !== "" || toDate !== "";

  const handleReset = useCallback(() => {
    setSearchTerm("");
    setDebouncedSearch("");
    setActionFilter("all");
    setEntityFilter("all");
    setUserFilter("all");
    setFromDate("");
    setToDate("");
    setPage(1);
  }, []);

  const handlePrint = useCallback(() => window.print(), []);

  const handleExport = useCallback(async () => {
    if (exporting) return;
    setExporting(true);
    try {
      // Single server-side export (was up to 10 sequential page fetches
      // assembled client-side). The server caps at 2000 rows and reports
      // truncation via X-Export-Truncated so a partial file is never
      // presented as complete.
      const res = await api.get("/activity-logs/export", {
        params: {
          locale: i18n.language?.startsWith("en") ? "en" : "ar",
          ...(debouncedSearch ? { search: debouncedSearch } : {}),
          ...(actionFilter !== "all" ? { action: actionFilter } : {}),
          ...(entityFilter !== "all" ? { entity_type: entityFilter } : {}),
          ...(userFilter !== "all" ? { user_id: userFilter === "me" ? user?.id : userFilter } : {}),
          ...(fromDate ? { start_date: fromDate } : {}),
          ...(toDate ? { end_date: toDate } : {}),
        },
        responseType: "blob",
      });
      const total = Number(res.headers?.["x-export-total"] ?? 0);
      if (!total) {
        toast.error(t("activityLogs.exportNoData"));
        return;
      }
      const url = URL.createObjectURL(res.data as Blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `activity_logs_${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      if (res.headers?.["x-export-truncated"] === "true") {
        toast.success(t("activityLogs.exportPartial", {
          exported: formatNumber(2000),
          total: formatNumber(total),
          limit: formatNumber(2000),
        }));
      } else {
        toast.success(t("activityLogs.exportSuccess", { n: formatNumber(total) }));
      }
    } catch {
      toast.error(t("activityLogs.exportFailed"));
    } finally {
      setExporting(false);
    }
  }, [exporting, debouncedSearch, actionFilter, entityFilter, fromDate, toDate, t, i18n.language]);

  if (loading && logs.length === 0 && !loadError) {
    return (
      <div className="erp-page-container space-y-6 pb-16">
        <PageHeader title={t("activityLogs.title")} subtitle={t("activityLogs.subtitleShort")} badge={t("activityLogs.badge")} icon={ClipboardList} />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <SkeletonCard variant="stats" />
          <SkeletonCard variant="stats" />
        </div>
        <SkeletonCard variant="content" />
      </div>
    );
  }

  return (
    <div className="erp-page-container space-y-6 pb-16">
      <PageHeader
        title={t("activityLogs.title")}
        subtitle={t("activityLogs.subtitle")}
        badge={t("activityLogs.badge")}
        icon={ClipboardList}
        actions={
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <Button
              variant="outline"
              onClick={handleExport}
              loading={exporting}
              disabled={exporting || (totalCount === 0 && logs.length === 0)}
              title={t("activityLogs.exportTitle", { count: totalCount, n: formatNumber(totalCount) })}
              className="h-11 rounded-xl px-4 text-xs font-black"
            >
              <Download size={15} className="ms-1.5" /> {t("activityLogs.exportCsv")}
            </Button>
            <Button variant="outline" onClick={handlePrint} className="h-11 rounded-xl px-4 text-xs font-black">
              <Printer size={15} className="ms-1.5" /> {t("activityLogs.printPdf")}
            </Button>
            <Button onClick={() => fetchLogs({ background: true })} loading={refreshing} disabled={loading} className="h-11 rounded-xl px-5 text-xs font-black">
              <RefreshCw size={15} className="ms-1.5" /> {t("activityLogs.refresh")}
            </Button>
          </div>
        }
      />

      {/* Summary — from total, not page-local regex */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <PremiumCard className="p-5" hoverable={false} animate={false}>
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[10px] font-black tracking-widest text-content-secondary uppercase">{t("activityLogs.totalInRange")}</div>
              <div className="text-2xl font-black tabular-nums text-content mt-1">{formatNumber(totalCount)}</div>
              <div className="text-[11px] font-bold text-content-secondary mt-1">{t("activityLogs.reflectsFilters")}</div>
            </div>
            <div className="h-11 w-11 rounded-2xl bg-accent/10 border border-accent/10 flex items-center justify-center text-accent shrink-0">
              <ClipboardList size={20} />
            </div>
          </div>
        </PremiumCard>
        <PremiumCard className="p-5" hoverable={false} animate={false}>
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[10px] font-black tracking-widest text-content-secondary uppercase">{t("activityLogs.currentPage")}</div>
              <div className="text-2xl font-black tabular-nums text-content mt-1">{formatNumber(logs.length)}</div>
              <div className="text-[11px] font-bold text-content-secondary mt-1">
                {t("activityLogs.pageOf", { page: formatNumber(page), total: formatNumber(totalPages) })}
              </div>
            </div>
            <div className="h-11 w-11 rounded-2xl bg-sunken border border-line flex items-center justify-center text-content-secondary shrink-0">
              <Activity size={20} />
            </div>
          </div>
        </PremiumCard>
      </div>

      {/* Filters */}
      <PremiumCard className="p-4 sm:p-5 print:hidden" hoverable={false} animate={false}>
        <div className="flex items-center gap-2 mb-3">
          <ShieldCheck size={14} className="text-accent" />
          <span className="text-[11px] font-black tracking-widest text-content-secondary uppercase">{t("activityLogs.filtersTitle")}</span>
          {hasActiveFilters && (
            <Button variant="ghost" size="sm" onClick={handleReset} className="me-auto h-8 gap-1 rounded-xl text-xs font-black">
              <RotateCcw size={12} /> {t("activityLogs.reset")}
            </Button>
          )}
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-[1.4fr_1fr_1fr_1fr_1fr_auto]">
          <div className="space-y-1.5">
            <label htmlFor="activity-search" className="text-[10px] font-black tracking-widest text-content-secondary uppercase">
              {t("activityLogs.search")}
            </label>
            <div className="relative">
              <Search size={14} className="absolute start-3.5 top-1/2 -translate-y-1/2 text-content-secondary" />
              <Input
                id="activity-search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder={t("activityLogs.searchPlaceholder")}
                aria-label={t("activityLogs.searchAria")}
                className="h-11 ps-10 rounded-xl bg-sunken border-line font-bold"
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="activity-action-filter" className="text-[10px] font-black tracking-widest text-content-secondary uppercase">{t("activityLogs.action")}</label>
            <Select
              value={actionFilter}
              onValueChange={(v) => {
                setActionFilter(v);
                setPage(1);
              }}
            >
              <SelectTrigger id="activity-action-filter" className="h-11 rounded-xl bg-sunken border-line font-bold">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ACTION_OPTIONS.map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    {t(o.label)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="activity-entity-filter" className="text-[10px] font-black tracking-widest text-content-secondary uppercase">{t("activityLogs.entity")}</label>
            <Select
              value={entityFilter}
              onValueChange={(v) => {
                setEntityFilter(v);
                setPage(1);
              }}
            >
              <SelectTrigger id="activity-entity-filter" className="h-11 rounded-xl bg-sunken border-line font-bold">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ENTITY_OPTIONS.map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    {t(o.label)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="activity-user-filter" className="text-[10px] font-black tracking-widest text-content-secondary uppercase">
              {t("activityLogs.user")}
            </label>
            <Select
              value={userFilter}
              onValueChange={(v) => {
                setUserFilter(v);
                setPage(1);
              }}
            >
              <SelectTrigger id="activity-user-filter" className="h-11 rounded-xl bg-sunken border-line font-bold">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem key="all" value="all">
                  {t("activityLogs.userAll")}
                </SelectItem>
                <SelectItem key="me" value="me">
                  {t("activityLogs.userMe")}
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="activity-from" className="text-[10px] font-black tracking-widest text-content-secondary uppercase">
              {t("activityLogs.fromDate")}
            </label>
            <Input
              id="activity-from"
              type="date"
              value={fromDate}
              max={toDate || undefined}
              onChange={(e) => {
                setFromDate(e.target.value);
                setPage(1);
              }}
              aria-label={t("activityLogs.fromDate")}
              className="h-11 rounded-xl bg-sunken border-line font-bold"
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="activity-to" className="text-[10px] font-black tracking-widest text-content-secondary uppercase">
              {t("activityLogs.toDate")}
            </label>
            <Input
              id="activity-to"
              type="date"
              value={toDate}
              min={fromDate || undefined}
              onChange={(e) => {
                setToDate(e.target.value);
                setPage(1);
              }}
              aria-label={t("activityLogs.toDate")}
              className="h-11 rounded-xl bg-sunken border-line font-bold"
            />
          </div>
        </div>
        <div className="mt-3 flex items-center gap-2 text-[11px] font-bold text-content-secondary">
          <span className="tabular-nums">
            {t("activityLogs.recordsInRange", { count: totalCount, n: formatNumber(totalCount) })}
          </span>
          {hasActiveFilters && <span className="h-1 w-1 rounded-full bg-border" />}
          {hasActiveFilters && <span>{t("activityLogs.activeFilters")}</span>}
        </div>
      </PremiumCard>

      {loadError ? (
        <PremiumCard className="border-dashed" hoverable={false} animate={false}>
          <div className="flex flex-col items-center gap-4 py-14 text-center">
            <div className="h-12 w-12 rounded-2xl bg-danger-soft border border-danger/10 flex items-center justify-center text-danger">
              <AlertTriangle size={22} />
            </div>
            <div>
              <p className="text-sm font-black text-content">{t("activityLogs.loadErrorTitle")}</p>
              <p className="text-xs font-bold text-content-secondary mt-1 max-w-md">{loadError}</p>
            </div>
            <Button onClick={() => fetchLogs()} loading={loading} className="h-11 rounded-xl px-6 text-xs font-black">
              <RefreshCw size={14} className="ms-1.5" /> {t("activityLogs.retry")}
            </Button>
          </div>
        </PremiumCard>
      ) : (
        <TableCard
          title={t("activityLogs.tableTitle")}
          count={logs.length}
          footer={
            totalPages > 1 ? (
              <div className="print:hidden">
                <Pagination
                  paginator={createPaginationState({
                    page,
                    size: PAGE_SIZE,
                    total: totalCount,
                  })}
                  onPageChange={(p) => setPage(p)}
                  showSizeChanger={false}
                  locale={i18n.language?.startsWith("en") ? "en" : "ar"}
                />
                <div className="px-3 pb-2 text-center text-[10px] font-bold text-content-secondary">
                  {t("activityLogs.showing", { shown: formatNumber(logs.length), total: formatNumber(totalCount), page: formatNumber(page), totalPages: formatNumber(totalPages) })}
                </div>
              </div>
            ) : undefined
          }
        >
          {/* Desktop table */}
          <div className="hidden lg:block overflow-x-auto custom-scrollbar">
            <Table>
              <TableHeader className="bg-sunken/30">
                <TableRow className="hover:bg-transparent border-line/40 h-12">
                  <TableHead className="font-black text-content-secondary px-5 text-start text-[10px] tracking-widest whitespace-nowrap">
                    {t("activityLogs.colUser")}
                  </TableHead>
                  <TableHead className="font-black text-content-secondary text-start text-[10px] tracking-widest whitespace-nowrap">
                    {t("activityLogs.action")}
                  </TableHead>
                  <TableHead className="font-black text-content-secondary text-start text-[10px] tracking-widest whitespace-nowrap">
                    {t("activityLogs.entity")}
                  </TableHead>
                  <TableHead className="font-black text-content-secondary text-start text-[10px] tracking-widest">{t("activityLogs.colDescription")}</TableHead>
                  <TableHead className="font-black text-content-secondary text-start text-[10px] tracking-widest whitespace-nowrap">
                    {t("activityLogs.colTime")}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {logs.map((log: any) => (
                  <TableRow key={log.id} className="border-line/40 hover:bg-sunken/30">
                    <TableCell className="px-5 py-4 max-w-[180px]">
                      <span className="font-bold text-content text-sm truncate block" title={String(log.user_name || t("activityLogs.systemUser"))}>
                        {log.user_name || t("activityLogs.systemUser")}
                      </span>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <Badge variant="outline" className="rounded-full border-line bg-sunken px-2.5 py-1 text-[11px] font-black">
                        {formatAction(log.action, t)}
                      </Badge>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <span className="inline-flex rounded-full bg-sunken border border-line px-2.5 py-1 text-[11px] font-bold text-content-secondary">
                        {formatEntity(log.entity_type, t)}
                      </span>
                    </TableCell>
                    <TableCell className="max-w-[420px]">
                      <span className="block truncate text-sm font-bold text-content" title={String(log.description || t("activityLogs.noDescription"))}>
                        {log.description || t("activityLogs.noDescription")}
                      </span>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-xs font-bold tabular-nums text-content-secondary" title={log.created_at ? formatDateTime(log.created_at) : ""}>
                      {log.created_at ? formatDateTime(log.created_at) : "—"}
                    </TableCell>
                  </TableRow>
                ))}
                {logs.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={5}>
                      <EmptyState variant="table"
                        icon={ClipboardList}
                        title={t("activityLogs.emptyTitle")}
                        message={
                          hasActiveFilters
                            ? t("activityLogs.emptyFiltered")
                            : t("activityLogs.emptyPlain")
                        }
                      />
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>

          {/* Mobile cards */}
          <div className="grid gap-3 p-4 lg:hidden">
            {logs.length === 0 ? (
              <EmptyState variant="table"
                icon={ClipboardList}
                title={t("activityLogs.emptyTitle")}
                message={
                  hasActiveFilters
                    ? t("activityLogs.emptyFiltered")
                    : t("activityLogs.emptyPlain")
                }
              />
            ) : (
              logs.map((log: any) => (
                <div key={log.id} className="rounded-2xl border border-line bg-raised p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-black text-content truncate" title={String(log.user_name || t("activityLogs.systemUser"))}>
                        {log.user_name || t("activityLogs.systemUser")}
                      </div>
                      <div className="text-[11px] font-bold text-content-secondary tabular-nums mt-0.5">
                        {log.created_at ? formatDateTime(log.created_at) : "—"}
                      </div>
                    </div>
                    <Badge variant="outline" className="shrink-0 rounded-full text-[11px] font-black">
                      {formatAction(log.action, t)}
                    </Badge>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="inline-flex rounded-full bg-sunken border px-2.5 py-1 text-[11px] font-bold text-content-secondary">
                      {formatEntity(log.entity_type, t)}
                    </span>
                  </div>
                  <p className="text-sm font-bold leading-relaxed text-content line-clamp-3" title={String(log.description || "")}>
                    {log.description || t("activityLogs.noDescription")}
                  </p>
                </div>
              ))
            )}
          </div>
        </TableCard>
      )}
    </div>
  );
}
