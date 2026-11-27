import { useCallback, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  BarChart3,
  Briefcase,
  CalendarDays,
  Receipt,
  RefreshCw,
  Search,
  Trophy,
  UserCheck,
  Users,
  Wallet,
} from "lucide-react";
import { toast } from "react-hot-toast";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn, formatCurrency, formatNumber } from "@/lib/core/utils";
import { motion, AnimatePresence } from "framer-motion";
import { useNavigate } from "react-router-dom";
import { PremiumCard, StatCard } from "@/components/shared/PremiumUI";
import { useTranslation } from "react-i18next";
import { Pagination, createPaginationState } from "@/components/shared/Pagination";
import { useEmployeePerformance } from "@/hooks/useApi";
import {
  Podium,
  SalesChart,
  SYSTEM_LINKS,
  LINK_COLORS,
  PRESET_OPTIONS,
  EmployeeInvoiceDialog,
  EmployeeHero,
  firstDayOfMonth,
  presetRange,
  todayKey,
  type ReportPreset,
  type DrillEmployee,
} from "@/features/reports";

const PAGE_SIZE = 25;
const EXPORT_PAGE_SIZE = 200;
const AVATAR_TONES = [
  "from-primary to-primary-strong",
  "from-emerald-500 to-teal-600",
  "from-amber-500 to-orange-600",
  "from-sky-500 to-indigo-600",
  "from-rose-500 to-pink-600",
  "from-violet-500 to-purple-600",
  "from-lime-500 to-green-600",
  "from-cyan-500 to-blue-600",
] as const;
function avatarTone(name: string): string {
  let h = 0;
  const s = String(name || "");
  for (let i = 0; i < s.length; i += 1) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return AVATAR_TONES[h % AVATAR_TONES.length];
}
type SortKey = "employee_name" | "sales" | "commission" | "service_count" | "invoice_count" | "avg_ticket";

/** Sortable column header — keyboard accessible, shows direction only when active. */
function SortableHead({
  label,
  field,
  sortKey,
  sortDir,
  onSort,
  className,
  align = "start",
}: {
  label: string;
  field: SortKey;
  sortKey: SortKey;
  sortDir: "asc" | "desc";
  onSort: (key: SortKey) => void;
  className?: string;
  align?: "start" | "center";
}) {
  const active = sortKey === field;
  const Icon = active ? (sortDir === "desc" ? ArrowDown : ArrowUp) : ArrowUpDown;
  return (
    <TableHead
      className={cn("px-4 py-4 sm:px-5", className)}
      aria-sort={active ? (sortDir === "desc" ? "descending" : "ascending") : undefined}
    >
      <button
        type="button"
        onClick={() => onSort(field)}
        className={cn(
          "group inline-flex items-center gap-1.5 uppercase tracking-widest transition-colors hover:text-content focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 rounded",
          active ? "text-primary" : "text-content-secondary",
          align === "center" && "mx-auto",
        )}
      >
        {label}
        <Icon size={12} strokeWidth={2.5} className={cn("transition-all", active ? "opacity-100" : "opacity-40 group-hover:opacity-80")} />
      </button>
    </TableHead>
  );
}

export default function EmployeeReports() {
  const { t, i18n } = useTranslation("owner");
  const lang: "ar" | "en" = (i18n.resolvedLanguage || i18n.language || "ar").startsWith("en") ? "en" : "ar";
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [fromDate, setFromDate] = useState(firstDayOfMonth());
  const [toDate, setToDate] = useState(todayKey());
  const [preset, setPreset] = useState<ReportPreset>("month");
  const [page, setPage] = useState(1);
  const [sortKey, setSortKey] = useState<SortKey>("sales");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [exporting, setExporting] = useState(false);
  const [drill, setDrill] = useState<DrillEmployee | null>(null);

  // One bounded fetch of the whole roster for the range — a salon has tens
  // of employees, not thousands, so the table filters/sorts/paginates
  // instantly on the client and never refetches for search keystrokes.
  const { data, isLoading, isFetching, error, refetch } = useEmployeePerformance({
    from_date: fromDate,
    to_date: toDate,
    page: 1,
    page_size: EXPORT_PAGE_SIZE,
  });

  // Same-length previous window for the period-over-period comparison KPI.
  const prevRange = useMemo(() => {
    const from = new Date(`${fromDate}T00:00:00`);
    const to = new Date(`${toDate}T00:00:00`);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from > to) return null;
    const days = Math.round((to.getTime() - from.getTime()) / 86400000) + 1;
    const end = new Date(from);
    end.setDate(end.getDate() - 1);
    const start = new Date(end);
    start.setDate(start.getDate() - (days - 1));
    const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    return { from: key(start), to: key(end) };
  }, [fromDate, toDate]);
  const { data: prevData } = useEmployeePerformance({
    from_date: prevRange?.from || fromDate,
    to_date: prevRange?.to || toDate,
    page: 1,
    page_size: 1,
  });

  const rawRows: any[] = useMemo(() => data?.items || [], [data]);
  const summary = data?.summary;
  const totalSales = Number(summary?.total_sales || 0);
  const shareOf = (sales: number) =>
    totalSales > 0 ? Math.min(100, Math.round((Number(sales || 0) / totalSales) * 100)) : 0;

  // Stable rank by sales — independent of search/sort/pagination state
  const salesRank = useMemo(() => {
    const sorted = [...rawRows].sort((a, b) => Number(b.sales || 0) - Number(a.sales || 0));
    const map = new Map<number, number>();
    sorted.forEach((r, i) => map.set(Number(r.employee_id), i + 1));
    return map;
  }, [rawRows]);

  // Client-side search across name / job / top service
  const filteredRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rawRows;
    return rawRows.filter((r) =>
      [r.employee_name, r.job_title, r.top_service_name]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(q),
    );
  }, [rawRows, query]);

  const sortedRows = useMemo(() => {
    const dir = sortDir === "asc" ? 1 : -1;
    return [...filteredRows].sort((a, b) => {
      if (sortKey === "employee_name") {
        return dir * String(a.employee_name || "").localeCompare(String(b.employee_name || ""), "ar");
      }
      return dir * (Number(a[sortKey] || 0) - Number(b[sortKey] || 0));
    });
  }, [filteredRows, sortKey, sortDir]);

  // Footer totals across the current filter (search-aware)
  const filteredTotals = useMemo(
    () =>
      filteredRows.reduce(
        (acc, r) => ({
          sales: acc.sales + Number(r.sales || 0),
          commission: acc.commission + Number(r.commission || 0),
          services: acc.services + Number(r.service_count || 0),
          invoices: acc.invoices + Number(r.invoice_count || 0),
        }),
        { sales: 0, commission: 0, services: 0, invoices: 0 },
      ),
    [filteredRows],
  );
  const filteredAvgInvoice = filteredTotals.invoices > 0 ? filteredTotals.sales / filteredTotals.invoices : 0;

  const totalPages = Math.max(1, Math.ceil(sortedRows.length / PAGE_SIZE));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const rows = useMemo(
    () => sortedRows.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [sortedRows, safePage],
  );
  const topRows = useMemo(
    () => [...rawRows].sort((a, b) => Number(b.sales || 0) - Number(a.sales || 0)).slice(0, 8),
    [rawRows],
  );
  const topLoading = isLoading;
  const rosterCount = rawRows.length;
  const shownCount = filteredRows.length;
  const avgPerEmployee =
    summary?.avg_sales_per_employee ?? (rosterCount ? totalSales / rosterCount : 0);
  const totalInvoices = Number(summary?.total_invoices || 0);
  const avgInvoice = totalInvoices > 0 ? totalSales / totalInvoices : 0;

  const toggleSort = (key: SortKey) => {
    setPage(1);
    if (sortKey === key) {
      setSortDir((d) => (d === "desc" ? "asc" : "desc"));
    } else {
      setSortKey(key);
      setSortDir(key === "employee_name" ? "asc" : "desc");
    }
  };

  const applyPreset = useCallback((p: Exclude<ReportPreset, "custom">) => {
    const range = presetRange(p);
    setFromDate(range.from);
    setToDate(range.to);
    setPreset(p);
    setPage(1);
  }, []);

  const handleDateChange =
    (setter: (v: string) => void) => (e: React.ChangeEvent<HTMLInputElement>) => {
      setter(e.target.value);
      setPreset("custom");
      setPage(1);
    };

  const handleExport = useCallback(() => {
    setExporting(true);
    try {
      if (!sortedRows.length) {
        toast.error(t("empReports.exportEmpty"));
        return;
      }
      const headers = [t("empReports.csvEmployee"), t("empReports.csvSales"), t("empReports.csvCommission"), t("empReports.csvRate"), t("empReports.csvServices"), t("empReports.csvInvoices"), t("empReports.csvAvgInvoice"), t("empReports.csvTopService")];
      const rowsCsv = sortedRows.map((r) => [r.employee_name, r.sales, r.commission, r.commission_rate ? `${(r.commission_rate * 100).toFixed(0)}%` : "—", r.service_count, r.invoice_count, r.avg_ticket, r.top_service_name]);
      const csv = [headers.join(","), ...rowsCsv.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","))].join("\n");
      const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8;" });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = `employee_reports_${fromDate}_${toDate}.csv`;
      link.click();
      URL.revokeObjectURL(link.href);
      toast.success(t("empReports.exportSuccess", { count: sortedRows.length }));
    } catch (_err) {
      toast.error(t("empReports.exportFailed"));
    } finally {
      setExporting(false);
    }
  }, [sortedRows, fromDate, toDate, t]);

  return (
    <div className="erp-page space-y-4 sm:space-y-6 pb-10">
      {/* Hero — command band: identity + headline totals + actions */}
      <EmployeeHero
        totalSales={Number(summary?.total_sales || 0)}
        totalCommissions={Number(summary?.total_commission || 0)}
        totalInvoices={Number(summary?.total_invoices || 0)}
        previousSales={Number(prevData?.summary?.total_sales || 0)}
        employeesCount={Number(summary?.employee_count || rosterCount)}
        isFetching={isFetching}
        exporting={exporting}
        hasRows={rows.length > 0}
        onExport={handleExport}
        onPrint={() => window.print()}
        onRefresh={() => refetch()}
      />

      {/* Error State */}
      {error && !isLoading && (
        <PremiumCard className="p-4 border-danger/20 bg-danger-soft">
          <div className="flex items-center gap-3">
            <AlertTriangle size={18} className="text-danger shrink-0" />
            <div className="flex-1 min-w-0">
              <p className="text-sm font-black text-danger">{t("empReports.loadError")}</p>
              <p className="text-xs font-bold text-content-secondary mt-0.5">
                {t("empReports.loadErrorSub")}
              </p>
            </div>
            <Button
              onClick={() => refetch()}
              variant="outline"
              size="sm"
              className="shrink-0 rounded-xl"
            >
              <RefreshCw size={14} className="ms-1" /> {t("empReports.retry")}
            </Button>
          </div>
        </PremiumCard>
      )}

      {/* Filters — presets + dates + search */}
      <PremiumCard className="p-4 sm:p-5">
        <div className="flex items-center gap-2 text-xs font-black text-content-secondary uppercase tracking-widest mb-3">
          <CalendarDays size={14} className="text-primary" /> {t("empReports.rangeSection")}
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
          <div className="space-y-1.5">
            <label className="text-[10px] font-black text-content-secondary uppercase">{t("empReports.period")}</label>
            <div className="flex h-11 items-center rounded-xl bg-sunken border border-line p-1 gap-1">
              {PRESET_OPTIONS.filter((o) => o.value !== "custom").map((o) => (
                <button
                  key={o.value}
                  onClick={() => applyPreset(o.value as Exclude<ReportPreset, "custom">)}
                  className={cn(
                    "h-full flex-1 whitespace-nowrap rounded-lg px-3 text-xs font-black transition-all",
                    preset === o.value
                      ? "bg-raised text-primary shadow-sm"
                      : "text-content-secondary hover:text-content",
                  )}
                >
                  {t(o.key)}
                </button>
              ))}
              {preset === "custom" && (
                <span className="h-full flex items-center whitespace-nowrap rounded-lg px-3 text-xs font-black bg-raised text-primary shadow-sm">
                  {t("empReports.custom")}
                </span>
              )}
            </div>
          </div>
          <div className="space-y-1.5">
            <label className="text-[10px] font-black text-content-secondary uppercase">{t("empReports.fromDate")}</label>
            <Input
              type="date"
              value={fromDate}
              onChange={handleDateChange(setFromDate)}
              className="h-11 rounded-xl bg-sunken border-line font-bold"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-[10px] font-black text-content-secondary uppercase">{t("empReports.toDate")}</label>
            <Input
              type="date"
              value={toDate}
              onChange={handleDateChange(setToDate)}
              className="h-11 rounded-xl bg-sunken border-line font-bold"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-[10px] font-black text-content-secondary uppercase">{t("empReports.searchLabel")}</label>
            <div className="relative">
              <Search className="absolute right-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-content-secondary" />
              <Input
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPage(1);
                }}
                placeholder={t("empReports.searchPlaceholder")}
                className="h-11 pe-10 rounded-xl bg-sunken border-line font-bold"
              />
            </div>
          </div>
        </div>
      </PremiumCard>

      {/* KPIs — deepens the hero, no duplication with it */}
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <StatCard
          label={t("empReports.employeesCount")}
          value={formatNumber(rosterCount)}
          icon={Users}
          variant="primary"
          delay={0}
        />
        <StatCard
          label={t("empReports.servicesCount")}
          value={formatNumber(summary?.total_services || 0)}
          icon={Briefcase}
          variant="info"
          delay={0.05}
        />
        <StatCard
          label={t("empReports.avgInvoice")}
          value={formatCurrency(avgInvoice)}
          icon={Receipt}
          variant="success"
          delay={0.1}
        />
        <StatCard
          label={t("empReports.avgSales")}
          value={formatCurrency(Number(avgPerEmployee) || 0)}
          icon={Wallet}
          variant="warning"
          delay={0.15}
        />
      </div>

      {/* Chart + Podium */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 min-w-0">
        <PremiumCard wrapperClassName="xl:col-span-7 min-w-0" className="p-5 sm:p-6 min-w-0">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-black flex items-center gap-2">
              <BarChart3 size={16} className="text-primary" /> {t("empReports.salesCompare")}
            </h2>
            <Badge variant="outline" className="rounded-full text-[10px] font-black bg-sunken">
              {t("empReports.top8")}
            </Badge>
          </div>
          {topLoading ? (
            <div className="h-[280px] sm:h-[320px] flex items-center justify-center">
              <RefreshCw className="animate-spin text-content-secondary" />
            </div>
          ) : (
            <SalesChart rows={topRows} />
          )}
        </PremiumCard>
        <PremiumCard wrapperClassName="xl:col-span-5 min-w-0" className="p-5 sm:p-6 min-w-0">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-black flex items-center gap-2">
              <Trophy size={16} className="text-warning" /> {t("empReports.podium")}
            </h2>
            <Badge variant="outline" className="rounded-full text-[10px] font-black bg-sunken">
              Top 3
            </Badge>
          </div>
          {topLoading ? (
            <div className="h-[280px] flex items-center justify-center">
              <RefreshCw className="animate-spin text-content-secondary" />
            </div>
          ) : (
            <Podium rows={topRows} />
          )}
        </PremiumCard>
      </div>

      {/* Detailed Table — responsive */}
      <PremiumCard noPadding className="overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-line bg-sunken/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="text-sm font-black flex items-center gap-2">
            <UserCheck size={16} className="text-primary" /> {t("empReports.detailsTitle")}
          </h2>
          <div className="flex items-center gap-2 text-[11px] font-bold">
            <span className="hidden sm:inline text-content-secondary">{t("empReports.showing")}</span>
            <Badge variant="primary" className="rounded-full">
              {t("empReports.ofTotal", { shown: rows.length, total: sortedRows.length })}
            </Badge>
          </div>
        </div>

        {isLoading ? (
          <div className="flex min-h-[200px] items-center justify-center gap-2 text-content-secondary">
            <RefreshCw className="h-5 w-5 animate-spin" /> {t("empReports.loadingReport")}
          </div>
        ) : rows.length === 0 ? (
          <div className="flex min-h-[200px] flex-col items-center justify-center text-center p-8">
            <div className="h-14 w-14 rounded-2xl bg-sunken border border-line flex items-center justify-center">
              <UserCheck size={20} className="text-content-secondary/40" />
            </div>
            <p className="mt-3 font-black text-content">{t("empReports.noDataTitle")}</p>
            <p className="text-xs font-bold text-content-secondary">{t("empReports.noDataSub")}</p>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden lg:block overflow-x-auto custom-scrollbar">
              <Table>
                <TableHeader>
                  <TableRow className="bg-sunken/50 text-[10px] font-black uppercase tracking-widest text-content-secondary">
                    <SortableHead label={t("empReports.thEmployee")} field="employee_name" sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} />
                    <SortableHead label={t("empReports.thSales")} field="sales" sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} />
                    <SortableHead label={t("empReports.thCommission")} field="commission" sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} />
                    <SortableHead label={t("empReports.thServices")} field="service_count" sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} align="center" />
                    <SortableHead label={t("empReports.thInvoices")} field="invoice_count" sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} align="center" />
                    <SortableHead label={t("empReports.thAvgInvoice")} field="avg_ticket" sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} />
                    <TableHead className="px-4 py-4 sm:px-5">{t("empReports.thTopService")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="divide-y divide-border/40">
                  {rows.map((row) => (
                    <TableRow
                      key={row.employee_id}
                      onClick={() => setDrill({
                        employee_id: Number(row.employee_id),
                        employee_name: row.employee_name,
                        sales: Number(row.sales || 0),
                        invoice_count: Number(row.invoice_count || 0),
                        service_count: Number(row.service_count || 0),
                        commission: Number(row.commission || 0),
                        commission_rate: Number(row.commission_rate || 0),
                        avg_ticket: Number(row.avg_ticket || 0),
                        top_service_name: row.top_service_name || null,
                      })}
                      className="cursor-pointer hover:bg-sunken/30 transition-colors"
                      title={t("reportsHub.drillOpen")}
                    >
                      <TableCell className="px-4 py-4 sm:px-5">
                        <div className="flex items-center gap-3">
                          <div className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br font-black text-xs text-white shadow-sm", avatarTone(row.employee_name))}>
                            {row.employee_name.charAt(0)}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <div className="font-black text-content truncate">{row.employee_name}</div>
                              {salesRank.get(Number(row.employee_id)) != null && (
                                <span className="shrink-0 rounded-full bg-sunken px-1.5 py-0.5 text-[9px] font-black tabular-nums text-content-secondary">
                                  #{salesRank.get(Number(row.employee_id))}
                                </span>
                              )}
                            </div>
                            {row.job_title && (
                              <div className="text-[10px] font-bold text-content-secondary truncate">
                                {row.job_title}
                              </div>
                            )}
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="px-4 py-4 sm:px-5">
                        <div className="font-black text-success">{formatCurrency(row.sales)}</div>
                        <div className="mt-1.5 flex h-1 w-24 items-center overflow-hidden rounded-full bg-sunken">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-primary to-primary-strong"
                            style={{ width: `${shareOf(row.sales)}%` }}
                          />
                        </div>
                        <div className="mt-1 text-[9px] font-bold text-content-secondary tabular-nums">{shareOf(row.sales)}%</div>
                      </TableCell>
                      <TableCell className="px-4 py-4 sm:px-5">
                        <div className="font-black text-warning">{formatCurrency(row.commission)}</div>
                        {row.commission_rate ? (
                          <div className="text-[10px] font-bold text-content-secondary mt-0.5">
                            {t("empReports.rateLabel")} {(row.commission_rate * 100).toFixed(0)}%
                          </div>
                        ) : null}
                      </TableCell>
                      <TableCell className="px-4 py-4 sm:px-5 text-center font-bold">
                        {formatNumber(row.service_count)}
                      </TableCell>
                      <TableCell className="px-4 py-4 sm:px-5 text-center font-bold">
                        {formatNumber(row.invoice_count)}
                      </TableCell>
                      <TableCell className="px-4 py-4 sm:px-5 font-bold">
                        {formatCurrency(row.avg_ticket)}
                      </TableCell>
                      <TableCell className="px-4 py-4 sm:px-5">
                        <Badge
                          variant="outline"
                          className="rounded-full bg-sunken font-bold text-xs max-w-[140px] truncate"
                        >
                          {row.top_service_name}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
                <TableFooter className="border-t-2 border-line bg-sunken/40">
                  <TableRow className="text-xs font-black">
                    <TableCell className="px-4 py-3.5 sm:px-5">
                      <span className="flex items-center gap-2">
                        {t("empReports.footerTotals")}
                        <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-black tabular-nums text-primary">{shownCount}</span>
                      </span>
                    </TableCell>
                    <TableCell className="px-4 py-3.5 sm:px-5 tabular-nums text-success">{formatCurrency(filteredTotals.sales)}</TableCell>
                    <TableCell className="px-4 py-3.5 sm:px-5 tabular-nums text-warning">{formatCurrency(filteredTotals.commission)}</TableCell>
                    <TableCell className="px-4 py-3.5 sm:px-5 text-center tabular-nums">{formatNumber(filteredTotals.services)}</TableCell>
                    <TableCell className="px-4 py-3.5 sm:px-5 text-center tabular-nums">{formatNumber(filteredTotals.invoices)}</TableCell>
                    <TableCell className="px-4 py-3.5 sm:px-5 tabular-nums">{formatCurrency(filteredAvgInvoice)}</TableCell>
                    <TableCell className="px-4 py-3.5 sm:px-5" />
                  </TableRow>
                </TableFooter>
              </Table>
            </div>
            {/* Mobile Cards — global rank across pages */}
            <div className="grid grid-cols-1 gap-3 p-4 lg:hidden">
              <AnimatePresence>
                {rows.map((row, idx) => {
                  const rank = salesRank.get(Number(row.employee_id)) ?? idx + 1;
                  return (
                    <motion.div
                      key={row.employee_id}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: Math.min(idx * 0.03, 0.3) }}
                      className="rounded-2xl border border-line bg-raised p-4 shadow-sm cursor-pointer hover:border-primary/40 hover:shadow-premium transition-all"
                      onClick={() => setDrill({
                        employee_id: Number(row.employee_id),
                        employee_name: row.employee_name,
                        sales: Number(row.sales || 0),
                        invoice_count: Number(row.invoice_count || 0),
                        service_count: Number(row.service_count || 0),
                        commission: Number(row.commission || 0),
                        commission_rate: Number(row.commission_rate || 0),
                        avg_ticket: Number(row.avg_ticket || 0),
                        top_service_name: row.top_service_name || null,
                      })}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br font-black text-white", avatarTone(row.employee_name))}>
                            {row.employee_name.charAt(0)}
                          </div>
                          <div className="min-w-0">
                            <div className="text-sm font-black truncate">{row.employee_name}</div>
                            {row.job_title && (
                              <div className="text-[10px] font-bold text-content-secondary truncate">
                                {row.job_title}
                              </div>
                            )}
                          </div>
                        </div>
                        <Badge variant="success" className="rounded-full shrink-0">
                          #{rank}
                        </Badge>
                      </div>
                      <div className="mt-3 grid grid-cols-2 gap-2">
                        <div className="rounded-xl bg-success-soft border border-success/20 p-3">
                          <div className="text-[9px] font-black text-content-secondary uppercase">{t("empReports.thSales")}</div>
                          <div className="text-sm font-black text-success">
                            {formatCurrency(row.sales)}
                          </div>
                          <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-success/15">
                            <div className="h-full rounded-full bg-success/60" style={{ width: `${shareOf(row.sales)}%` }} />
                          </div>
                        </div>
                        <div className="rounded-xl bg-warning-soft border border-warning/20 p-3">
                          <div className="text-[9px] font-black text-content-secondary uppercase">{t("empReports.thCommission")}</div>
                          <div className="text-sm font-black text-warning">
                            {formatCurrency(row.commission)}
                          </div>
                          {row.commission_rate && (
                            <div className="text-[9px] font-bold text-warning/70 mt-0.5">
                              {(row.commission_rate * 100).toFixed(0)}%
                            </div>
                          )}
                        </div>
                        <div className="rounded-xl bg-sunken border border-line p-3 text-center">
                          <div className="text-[9px] font-black text-content-secondary uppercase">{t("empReports.thServices")}</div>
                          <div className="font-black">{formatNumber(row.service_count)}</div>
                        </div>
                        <div className="rounded-xl bg-sunken border border-line p-3 text-center">
                          <div className="text-[9px] font-black text-content-secondary uppercase">{t("empReports.thInvoices")}</div>
                          <div className="font-black">{formatNumber(row.invoice_count)}</div>
                        </div>
                      </div>
                      <div className="mt-2 flex items-center justify-between rounded-xl bg-sunken border border-line p-3">
                        <span className="text-[11px] font-bold text-content-secondary">{t("empReports.avgInvoice")}</span>
                        <span className="text-sm font-black">{formatCurrency(row.avg_ticket)}</span>
                      </div>
                      {row.top_service_name && (
                        <div className="mt-2 flex items-center justify-between rounded-xl bg-sunken border border-line p-3">
                          <span className="text-[11px] font-bold text-content-secondary">{t("empReports.topService")}</span>
                          <Badge
                            variant="outline"
                            className="rounded-full font-bold text-[10px] max-w-[140px] truncate"
                          >
                            {row.top_service_name}
                          </Badge>
                        </div>
                      )}
                    </motion.div>
                  );
                })}
              </AnimatePresence>
            </div>
            {/* Unified pagination over the sorted/filtered roster */}
            {totalPages > 1 && (() => {
              const paginator = createPaginationState({
                page: safePage,
                size: PAGE_SIZE,
                total: sortedRows.length,
              });
              return (
                <div className="border-t border-line px-2 py-3">
                  <Pagination
                    paginator={paginator}
                    onPageChange={(p) => setPage(p)}
                    showSizeChanger={false}
                    locale={lang}
                  />
                  <p className="text-center text-[10px] font-bold text-content-secondary">
                    {t("empReports.pageOf", { page: safePage, totalPages, count: sortedRows.length })}
                  </p>
                </div>
              );
            })()}
          </>
        )}
      </PremiumCard>

      {/* Quick links strip */}
      <PremiumCard className="p-3 sm:p-4 print:hidden">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-[11px] font-black text-content-secondary uppercase tracking-widest shrink-0">
            {t("empReports.quickLinks")}
          </span>
          {SYSTEM_LINKS.map((l) => (
            <button
              key={l.labelKey}
              onClick={() => navigate(l.href)}
              className="group flex items-center gap-2 rounded-full border border-line bg-raised py-1.5 pe-1.5 ps-4 hover:border-primary/40 hover:shadow-sm transition-all"
            >
              <span
                className={cn(
                  "flex h-7 w-7 items-center justify-center rounded-full",
                  LINK_COLORS[l.color],
                )}
              >
                <l.icon size={14} />
              </span>
              <span className="text-xs font-black text-content group-hover:text-primary">
                {t(l.labelKey)}
              </span>
            </button>
          ))}
        </div>
      </PremiumCard>
      {/* Employee drill-down — invoices behind a report row */}
      <EmployeeInvoiceDialog
        employee={drill}
        fromDate={fromDate}
        toDate={toDate}
        onClose={() => setDrill(null)}
      />
    </div>
  );
}
