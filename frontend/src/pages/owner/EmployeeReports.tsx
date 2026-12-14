import { useCallback, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  BarChart3,
  Briefcase,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Link2,
  Receipt,
  RefreshCw,
  Search,
  Trophy,
  Users,
  Wallet,
  X,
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
import { neutralizeCsvFormula } from "@/lib/money/financialAnalytics";
import { Money } from "@/components/shared/Money";
import { MetricCard } from "@/components/shared/MetricCard";
import { motion, AnimatePresence } from "framer-motion";
import { useNavigate, useSearchParams } from "react-router-dom";
import { TableCard } from "@/components/shared/TableCard";
import { PremiumCard } from "@/components/shared/PremiumUI";
import { EmptyState } from "@/components/shared/EmptyState";
import { useTranslation } from "react-i18next";
import { Pagination, createPaginationState } from "@/components/shared/Pagination";
import { useEmployeePerformance } from "@/hooks/useApi";
import { PageShell } from "@/components/shared/PageShell";
import { useQuery } from "@tanstack/react-query";
import { longDayLabel, toDayKey } from "@/lib/format/salonTime";
import { isRTL } from "@/lib/format/locale";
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
  fetchEmployeeRoster,
  printEmployeeDocument,
  moneyValue,
  type ReportPreset,
  type DrillEmployee,
  type EmployeePerformanceRow,
  type EmployeePerformanceResponse,
} from "@/features/reports";

const PAGE_SIZE = 25;

/**
 * The tonal chips the page paints with — one map, two uses.
 *
 * The KPI tiles and the avatar chips were two hand-written lists that had
 * drifted: the same class strings were written twice, so a colour fix in one
 * place missed the other. The map is now the single source of truth, and the
 * avatar chips cycle through its values.
 */
const TONE_CLASSES = {
  primary: "bg-accent-soft text-content-accent",
  success: "bg-success-bg text-success-content",
  warning: "bg-warning-bg text-warning-content",
  info: "bg-info-bg text-info-content",
  danger: "bg-danger-bg text-danger-content",
  neutral: "bg-neutral-bg text-neutral-content",
} as const;

type Tone = keyof typeof TONE_CLASSES;

/** Tonal, theme-aware avatar chips — deterministic per name. */
const AVATAR_TONES = Object.values(TONE_CLASSES);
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
  align = "start",
}: {
  label: string;
  field: SortKey;
  sortKey: SortKey;
  sortDir: "asc" | "desc";
  onSort: (key: SortKey) => void;
  align?: "start" | "center";
}) {
  const active = sortKey === field;
  const Icon = active ? (sortDir === "desc" ? ArrowDown : ArrowUp) : ArrowUpDown;
  return (
    <TableHead
      scope="col"
      className="px-4 py-3.5 text-start sm:px-5"
      aria-sort={active ? (sortDir === "desc" ? "descending" : "ascending") : undefined}
    >
      <button
        type="button"
        onClick={() => onSort(field)}
        className={cn(
          "group inline-flex items-center gap-1.5 rounded-lg px-2 py-0.5 text-[11px] font-black uppercase tracking-[0.16em] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
          active ? "bg-accent-soft rounded-lg text-content-accent" : "text-content-tertiary hover:text-content",
          align === "center" && "mx-auto",
        )}
      >
        {label}
        <Icon
          size={12}
          strokeWidth={2.5}
          aria-hidden="true"
          className={cn("transition-opacity", active ? "opacity-100" : "opacity-40 group-hover:opacity-80")}
        />
      </button>
    </TableHead>
  );
}

/** KPI tile in the rows above the filters — delegates to the shared
 *  MetricCard so every report surface renders one identical tile.
 *  `delay` (the old stagger entrance) is accepted for call-site
 *  compatibility and intentionally unused: tiles appear with their data. */
function KpiTile({
  label,
  value,
  icon: Icon,
  tone,
}: {
  label: string;
  value: string;
  icon: typeof Wallet;
  tone: Tone;
  delay: number;
}) {
  const metricTone =
    tone === "primary" ? "accent" : tone === "neutral" ? "neutral" : tone;
  return (
    <MetricCard
      label={label}
      value={value}
      icon={Icon}
      tone={metricTone}
      size="lg"
    />
  );
}

/** Shimmer block used by the loading branches — mirrors the final layout. */
function SkeletonBlock({ className, delay = 0 }: { className?: string; delay?: number }) {
  return (
    <div
      aria-hidden="true"
      className={cn("animate-pulse rounded-xl bg-sunken", className)}
      style={{ animationDelay: `${delay}ms` }}
    />
  );
}

function ChartSkeleton() {
  const widths = ["88%", "72%", "60%", "46%", "36%", "26%"];
  return (
    <div role="status" aria-live="polite" className="flex h-[280px] flex-col justify-center gap-3 sm:h-[300px]">
      {widths.map((w, i) => (
        <div key={i} className="flex items-center gap-3">
          <SkeletonBlock className="h-3 w-20 shrink-0" delay={i * 70} />
          <div
            aria-hidden="true"
            className="h-6 animate-pulse rounded-lg bg-sunken"
            style={{ width: w, animationDelay: `${i * 70}ms` }}
          />
        </div>
      ))}
    </div>
  );
}

function PodiumSkeleton() {
  const heights = ["h-44", "h-36", "h-32"];
  return (
    <div role="status" aria-live="polite" className="flex h-[280px] items-end justify-center gap-3 sm:h-[300px]">
      {heights.map((h, i) => (
        <SkeletonBlock key={i} className={cn("w-full max-w-[9.5rem] rounded-2xl", h)} delay={i * 80} />
      ))}
    </div>
  );
}

function TableSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div role="status" aria-live="polite" className="min-h-[240px] divide-y divide-line-subtle">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-4 px-4 py-4 sm:px-5">
          <SkeletonBlock className="h-9 w-9 shrink-0 rounded-xl" delay={i * 50} />
          <div className="w-40 space-y-1.5">
            <SkeletonBlock className="h-3 w-full" delay={i * 50} />
            <SkeletonBlock className="h-2 w-2/3" delay={i * 50} />
          </div>
          <SkeletonBlock className="hidden h-4 w-24 sm:block" delay={i * 50} />
          <SkeletonBlock className="hidden h-4 w-20 md:block" delay={i * 50} />
          <SkeletonBlock className="ms-auto h-8 w-16" delay={i * 50} />
        </div>
      ))}
    </div>
  );
}

export default function EmployeeReports({ embedded = false }: { embedded?: boolean } = {}) {
  const { t, i18n } = useTranslation("owner");
  const resolvedLang = i18n.resolvedLanguage || i18n.language || "ar";
  const lang: "ar" | "en" = resolvedLang.startsWith("en") ? "en" : "ar";
  /** The interface reads right-to-left when the interface language does. */
  const rtl = isRTL(resolvedLang);
  const ForwardIcon = lang === "ar" ? ChevronLeft : ChevronRight;
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  // Staff drill-down from the operational cockpit lands here as ?employee=<id>.
  const employeeParam = Number(searchParams.get("employee"));
  const employeeId =
    Number.isInteger(employeeParam) && employeeParam > 0 ? employeeParam : null;
  const [query, setQuery] = useState("");
  const [fromDate, setFromDate] = useState(firstDayOfMonth());
  const [toDate, setToDate] = useState(todayKey());
  const [preset, setPreset] = useState<ReportPreset>("month");
  const [page, setPage] = useState(1);
  const [sortKey, setSortKey] = useState<SortKey>("sales");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [exporting, setExporting] = useState(false);
  const [drill, setDrill] = useState<DrillEmployee | null>(null);

  // The WHOLE roster for the range.
  //
  // The endpoint caps a page at 200 employees while its `summary` block always
  // describes the whole period, so a single page made the percentages on
  // screen describe 200 people and the totals describe everyone. The roster
  // is paged through instead: one set then describes the percentages, the
  // footer, the export and the printed sheet.
  const { data, isLoading, isFetching, error, refetch } = useQuery<EmployeePerformanceResponse>({
    queryKey: ["reports", "employee-performance", "roster", fromDate, toDate, employeeId],
    queryFn: () =>
      fetchEmployeeRoster({
        from_date: fromDate,
        to_date: toDate,
        ...(employeeId ? { employee_id: employeeId } : {}),
      }),
    staleTime: 30_000,
    placeholderData: (previous) => previous,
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
    return { from: toDayKey(start), to: toDayKey(end) };
  }, [fromDate, toDate]);
  const { data: prevData } = useEmployeePerformance({
    from_date: prevRange?.from || fromDate,
    to_date: prevRange?.to || toDate,
    page: 1,
    page_size: 1,
  });

  const rawRows: EmployeePerformanceRow[] = useMemo(() => data?.items || [], [data]);

  // Every figure on the page is derived from the roster that is on screen, so
  // the percentages, the footer and the export always describe the same
  // employees as the headline totals.
  const rosterTotals = useMemo(
    () =>
      rawRows.reduce(
        (acc, r) => ({
          sales: acc.sales + Number(moneyValue(r.sales) ?? 0),
          commission: acc.commission + Number(moneyValue(r.commission) ?? 0),
          services: acc.services + Number(r.service_count || 0),
          invoices: acc.invoices + Number(r.invoice_count || 0),
        }),
        { sales: 0, commission: 0, services: 0, invoices: 0 },
      ),
    [rawRows],
  );

  const totalSales = rosterTotals.sales;
  const totalCommissions = rosterTotals.commission;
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
  const topPerformer = topRows.length
    ? { name: String(topRows[0].employee_name || ""), sales: Number(topRows[0].sales || 0) }
    : null;
  const rangeLabel = t("empReports.rangeLabel", {
    from: longDayLabel(fromDate),
    to: longDayLabel(toDate),
    total: formatNumber(rawRows.length),
  });
  const topLoading = isLoading;
  const rosterCount = rawRows.length;
  const shownCount = filteredRows.length;
  const avgPerEmployee = rosterCount ? totalSales / rosterCount : 0;
  const totalInvoices = rosterTotals.invoices;
  const avgInvoice = totalInvoices > 0 ? totalSales / totalInvoices : 0;
  const serverTotal = Number(data?.total || rosterCount);
  const rosterTruncated = Boolean(data?.truncated);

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

  const openDrill = useCallback((r: any) => {
    setDrill({
      employee_id: Number(r.employee_id),
      employee_name: r.employee_name,
      sales: Number(r.sales || 0),
      invoice_count: Number(r.invoice_count || 0),
      service_count: Number(r.service_count || 0),
      commission: Number(r.commission || 0),
      commission_rate: Number(r.commission_rate || 0),
      avg_ticket: Number(r.avg_ticket || 0),
      top_service_name: r.top_service_name || null,
    });
  }, []);

  const handleCardKeyDown = useCallback(
    (r: any) => (e: React.KeyboardEvent<HTMLElement>) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        openDrill(r);
      }
    },
    [openDrill],
  );

  const handleExport = useCallback(() => {
    setExporting(true);
    try {
      if (!sortedRows.length) {
        toast.error(t("empReports.exportEmpty"));
        return;
      }
      const headers = [t("empReports.csvEmployee"), t("empReports.csvSales"), t("empReports.csvCommission"), t("empReports.csvRate"), t("empReports.csvServices"), t("empReports.csvInvoices"), t("empReports.csvAvgInvoice"), t("empReports.csvTopService")];
      const rowsCsv = sortedRows.map((r) => [r.employee_name, r.sales, r.commission, r.commission_rate ? `${(r.commission_rate * 100).toFixed(0)}%` : "—", r.service_count, r.invoice_count, r.avg_ticket, r.top_service_name]);
      const csv = [headers.join(","), ...rowsCsv.map((r) => r.map((c) => `"${String(typeof c === "string" ? neutralizeCsvFormula(c) : c).replace(/"/g, '""')}"`).join(","))].join("\n");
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

  /**
   * Prints a standalone A4 sheet, not the live page.
   *
   * `window.print()` printed the phone arrangement (the table is hidden below
   * `lg`, the cards take over), so the document is built and printed from a
   * hidden iframe by the shared print engine (`@/lib/print/a4`). The sheet
   * carries the period, the totals and the whole roster, in the interface
   * language and its direction.
   */
  const handlePrint = useCallback(() => {
    void printEmployeeDocument({
      // The sheet follows the screen: same filtered+sorted set the CSV exports.
      rows: sortedRows,
      fromDate,
      toDate,
      locale: lang,
      direction: rtl ? "rtl" : "ltr",
      labels: {
        title: t("empReports.employeeReportsTitle"),
        period: t("empReports.period"),
        generatedAt: t("empReports.printGeneratedAt"),
        employees: t("empReports.thEmployee"),
        sales: t("empReports.thSales"),
        commission: t("empReports.thCommission"),
        rate: t("empReports.rateLabel"),
        services: t("empReports.thServices"),
        invoices: t("empReports.thInvoices"),
        avgInvoice: t("empReports.thAvgInvoice"),
        topService: t("empReports.thTopService"),
        totals: t("empReports.footerTotals"),
        footer: t("empReports.printFooter"),
        noData: t("empReports.noDataTitle"),
      },
    }).catch(() => {
      toast.error(t("empReports.printFailed"));
    });
  }, [sortedRows, fromDate, toDate, lang, rtl, t]);

  return (
    <PageShell contained={!embedded}>
      {/* Hero — command band: identity + headline KPIs + actions */}
      <EmployeeHero
        totalSales={totalSales}
        totalInvoices={totalInvoices}
        previousSales={Number(prevData?.summary?.total_sales || 0)}
        employeesCount={rosterCount}
        isFetching={isFetching}
        exporting={exporting}
        hasRows={rows.length > 0}
        onExport={handleExport}
        onPrint={handlePrint}
        onRefresh={() => refetch()}
        rangeLabel={rangeLabel}
        avgPerEmployee={Number(avgPerEmployee) || 0}
        topPerformer={topPerformer}
        compact={embedded}
      />

      {/* Error State */}
      {error && !isLoading && (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-2xl border border-danger-line bg-danger-bg p-4 sm:flex-row sm:items-center"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-raised text-danger">
            <AlertTriangle size={18} aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-black text-danger-content">{t("empReports.loadError")}</p>
            <p className="mt-0.5 text-xs font-bold text-danger-content/80">
              {t("empReports.loadErrorSub")}
            </p>
          </div>
          <Button
            onClick={() => refetch()}
            variant="outline"
            size="sm"
            className="h-9 shrink-0 gap-1.5 rounded-xl border-danger-line bg-raised px-3 text-[11px] font-black text-danger-content hover:bg-danger-bg focus-visible:ring-2 focus-visible:ring-danger"
          >
            <RefreshCw size={14} aria-hidden="true" /> {t("empReports.retry")}
          </Button>
        </div>
      )}

      {/* Roster coverage — says out loud how much of the staff the page holds */}
      {rosterTruncated && (
        <p
          role="status"
          className="rounded-2xl border border-warning-line bg-warning-bg px-4 py-3 text-[11px] font-bold text-warning-content"
        >
          {t("empReports.rosterTruncated", {
            shown: formatNumber(rosterCount),
            total: formatNumber(serverTotal),
          })}
        </p>
      )}

      {employeeId !== null && (
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-raised px-4 py-3 print:hidden">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-black text-content-secondary">
            <Users size={14} aria-hidden="true" />
            {t("empReports.employeeOnly")}
            {rawRows[0]?.employee_name ? (
              <span className="text-content">{rawRows[0].employee_name}</span>
            ) : null}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 gap-1 rounded-lg px-2 text-[11px] font-black text-accent"
            onClick={() => {
              const params = new URLSearchParams(searchParams);
              params.delete("employee");
              setSearchParams(params, { replace: true });
            }}
          >
            <X size={13} aria-hidden="true" />
            {t("empReports.clearEmployeeFilter")}
          </Button>
        </div>
      )}

      {/* Filters — presets + dates + search */}
      <section
        aria-label={t("empReports.rangeSection")}
        className="rounded-2xl border border-line bg-raised p-4 shadow-soft print:hidden sm:p-5"
      >
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-[11px] font-black uppercase tracking-[0.18em] text-content-tertiary">
            <CalendarDays size={14} aria-hidden="true" className="text-content-accent" />
            {t("empReports.rangeSection")}
          </h2>
          {isFetching && (
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-content-tertiary" role="status">
              <RefreshCw size={13} aria-hidden="true" className="animate-spin" />
              {t("empReports.updating").replace(/^[•\s]+/, "")}
            </span>
          )}
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
          <div className="space-y-1.5">
            <span id="emp-report-period-label" className="block text-[11px] font-black uppercase tracking-[0.14em] text-content-tertiary">
              {t("empReports.period")}
            </span>
            <div
              role="group"
              aria-labelledby="emp-report-period-label"
              className="flex h-11 items-center gap-1 rounded-xl border border-line bg-sunken p-1"
            >
              {PRESET_OPTIONS.filter((o) => o.value !== "custom").map((o) => {
                const active = preset === o.value;
                return (
                  <button
                    key={o.value}
                    type="button"
                    onClick={() => applyPreset(o.value as Exclude<ReportPreset, "custom">)}
                    aria-pressed={active}
                    className={cn(
                      "h-full flex-1 whitespace-nowrap rounded-lg px-3 text-[11px] font-black transition-all duration-fast ease-smooth focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                      active
                        ? "bg-accent text-on-accent shadow-soft"
                        : "text-content-secondary hover:text-content",
                    )}
                  >
                    {t(o.key)}
                  </button>
                );
              })}
              {preset === "custom" && (
                <span
                  role="status"
                  className="flex h-full items-center whitespace-nowrap rounded-lg bg-accent px-3 text-[11px] font-black text-on-accent shadow-soft"
                >
                  {t("empReports.custom")}
                </span>
              )}
            </div>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="emp-report-from" className="block text-[11px] font-black uppercase tracking-[0.14em] text-content-tertiary">
              {t("empReports.fromDate")}
            </label>
            <Input
              id="emp-report-from"
              type="date"
              value={fromDate}
              max={toDate}
              onChange={handleDateChange(setFromDate)}
              className="h-11 rounded-xl border-line bg-sunken font-bold tabular-nums focus-visible:ring-2 focus-visible:ring-accent"
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="emp-report-to" className="block text-[11px] font-black uppercase tracking-[0.14em] text-content-tertiary">
              {t("empReports.toDate")}
            </label>
            <Input
              id="emp-report-to"
              type="date"
              value={toDate}
              min={fromDate}
              onChange={handleDateChange(setToDate)}
              className="h-11 rounded-xl border-line bg-sunken font-bold tabular-nums focus-visible:ring-2 focus-visible:ring-accent"
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="emp-report-search" className="block text-[11px] font-black uppercase tracking-[0.14em] text-content-tertiary">
              {t("empReports.searchLabel")}
            </label>
            <div className="relative">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute end-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-content-tertiary"
              />
              <Input
                id="emp-report-search"
                type="search"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPage(1);
                }}
                placeholder={t("empReports.searchPlaceholder")}
                className="h-11 rounded-xl border-line bg-sunken pe-10 font-bold focus-visible:ring-2 focus-visible:ring-accent"
              />
            </div>
          </div>
        </div>
      </section>

      {/* KPIs — deepen the hero, no duplication with it */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <KpiTile
          label={t("empReports.employeesCount")}
          value={formatNumber(rosterCount)}
          icon={Users}
          tone="primary"
          delay={0}
        />
        <KpiTile
          label={t("empReports.servicesCount")}
          value={formatNumber(rosterTotals.services)}
          icon={Briefcase}
          tone="info"
          delay={0.05}
        />
        <KpiTile
          label={t("empReports.totalCommissions")}
          value={formatCurrency(totalCommissions)}
          icon={Wallet}
          tone="warning"
          delay={0.1}
        />
        <KpiTile
          label={t("empReports.avgInvoice")}
          value={formatCurrency(avgInvoice)}
          icon={Receipt}
          tone="success"
          delay={0.15}
        />
      </div>

      {/* Chart + Podium */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <PremiumCard wrapperClassName="xl:col-span-7 min-w-0" className="flex h-full min-w-0 flex-col p-5 sm:p-6">
          <div className="flex items-center justify-between gap-3">
            <h2 className="flex items-center gap-2.5 text-sm font-black tracking-tight text-content">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent-soft text-content-accent">
                <BarChart3 size={16} aria-hidden="true" />
              </span>
              {t("empReports.salesCompare")}
            </h2>
            <Badge
              variant="outline"
              className="rounded-full border-line bg-sunken px-2.5 py-1 text-[11px] font-black uppercase tracking-[0.18em] text-content-secondary"
            >
              {t("empReports.top8")}
            </Badge>
          </div>
          <div className="mt-4 min-w-0 flex-1">
            {topLoading ? <ChartSkeleton /> : <SalesChart rows={topRows} />}
          </div>
        </PremiumCard>
        <PremiumCard wrapperClassName="xl:col-span-5 min-w-0" className="flex h-full min-w-0 flex-col p-5 sm:p-6">
          <div className="flex items-center justify-between gap-3">
            <h2 className="flex items-center gap-2.5 text-sm font-black tracking-tight text-content">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-warning-bg text-warning-content">
                <Trophy size={16} aria-hidden="true" />
              </span>
              {t("empReports.podium")}
            </h2>
            <Badge
              variant="outline"
              className="rounded-full border-line bg-sunken px-2.5 py-1 text-[11px] font-black uppercase tracking-[0.18em] text-content-secondary"
            >
              {t("empReports.top3")}
            </Badge>
          </div>
          <div className="mt-4 flex-1">
            {topLoading ? <PodiumSkeleton /> : <Podium rows={topRows} />}
          </div>
        </PremiumCard>
      </div>

      {/* Detailed Table — responsive */}
      <TableCard
        title={t("empReports.detailsTitle")}
        count={rows.length}
        footer={
          totalPages > 1 ? (
            <div className="border-t border-line px-3 py-3">
              <Pagination
                paginator={createPaginationState({
                  page: safePage,
                  size: PAGE_SIZE,
                  total: sortedRows.length,
                })}
                onPageChange={(p) => setPage(p)}
                showSizeChanger={false}
                locale={lang}
              />
              <p className="mt-1 text-center text-[11px] font-bold tabular-nums text-content-tertiary">
                {t("empReports.pageOf", { page: safePage, totalPages, count: sortedRows.length })}
              </p>
            </div>
          ) : undefined
        }
      >
        {isLoading ? (
          <TableSkeleton rows={6} />
        ) : rows.length === 0 ? (
          <div className="py-4">
            <EmptyState
              variant="section"
              icon={Users}
              title={t("empReports.noDataTitle")}
              message={t("empReports.noDataSub")}
            />
          </div>
        ) : (
          <>
            {/* Desktop Table — also the sheet a manual browser print shows,
                so the print never falls back to the phone cards */}
            <div className="hidden overflow-x-auto lg:block print:block">
              <Table>
                <TableHeader>
                  <TableRow className="border-b border-line bg-sunken/40 text-content-tertiary">
                    <SortableHead label={t("empReports.thEmployee")} field="employee_name" sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} />
                    <SortableHead label={t("empReports.thSales")} field="sales" sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} align="center" />
                    <SortableHead label={t("empReports.thCommission")} field="commission" sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} align="center" />
                    <SortableHead label={t("empReports.thServices")} field="service_count" sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} align="center" />
                    <SortableHead label={t("empReports.thInvoices")} field="invoice_count" sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} align="center" />
                    <SortableHead label={t("empReports.thAvgInvoice")} field="avg_ticket" sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} />
                    <TableHead scope="col" className="text-end text-[11px] font-black uppercase tracking-[0.16em] text-content-tertiary">{t("empReports.thTopService")}</TableHead>
                    <TableHead scope="col" className="w-[1%] whitespace-nowrap px-3 py-3.5 sm:px-4">
                      <span className="sr-only">{t("reportsHub.drillOpen")}</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="divide-y divide-line-subtle">
                  {rows.map((row) => {
                    // A figure the API never sent is "no data", not zero.
                    const sales = moneyValue(row.sales);
                    const commission = moneyValue(row.commission);
                    const avgTicket = moneyValue(row.avg_ticket);
                    return (
                    <TableRow
                      key={row.employee_id}
                      className="border-b-0 transition-colors duration-fast hover:bg-sunken/30"
                    >
                      <TableCell className="px-4 py-3.5 text-start sm:px-5">
                        <div className="flex items-center gap-3">
                          <span
                            aria-hidden="true"
                            className={cn(
                              "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-xs font-black",
                              avatarTone(row.employee_name),
                            )}
                          >
                            {String(row.employee_name || "?").trim().charAt(0).toUpperCase()}
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate font-black text-content" title={row.employee_name}>{row.employee_name}</span>
                              {salesRank.get(Number(row.employee_id)) != null && (
                                <span
                                  className="shrink-0 rounded-full border border-line bg-sunken px-1.5 py-0.5 text-[11px] font-black tabular-nums text-content-tertiary"
                                  title={`#${salesRank.get(Number(row.employee_id))}`}
                                >
                                  #{salesRank.get(Number(row.employee_id))}
                                </span>
                              )}
                            </div>
                            {row.job_title && (
                              <div className="truncate text-[11px] font-bold text-content-tertiary">
                                {row.job_title}
                              </div>
                            )}
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="px-4 py-3.5 text-end sm:px-5">
                        {sales === null ? <span className="text-content-secondary">—</span> : <Money value={sales} className="font-black text-success-content" />}
                        <div className="mt-1.5 flex h-1 w-24 items-center overflow-hidden rounded-full bg-inset" aria-hidden="true">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-success-content/70 to-success-content transition-[width] duration-slow ease-smooth"
                            style={{ width: `${shareOf(row.sales)}%` }}
                          />
                        </div>
                        <div dir="ltr" className="mt-1 text-center text-[11px] font-bold tabular-nums text-content-tertiary">
                          {shareOf(row.sales)}%
                        </div>
                      </TableCell>
                      <TableCell className="px-4 py-3.5 text-end sm:px-5">
                        {commission === null ? <span className="text-content-secondary">—</span> : <Money value={commission} className="font-black text-warning-content" />}
                        {row.commission_rate ? (
                          <div className="mt-0.5 text-center text-[11px] font-bold text-content-tertiary">
                            {t("empReports.rateLabel")} <span dir="ltr" className="tabular-nums">{(row.commission_rate * 100).toFixed(0)}%</span>
                          </div>
                        ) : null}
                      </TableCell>
                      <TableCell className="px-4 py-3.5 text-center font-bold tabular-nums text-content sm:px-5">
                        {formatNumber(row.service_count)}
                      </TableCell>
                      <TableCell className="px-4 py-3.5 text-center font-bold tabular-nums text-content sm:px-5">
                        {formatNumber(row.invoice_count)}
                      </TableCell>
                      <TableCell className="px-4 py-3.5 text-end sm:px-5">
                        {avgTicket === null ? <span className="text-content-secondary">—</span> : <Money value={avgTicket} className="font-bold" />}
                      </TableCell>
                      <TableCell className="px-4 py-3.5 text-end sm:px-5">
                        <Badge
                          variant="outline"
                          className="max-w-[140px] truncate rounded-full border-line bg-sunken text-[11px] font-bold normal-case tracking-normal text-content-secondary"
                          title={row.top_service_name || "—"}
                        >
                          {row.top_service_name || "—"}
                        </Badge>
                      </TableCell>
                      <TableCell className="px-3 py-3.5 text-start sm:px-4">
                        <button
                          type="button"
                          onClick={() => openDrill(row)}
                          aria-label={`${t("reportsHub.drillOpen")}: ${row.employee_name}`}
                          className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-xl border border-line bg-raised px-3 text-[11px] font-black text-content-secondary transition-all duration-fast ease-smooth hover:border-line-accent hover:text-content-accent hover:shadow-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                        >
                          <Receipt size={13} aria-hidden="true" />
                          {t("reportsHub.drillOpen")}
                          <ForwardIcon size={12} aria-hidden="true" className="opacity-70" />
                        </button>
                      </TableCell>
                    </TableRow>
                    );
                  })}
                </TableBody>
                <TableFooter className="border-t-2 border-line bg-sunken/50">
                  <TableRow className="border-b-0 text-xs font-black">
                    <TableCell className="px-4 py-3.5 sm:px-5">
                      <span className="flex items-center gap-2">
                        {t("empReports.footerTotals")}
                        <span className="rounded-full border border-line bg-raised px-2 py-0.5 text-[11px] font-black tabular-nums text-content-secondary">
                          {shownCount}
                        </span>
                      </span>
                    </TableCell>
                    <TableCell className="px-4 py-3.5 text-success-content sm:px-5">
                      <Money value={filteredTotals.sales} className="font-black" />
                    </TableCell>
                    <TableCell className="px-4 py-3.5 text-warning-content sm:px-5">
                      <Money value={filteredTotals.commission} className="font-black" />
                    </TableCell>
                    <TableCell className="px-4 py-3.5 text-center tabular-nums text-content sm:px-5">{formatNumber(filteredTotals.services)}</TableCell>
                    <TableCell className="px-4 py-3.5 text-center tabular-nums text-content sm:px-5">{formatNumber(filteredTotals.invoices)}</TableCell>
                    <TableCell className="px-4 py-3.5 text-content sm:px-5">
                      <Money value={filteredAvgInvoice} className="font-black" />
                    </TableCell>
                    <TableCell className="px-4 py-3.5 sm:px-5" />
                    <TableCell className="px-3 py-3.5 sm:px-4" />
                  </TableRow>
                </TableFooter>
              </Table>
            </div>
            {/* Mobile Cards — global rank across pages */}
            <div className="grid grid-cols-1 gap-3 p-4 lg:hidden print:hidden">
              <AnimatePresence>
                {rows.map((row, idx) => {
                  const rank = salesRank.get(Number(row.employee_id)) ?? idx + 1;
                  const sales = moneyValue(row.sales);
                  const commission = moneyValue(row.commission);
                  const avgTicket = moneyValue(row.avg_ticket);
                  return (
                    <motion.div
                      key={row.employee_id}
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.25, delay: Math.min(idx * 0.04, 0.3), ease: "easeOut" }}
                      role="button"
                      tabIndex={0}
                      onClick={() => openDrill(row)}
                      onKeyDown={handleCardKeyDown(row)}
                      aria-label={`${t("reportsHub.drillOpen")}: ${row.employee_name}`}
                      className="group cursor-pointer rounded-2xl border border-line bg-raised p-4 shadow-soft transition-all duration-base ease-smooth hover:border-line-accent hover:shadow-premium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-3">
                          <span
                            aria-hidden="true"
                            className={cn(
                              "flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-sm font-black",
                              avatarTone(row.employee_name),
                            )}
                          >
                            {String(row.employee_name || "?").trim().charAt(0).toUpperCase()}
                          </span>
                          <div className="min-w-0">
                            <div className="truncate text-sm font-black text-content" title={row.employee_name}>
                              {row.employee_name}
                            </div>
                            {row.job_title && (
                              <div className="truncate text-[11px] font-bold text-content-tertiary">
                                {row.job_title}
                              </div>
                            )}
                          </div>
                        </div>
                        <span className="shrink-0 rounded-full border border-success-line bg-success-bg px-2 py-0.5 text-[11px] font-black tabular-nums text-success-content">
                          #{rank}
                        </span>
                      </div>
                      <div className="mt-3 grid grid-cols-2 gap-2">
                        <div className="rounded-xl border border-success-line bg-success-bg p-3">
                          <div className="text-[11px] font-black uppercase tracking-[0.14em] text-success-content/80">{t("empReports.thSales")}</div>
                          <div dir="ltr" className="mt-0.5 truncate text-start text-sm font-black tabular-nums text-success-content">
                            {sales === null ? "—" : formatCurrency(sales)}
                          </div>
                          <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-inset" aria-hidden="true">
                            <div className="h-full rounded-full bg-success transition-[width] duration-slow" style={{ width: `${shareOf(row.sales)}%` }} />
                          </div>
                        </div>
                        <div className="rounded-xl border border-warning-line bg-warning-bg p-3">
                          <div className="text-[11px] font-black uppercase tracking-[0.14em] text-warning-content/80">{t("empReports.thCommission")}</div>
                          <div dir="ltr" className="mt-0.5 truncate text-start text-sm font-black tabular-nums text-warning-content">
                            {commission === null ? "—" : formatCurrency(commission)}
                          </div>
                          {row.commission_rate ? (
                            <div className="mt-0.5 text-center text-[11px] font-bold tabular-nums text-warning-content/70">
                              <span dir="ltr">{(row.commission_rate * 100).toFixed(0)}%</span> {t("empReports.rateLabel")}
                            </div>
                          ) : null}
                        </div>
                        <div className="rounded-xl border border-line bg-sunken p-3 text-center">
                          <div className="text-[11px] font-black uppercase tracking-[0.14em] text-content-tertiary">{t("empReports.thServices")}</div>
                          <div className="mt-0.5 font-black tabular-nums text-content">{formatNumber(row.service_count)}</div>
                        </div>
                        <div className="rounded-xl border border-line bg-sunken p-3 text-center">
                          <div className="text-[11px] font-black uppercase tracking-[0.14em] text-content-tertiary">{t("empReports.thInvoices")}</div>
                          <div className="mt-0.5 font-black tabular-nums text-content">{formatNumber(row.invoice_count)}</div>
                        </div>
                      </div>
                      <div className="mt-2 flex items-center justify-between gap-2 rounded-xl border border-line bg-sunken px-3 py-2">
                        <span className="text-[11px] font-bold text-content-tertiary">{t("empReports.avgInvoice")}</span>
                        <span dir="ltr" className="text-sm font-black tabular-nums text-content">
                          {avgTicket === null ? "—" : formatCurrency(avgTicket)}
                        </span>
                      </div>
                      <div className="mt-2 flex items-center justify-center gap-1.5 rounded-xl border border-dashed border-line-strong bg-inset px-3 py-2 text-[11px] font-black text-content-secondary transition-colors duration-fast group-hover:border-line-accent group-hover:text-content-accent">
                        <Receipt size={12} aria-hidden="true" />
                        {t("reportsHub.drillOpen")}
                        <ForwardIcon size={13} aria-hidden="true" />
                      </div>
                    </motion.div>
                  );
                })}
              </AnimatePresence>
            </div>
          </>
        )}
      </TableCard>

      {/* Quick links — compact, equal-height link tiles */}
      <PremiumCard className="p-4 print:hidden sm:p-5" hoverable={false}>
        <nav aria-label={t("empReports.quickLinks")}>
          <p className="mb-3 flex items-center gap-2 text-[11px] font-black uppercase tracking-[0.18em] text-content-tertiary">
            <Link2 size={12} aria-hidden="true" className="text-content-accent" />
            {t("empReports.quickLinks")}
          </p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
            {SYSTEM_LINKS.map((l) => (
              <button
                key={l.labelKey}
                type="button"
                onClick={() => navigate(l.href)}
                title={t(l.descKey)}
                className="group flex h-full min-h-[4.25rem] items-center gap-3 rounded-2xl border border-line bg-raised p-3 text-start transition-all duration-base ease-smooth hover:-translate-y-0.5 hover:border-line-accent hover:shadow-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl shadow-soft transition-transform duration-base ease-snappy group-hover:scale-105",
                    LINK_COLORS[l.color],
                  )}
                >
                  <l.icon size={17} />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-xs font-black tracking-tight text-content transition-colors duration-fast group-hover:text-content-accent">
                    {t(l.labelKey)}
                  </span>
                  <span className="mt-0.5 block truncate text-[11px] font-bold text-content-tertiary">
                    {t(l.descKey)}
                  </span>
                </span>
              </button>
            ))}
          </div>
        </nav>
      </PremiumCard>

      {/* Employee drill-down — invoices behind a report row */}
      <EmployeeInvoiceDialog
        employee={drill}
        fromDate={fromDate}
        toDate={toDate}
        onClose={() => setDrill(null)}
      />
    </PageShell>
  );
}
