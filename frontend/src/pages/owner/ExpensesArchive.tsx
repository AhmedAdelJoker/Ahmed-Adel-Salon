import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "react-hot-toast";
import {
  AlertTriangle,
  Archive,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  Clock3,
  CreditCard,
  Eye,
  FileSpreadsheet,
  FileText,
  Filter,
  History,
  LockKeyhole,
  Package,
  Printer,
  RefreshCw,
  Search,
  ShieldCheck,
  Wallet,
  User,
  X,
} from "lucide-react";
import {
  ArchiveMonthGrid,
  CATEGORIES,
  expenseService,
} from "@/features/expenses";
import api from "@/services/api";
import exportService from "@/services/exportService";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { TableCard } from "@/components/shared/TableCard";
import { Money } from "@/components/shared/Money";
import { Input } from "@/components/ui/input";
import { PageHeader, PremiumCard } from "@/components/shared/PremiumUI";
import {
  Pagination,
  createPaginationState,
} from "@/components/shared/Pagination";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatCurrency, formatNumber, cn } from "@/lib/core/utils";
import { useTranslation } from "react-i18next";
import { getIntlLocale } from "@/lib/format/locale";
import { parseDayKey, salonDayKey } from "@/lib/format/salonTime";
import { expenseCatLabelFor } from "@/features/financial-reports/utils";
import type { ExpenseCreatorOption } from "@/types/expenses";

const CATEGORY_VALUES = ["all", ...CATEGORIES] as const;
const PAYMENT_METHOD_VALUES = [
  "all",
  "cash",
  "card",
  "bank_transfer",
  "wallet",
] as const;
const LIMITS = [10, 20, 25, 30];

type ArchiveRow = Record<string, unknown>;
type ArchiveView = "months" | "details";
type ExportFormat = "csv" | "excel";

type ArchiveFilters = {
  start_date: string;
  end_date: string;
  category: string;
  payment_method: string;
  created_by: string;
  q: string;
  page: number;
  limit: number;
  sortBy: "date" | "amount";
  sortDir: "asc" | "desc";
};

const DEFAULT_FILTERS: ArchiveFilters = {
  start_date: "",
  end_date: "",
  category: "all",
  payment_method: "all",
  created_by: "all",
  q: "",
  page: 1,
  limit: 20,
  sortBy: "date",
  sortDir: "desc",
};

function buildCleanParams(filters: ArchiveFilters): Record<string, unknown> {
  const params: Record<string, unknown> = {
    page: filters.page,
    limit: filters.limit,
    sort_by: filters.sortBy,
    sort_dir: filters.sortDir,
  };
  if (filters.start_date) params.start_date = filters.start_date;
  if (filters.end_date) params.end_date = filters.end_date;
  if (filters.category !== "all") params.category = filters.category;
  if (filters.payment_method !== "all")
    params.payment_method = filters.payment_method;
  if (filters.created_by !== "all")
    params.created_by = Number(filters.created_by);
  if (filters.q.trim()) params.search = filters.q.trim();
  return params;
}

function buildExportParams(filters: ArchiveFilters): Record<string, unknown> {
  const params = buildCleanParams(filters);
  delete params.page;
  delete params.limit;
  return params;
}

type ArchiveCreator = {
  id?: number | string;
  name?: unknown;
  full_name?: unknown;
  username?: unknown;
  role?: unknown;
};

function creatorOptionLabel(creator: ExpenseCreatorOption): string {
  const name = String(creator.name || creator.username || "").trim();
  const username = String(creator.username || "").trim();
  return username && username !== name ? `${name} (${username})` : name;
}

function getArchiveCreator(
  row: ArchiveRow,
  creators: ExpenseCreatorOption[],
): ArchiveCreator | null {
  const nested = [row.created_by, row.created_by_user].find(
    (value): value is ArchiveCreator =>
      Boolean(value) && typeof value === "object" && !Array.isArray(value),
  );
  if (nested && (nested.full_name || nested.name || nested.username))
    return nested;

  const creatorId = row.created_by_user_id ?? nested?.id;
  if (creatorId == null) return nested || null;
  return (
    creators.find((creator) => String(creator.id) === String(creatorId)) ||
    nested ||
    null
  );
}

function archiveCreatorName(creator: ArchiveCreator | null): string {
  if (!creator) return "";
  return String(
    creator.full_name || creator.name || creator.username || "",
  ).trim();
}

function getStatusVariant(
  status: unknown,
): "success" | "danger" | "secondary" | "warning" {
  const value = String(status || "").toLowerCase();
  if (value === "approved") return "success";
  if (value === "cancelled" || value === "canceled") return "danger";
  if (value === "recorded") return "warning";
  return "secondary";
}

function expenseDateKey(row: ArchiveRow): string {
  const value = row.expense_date ?? row.created_at;
  const raw = String(value ?? "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  return salonDayKey(raw);
}

function formatDayKey(dayKey: string, locale: string): string {
  if (!dayKey) return "—";
  const date = parseDayKey(dayKey);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString(locale);
}

function LockedMonthsStrip() {
  const { t } = useTranslation("owner");
  const [months, setMonths] = useState<
    Array<{ year: number; month: number; key: string }>
  >([]);

  useEffect(() => {
    api
      .get("/expenses/months/locked")
      .then((response) =>
        setMonths(Array.isArray(response.data) ? response.data : []),
      )
      .catch(() => setMonths([]));
  }, []);

  if (!months.length) return null;

  return (
    <section
      className="flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-raised px-4 py-3 shadow-soft"
      aria-label={t("expensesArch.lockedMonths")}
    >
      <span className="inline-flex items-center gap-1.5 text-[10px] font-black text-content-tertiary">
        <LockKeyhole size={12} aria-hidden="true" />{" "}
        {t("expensesArch.lockedMonths")}
      </span>
      {months.map((month) => (
        <Badge
          key={month.key}
          variant="outline"
          className="rounded-full border-warning-line bg-warning-soft text-[10px] font-black text-warning-content"
        >
          <LockKeyhole size={10} className="me-1" aria-hidden="true" />{" "}
          {month.key}
        </Badge>
      ))}
    </section>
  );
}

export default function ExpensesArchive() {
  const { t, i18n } = useTranslation("owner");
  const locale = getIntlLocale(i18n.resolvedLanguage || i18n.language || "ar");
  const lang: "ar" | "en" = (
    i18n.resolvedLanguage ||
    i18n.language ||
    "ar"
  ).startsWith("en")
    ? "en"
    : "ar";
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestIdRef = useRef(0);
  const [items, setItems] = useState<ArchiveRow[]>([]);
  const [total, setTotal] = useState(0);
  const [totalAmount, setTotalAmount] = useState(0);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [exporting, setExporting] = useState<ExportFormat | null>(null);
  const [creators, setCreators] = useState<ExpenseCreatorOption[]>([]);
  const [filters, setFilters] = useState<ArchiveFilters>(DEFAULT_FILTERS);
  const [qDraft, setQDraft] = useState("");
  const [detailItem, setDetailItem] = useState<ArchiveRow | null>(null);
  const [openDetail, setOpenDetail] = useState(false);

  const salonYear =
    Number(salonDayKey(new Date()).slice(0, 4)) || new Date().getFullYear();
  const requestedYear = Number(searchParams.get("year"));
  const gridYear =
    Number.isInteger(requestedYear) &&
    requestedYear >= 2000 &&
    requestedYear <= salonYear + 5
      ? requestedYear
      : salonYear;
  const viewMode: ArchiveView =
    searchParams.get("view") === "details" ? "details" : "months";
  const invalidDateRange = Boolean(
    filters.start_date &&
    filters.end_date &&
    filters.start_date > filters.end_date,
  );
  const selectedCreator =
    creators.find((creator) => String(creator.id) === filters.created_by) ||
    null;

  useEffect(() => {
    let cancelled = false;
    expenseService
      .creators()
      .then((response) => {
        if (!cancelled)
          setCreators(Array.isArray(response?.items) ? response.items : []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const updateArchiveLocation = useCallback(
    (changes: Record<string, string | number | null>) => {
      setSearchParams(
        (previous) => {
          const next = new URLSearchParams(previous);
          Object.entries(changes).forEach(([key, value]) => {
            if (value === null || value === "") next.delete(key);
            else next.set(key, String(value));
          });
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const methodLabel = useCallback(
    (value: unknown): string => {
      const key = String(value || "")
        .trim()
        .toLowerCase();
      if (key === "cash") return t("expensesArch.methodCash");
      if (key === "card") return t("expensesArch.methodCard");
      if (key === "bank_transfer") return t("expensesArch.methodBankTransfer");
      if (key === "wallet") return t("expensesArch.methodWallet");
      return key || "—";
    },
    [t],
  );

  const statusLabel = useCallback(
    (value: unknown): string => {
      const status = String(value || "").toLowerCase();
      if (status === "approved") return t("expensesArch.statusApproved");
      if (status === "recorded") return t("expensesArch.statusRecorded");
      if (status === "cancelled" || status === "canceled")
        return t("expensesArch.statusCancelled");
      return status || t("expensesArch.statusUnspecified");
    },
    [t],
  );

  const categoryLabel = useCallback(
    (value: unknown): string => {
      const raw = String(value ?? "").trim();
      return raw
        ? expenseCatLabelFor(raw, t)
        : t("expensesArch.categoryFallback");
    },
    [t],
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setFilters((previous) =>
        previous.q === qDraft.trim()
          ? previous
          : { ...previous, q: qDraft.trim(), page: 1 },
      );
    }, 400);
    return () => window.clearTimeout(timer);
  }, [qDraft]);

  const fetchArchive = useCallback(
    async (activeFilters: ArchiveFilters) => {
      const requestId = ++requestIdRef.current;
      if (
        activeFilters.start_date &&
        activeFilters.end_date &&
        activeFilters.start_date > activeFilters.end_date
      ) {
        setItems([]);
        setTotal(0);
        setTotalAmount(0);
        setHasLoaded(false);
        setLoading(false);
        setLoadError(false);
        return;
      }

      setLoading(true);
      setLoadError(false);
      try {
        const response = (await expenseService.archive(
          buildCleanParams(activeFilters) as never,
        )) as unknown as {
          items?: ArchiveRow[];
          total?: number;
          total_amount?: number;
        };
        if (requestId !== requestIdRef.current) return;
        setItems(Array.isArray(response.items) ? response.items : []);
        setTotal(Number(response.total ?? 0));
        setTotalAmount(Number(response.total_amount ?? 0));
        setHasLoaded(true);
      } catch {
        if (requestId !== requestIdRef.current) return;
        setItems([]);
        setTotal(0);
        setTotalAmount(0);
        setHasLoaded(false);
        setLoadError(true);
        toast.error(t("expensesArch.loadFailed"));
      } finally {
        if (requestId === requestIdRef.current) setLoading(false);
      }
    },
    [t],
  );

  useEffect(() => {
    if (viewMode === "details") void fetchArchive(filters);
  }, [fetchArchive, filters, viewMode]);

  const totalPages = useMemo(
    () => Math.max(1, Math.ceil(total / filters.limit)),
    [total, filters.limit],
  );
  const average = total > 0 ? totalAmount / total : 0;
  const hasActiveFilters = Boolean(
    filters.start_date ||
    filters.end_date ||
    filters.q ||
    filters.category !== "all" ||
    filters.payment_method !== "all" ||
    filters.created_by !== "all",
  );
  const periodLabel =
    filters.start_date && filters.end_date
      ? `${formatDayKey(filters.start_date, locale)} — ${formatDayKey(filters.end_date, locale)}`
      : t("expensesArch.allPeriods");

  const categoryBreakdown = useMemo(() => {
    const amounts = new Map<string, number>();
    items.forEach((row) => {
      const key = categoryLabel(row.category);
      amounts.set(key, (amounts.get(key) || 0) + Number(row.amount || 0));
    });
    return [...amounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  }, [items, categoryLabel]);

  const kpiCards = [
    {
      label: t("expensesArch.statTotal"),
      value: loading || !hasLoaded ? "—" : formatCurrency(totalAmount),
      hint: t("expensesArch.statTotalHint", { count: total }),
      icon: Wallet,
      tone: "border-accent/20 bg-accent-soft text-content-accent",
    },
    {
      label: t("expensesArch.statPage"),
      value: loading || !hasLoaded ? "—" : formatNumber(total),
      hint: t("expensesArch.statPageHint", { count: items.length }),
      icon: History,
      tone: "border-info-line bg-info-soft text-info-content",
    },
    {
      label: t("expensesArch.statAvg"),
      value: loading || !hasLoaded ? "—" : formatCurrency(average),
      hint: t("expensesArch.statAvgHint", { count: total }),
      icon: FileSpreadsheet,
      tone: "border-success-line bg-success-soft text-success-content",
    },
  ];

  const handleReset = () => {
    setQDraft("");
    setFilters({ ...DEFAULT_FILTERS });
  };

  const selectMonth = (year: number, month: number) => {
    const last = new Date(year, month, 0).getDate();
    setFilters((previous) => ({
      ...previous,
      start_date: `${year}-${String(month).padStart(2, "0")}-01`,
      end_date: `${year}-${String(month).padStart(2, "0")}-${String(last).padStart(2, "0")}`,
      page: 1,
    }));
    updateArchiveLocation({ view: "details", year });
  };

  const selectYear = (year: number) => {
    setFilters((previous) => ({
      ...previous,
      start_date: `${year}-01-01`,
      end_date: `${year}-12-31`,
      page: 1,
    }));
    updateArchiveLocation({ view: "details", year });
  };

  const toggleSort = (key: "date" | "amount") => {
    setFilters((previous) => ({
      ...previous,
      sortBy: key,
      sortDir:
        previous.sortBy === key && previous.sortDir === "desc" ? "asc" : "desc",
      page: 1,
    }));
  };

  const handleExport = async (format: ExportFormat) => {
    if (invalidDateRange || exporting) return;
    setExporting(format);
    try {
      const params = buildExportParams(filters);
      if (format === "csv") {
        await exportService.downloadCsv(
          "/exports/expenses/archive/csv",
          "expenses_archive",
          params,
        );
      } else {
        await exportService.downloadExcel(
          "/exports/expenses/archive/excel",
          "expenses_archive",
          params,
        );
      }
    } finally {
      setExporting(null);
    }
  };

  const paginator = createPaginationState({
    page: filters.page,
    size: filters.limit,
    total,
  });
  const detailCreator = detailItem
    ? getArchiveCreator(detailItem, creators)
    : null;
  const creatorName =
    archiveCreatorName(detailCreator) ||
    String(detailItem?.recipient_name || "") ||
    t("expensesArch.unknownPerson");
  const referenceType = String(detailItem?.reference_type || "").toLowerCase();
  const referenceHref =
    referenceType === "payroll"
      ? "/owner/payroll"
      : referenceType === "invoice"
        ? "/invoices"
        : referenceType === "product"
          ? "/inventory"
          : referenceType === "booking"
            ? "/bookings"
            : "";

  return (
    <div className="erp-page-container space-y-6 pb-10">
      <PageHeader
        className="mb-0"
        title={t("expensesArch.title")}
        subtitle={t("expensesArch.subtitle")}
        badge={t("expensesArch.badge")}
        icon={Archive}
        actions={
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <Button
              variant="outline"
              onClick={() => void handleExport("csv")}
              loading={exporting === "csv"}
              disabled={invalidDateRange || exporting !== null}
              className="h-11 rounded-xl px-4 text-xs font-black"
            >
              <FileText size={16} className="me-1.5" aria-hidden="true" />{" "}
              {t("expensesArch.exportCsv")}
            </Button>
            <Button
              variant="outline"
              onClick={() => void handleExport("excel")}
              loading={exporting === "excel"}
              disabled={invalidDateRange || exporting !== null}
              className="h-11 rounded-xl px-4 text-xs font-black"
            >
              <FileSpreadsheet
                size={16}
                className="me-1.5"
                aria-hidden="true"
              />{" "}
              {t("expensesArch.exportExcel")}
            </Button>
            <Button
              variant="outline"
              onClick={() => window.print()}
              className="h-11 rounded-xl px-4 text-xs font-black"
            >
              <Printer size={16} className="me-1.5" aria-hidden="true" />{" "}
              {t("expensesArch.print")}
            </Button>
            <Button
              asChild
              variant="ghost"
              className="h-11 rounded-xl border border-line bg-raised px-4 text-xs font-black"
            >
              <Link to="/expenses">
                <ArrowRight size={16} className="me-1.5" aria-hidden="true" />{" "}
                {t("expensesArch.backToExpenses")}
              </Link>
            </Button>
          </div>
        }
      />

      <Tabs
        value={viewMode}
        onValueChange={(value) => updateArchiveLocation({ view: value })}
      >
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <TabsList
            aria-label={t("expensesArch.tabsLabel")}
            className="flex h-auto flex-1 flex-wrap justify-start gap-1.5 rounded-2xl border border-line bg-raised p-1.5 shadow-soft"
          >
            <TabsTrigger
              value="months"
              className="min-h-11 gap-2 rounded-xl px-4 text-xs font-black"
            >
              <CalendarDays size={15} aria-hidden="true" />{" "}
              {t("expensesArch.viewMonths")}
            </TabsTrigger>
            <TabsTrigger
              value="details"
              className="min-h-11 gap-2 rounded-xl px-4 text-xs font-black"
            >
              <History size={15} aria-hidden="true" />{" "}
              {t("expensesArch.viewLedger")}
            </TabsTrigger>
          </TabsList>
          <Badge
            variant="outline"
            className="hidden min-h-11 items-center gap-1.5 rounded-xl px-3 text-[10px] font-black text-content-tertiary sm:inline-flex"
          >
            <LockKeyhole size={12} aria-hidden="true" />{" "}
            {t("expensesArch.readOnly")}
          </Badge>
        </div>

        <TabsContent value="months" className="mt-5">
          <ArchiveMonthGrid
            year={gridYear}
            createdBy={filters.created_by}
            creator={selectedCreator}
            onYearChange={(year) => updateArchiveLocation({ year })}
            onSelectMonth={selectMonth}
            onYearDetail={selectYear}
          />
        </TabsContent>

        <TabsContent value="details" className="mt-5 space-y-5">
          <section
            className="grid grid-cols-1 gap-3 sm:grid-cols-3"
            aria-label={t("expensesArch.summaryLabel")}
          >
            {kpiCards.map((card) => (
              <div
                key={card.label}
                className="min-w-0 rounded-2xl border border-line bg-raised p-4 shadow-soft sm:p-5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-[11px] font-black text-content-secondary">
                      {card.label}
                    </p>
                    <p
                      className="mt-2 break-words font-display text-lg font-bold tabular-nums text-content sm:text-xl"
                      dir="ltr"
                    >
                      {card.value}
                    </p>
                  </div>
                  <span
                    className={cn(
                      "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border",
                      card.tone,
                    )}
                  >
                    <card.icon size={17} aria-hidden="true" />
                  </span>
                </div>
                <p className="mt-3 truncate text-[10px] font-bold text-content-tertiary">
                  {card.hint}
                </p>
              </div>
            ))}
          </section>

          <PremiumCard
            noPadding
            animate={false}
            hoverable={false}
            className="overflow-hidden rounded-2xl shadow-soft"
          >
            <div className="space-y-5 p-4 sm:p-5">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-content-accent">
                  <Filter size={16} aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <h2 className="text-sm font-black text-content">
                    {t("expensesArch.filterTitle")}
                  </h2>
                  <p className="truncate text-[11px] font-bold text-content-secondary">
                    {periodLabel}
                  </p>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={handleReset}
                  disabled={!hasActiveFilters}
                  className="me-auto min-h-11 rounded-xl px-3 text-xs font-black"
                >
                  <X size={13} className="me-1" aria-hidden="true" />{" "}
                  {t("expensesArch.resetFilters")}
                </Button>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <Field id="archive-from" label={t("expensesArch.fieldFrom")}>
                  <Input
                    id="archive-from"
                    type="date"
                    value={filters.start_date}
                    max={filters.end_date || undefined}
                    onChange={(event) =>
                      setFilters((previous) => ({
                        ...previous,
                        start_date: event.target.value,
                        page: 1,
                      }))
                    }
                    className="h-11 min-w-0 rounded-xl border-line bg-sunken font-bold"
                  />
                </Field>
                <Field id="archive-to" label={t("expensesArch.fieldTo")}>
                  <Input
                    id="archive-to"
                    type="date"
                    value={filters.end_date}
                    min={filters.start_date || undefined}
                    onChange={(event) =>
                      setFilters((previous) => ({
                        ...previous,
                        end_date: event.target.value,
                        page: 1,
                      }))
                    }
                    className="h-11 min-w-0 rounded-xl border-line bg-sunken font-bold"
                  />
                </Field>
                <Field
                  id="archive-category"
                  label={t("expensesArch.fieldCategory")}
                >
                  <Select
                    value={filters.category}
                    onValueChange={(value) =>
                      setFilters((previous) => ({
                        ...previous,
                        category: value,
                        page: 1,
                      }))
                    }
                  >
                    <SelectTrigger
                      id="archive-category"
                      className="h-11 w-full rounded-xl border-line bg-sunken font-bold"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {CATEGORY_VALUES.map((value) => (
                        <SelectItem key={value} value={value}>
                          {value === "all"
                            ? t("expensesArch.all")
                            : categoryLabel(value)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field
                  id="archive-payment"
                  label={t("expensesArch.fieldPayment")}
                >
                  <Select
                    value={filters.payment_method}
                    onValueChange={(value) =>
                      setFilters((previous) => ({
                        ...previous,
                        payment_method: value,
                        page: 1,
                      }))
                    }
                  >
                    <SelectTrigger
                      id="archive-payment"
                      className="h-11 w-full rounded-xl border-line bg-sunken font-bold"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PAYMENT_METHOD_VALUES.map((value) => (
                        <SelectItem key={value} value={value}>
                          {value === "all"
                            ? t("expensesArch.all")
                            : methodLabel(value)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_12rem_12rem]">
                <Field
                  id="archive-search"
                  label={t("expensesArch.fieldSearch")}
                >
                  <div className="relative">
                    <Search
                      size={16}
                      className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-content-secondary"
                      aria-hidden="true"
                    />
                    <Input
                      id="archive-search"
                      value={qDraft}
                      onChange={(event) => setQDraft(event.target.value)}
                      placeholder={t("expensesArch.searchPlaceholder")}
                      className="h-11 min-w-0 rounded-xl border-line bg-sunken pe-11 ps-9 font-bold"
                    />
                    {qDraft && (
                      <button
                        type="button"
                        onClick={() => setQDraft("")}
                        aria-label={t("expensesArch.clearSearch")}
                        className="absolute end-1.5 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-xl text-content-secondary hover:bg-sunken hover:text-content"
                      >
                        <X size={14} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </Field>
                <Field
                  id="archive-creator"
                  label={t("expensesArch.fieldCreator")}
                >
                  <Select
                    value={filters.created_by}
                    onValueChange={(value) =>
                      setFilters((previous) => ({
                        ...previous,
                        created_by: value,
                        page: 1,
                      }))
                    }
                  >
                    <SelectTrigger
                      id="archive-creator"
                      className="h-11 w-full rounded-xl border-line bg-sunken font-bold"
                    >
                      <User
                        size={13}
                        className="me-1 shrink-0 text-content-tertiary"
                        aria-hidden="true"
                      />
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">
                        {t("expensesArch.allCreators")}
                      </SelectItem>
                      {creators.map((creator) => (
                        <SelectItem key={creator.id} value={String(creator.id)}>
                          {creatorOptionLabel(creator)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field id="archive-limit" label={t("expensesArch.fieldLimit")}>
                  <Select
                    value={String(filters.limit)}
                    onValueChange={(value) =>
                      setFilters((previous) => ({
                        ...previous,
                        limit: Number(value),
                        page: 1,
                      }))
                    }
                  >
                    <SelectTrigger
                      id="archive-limit"
                      className="h-11 w-full rounded-xl border-line bg-sunken font-black"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {LIMITS.map((limit) => (
                        <SelectItem key={limit} value={String(limit)}>
                          {t("expensesArch.perPage", { n: limit })}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              </div>

              {invalidDateRange && (
                <p
                  role="alert"
                  className="rounded-xl border border-warning-line bg-warning-soft px-3 py-2.5 text-xs font-black text-warning-content"
                >
                  {t("expensesArch.invalidDateRange")}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-2 text-[10px] font-bold text-content-tertiary">
                <span>
                  {t("expensesArch.pageOf", {
                    page: filters.page,
                    total: totalPages,
                    count: total,
                  })}
                </span>
                <span aria-hidden="true">•</span>
                <span>
                  {t("expensesArch.sortHint", {
                    sortBy:
                      filters.sortBy === "amount"
                        ? t("expensesArch.sortAmount")
                        : t("expensesArch.sortDate"),
                    dir: filters.sortDir === "asc" ? "↑" : "↓",
                  })}
                </span>
              </div>
            </div>
          </PremiumCard>

          <LockedMonthsStrip />

          {loadError && (
            <div
              role="alert"
              className="flex flex-wrap items-center gap-3 rounded-2xl border border-danger-line bg-danger-soft px-4 py-3 text-danger-content"
            >
              <AlertTriangle
                size={18}
                className="shrink-0"
                aria-hidden="true"
              />
              <p className="min-w-0 flex-1 text-xs font-black">
                {t("expensesArch.loadFailed")}
              </p>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void fetchArchive(filters)}
                className="min-h-11 rounded-xl border-danger-line bg-raised px-3 text-xs font-black text-danger-content"
              >
                <RefreshCw size={14} className="me-1.5" aria-hidden="true" />{" "}
                {t("expensesArch.retry")}
              </Button>
            </div>
          )}

          {categoryBreakdown.length > 0 && !loadError && (
            <section
              className="rounded-2xl border border-line bg-raised p-4 shadow-soft"
              aria-labelledby="archive-mix-title"
            >
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  id="archive-mix-title"
                  className="inline-flex items-center gap-2 text-xs font-black text-content"
                >
                  <Filter
                    size={14}
                    className="text-accent"
                    aria-hidden="true"
                  />{" "}
                  {t("expensesArch.mixTitle")}
                </h2>
                <span className="text-[10px] font-bold text-content-tertiary">
                  {t("expensesArch.mixHintPage")}
                </span>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {categoryBreakdown.map(([name, amount]) => (
                  <div
                    key={name}
                    className="flex min-w-0 items-center gap-2 rounded-full border border-line bg-sunken px-3 py-1.5"
                  >
                    <span className="truncate text-[11px] font-black text-content">
                      {name}
                    </span>
                    <span
                      className="shrink-0 text-[11px] font-black tabular-nums text-content"
                      dir="ltr"
                    >
                      {formatCurrency(amount)}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}

          <TableCard
            title={t("expensesArch.tableTitle")}
            description={t("expensesArch.approvedOnly")}
            count={total}
            tools={
              <Badge
                variant="outline"
                className="rounded-full border-line-accent bg-accent-soft text-[10px] font-black text-content-accent"
              >
                <ShieldCheck size={11} className="me-1" aria-hidden="true" />{" "}
                {t("expensesArch.approvedOnly")}
              </Badge>
            }
            loading={loading}
            empty={!loading && items.length === 0}
            emptyTitle={
              loadError
                ? t("expensesArch.loadFailed")
                : t("expensesArch.noResults")
            }
            emptyDescription={
              loadError ? undefined : t("expensesArch.noResultsSub")
            }
            emptyAction={
              loadError ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void fetchArchive(filters)}
                  className="min-h-11 rounded-xl px-4 font-black"
                >
                  <RefreshCw size={14} className="me-1.5" aria-hidden="true" />{" "}
                  {t("expensesArch.retry")}
                </Button>
              ) : hasActiveFilters ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleReset}
                  className="min-h-11 rounded-xl px-4 font-black"
                >
                  {t("expensesArch.resetFilters")}
                </Button>
              ) : undefined
            }
            footer={
              total > 0 ? (
                <div className="space-y-1">
                  <Pagination
                    paginator={paginator}
                    onPageChange={(page) =>
                      setFilters((previous) => ({ ...previous, page }))
                    }
                    onSizeChange={(size) =>
                      setFilters((previous) => ({
                        ...previous,
                        limit: size,
                        page: 1,
                      }))
                    }
                    locale={lang}
                  />
                  <p className="text-center text-[10px] font-bold tabular-nums text-content-tertiary">
                    {t("expensesArch.pageOnly", {
                      page: filters.page,
                      total: totalPages,
                    })}{" "}
                    • {t("expensesArch.opsCount", { count: total })}
                  </p>
                </div>
              ) : undefined
            }
          >
            <div className="hidden overflow-x-auto lg:block">
              <table className="w-full min-w-[1040px] text-start">
                <thead className="sticky top-0 z-10 border-b border-line bg-sunken/70 backdrop-blur">
                  <tr>
                    <th
                      scope="col"
                      aria-sort={
                        filters.sortBy === "date"
                          ? filters.sortDir === "asc"
                            ? "ascending"
                            : "descending"
                          : "none"
                      }
                      className="px-5 py-2 text-start text-[10px] font-black text-content-secondary"
                    >
                      <button
                        type="button"
                        onClick={() => toggleSort("date")}
                        className="flex min-h-11 items-center gap-1.5 rounded-lg px-1 hover:text-content"
                      >
                        {t("expensesArch.sortDate")}{" "}
                        {filters.sortBy === "date"
                          ? filters.sortDir === "asc"
                            ? "↑"
                            : "↓"
                          : ""}
                      </button>
                    </th>
                    <th
                      scope="col"
                      className="px-5 py-4 text-start text-[10px] font-black text-content-secondary"
                    >
                      {t("expensesArch.thExpense")}
                    </th>
                    <th
                      scope="col"
                      className="px-5 py-4 text-start text-[10px] font-black text-content-secondary"
                    >
                      {t("expensesArch.thCreator")}
                    </th>
                    <th
                      scope="col"
                      className="px-5 py-4 text-start text-[10px] font-black text-content-secondary"
                    >
                      {t("expensesArch.thCategory")}
                    </th>
                    <th
                      scope="col"
                      aria-sort={
                        filters.sortBy === "amount"
                          ? filters.sortDir === "asc"
                            ? "ascending"
                            : "descending"
                          : "none"
                      }
                      className="px-5 py-2 text-start text-[10px] font-black text-content-secondary"
                    >
                      <button
                        type="button"
                        onClick={() => toggleSort("amount")}
                        className="flex min-h-11 min-w-11 items-center gap-1.5 rounded-lg px-1 hover:text-content"
                      >
                        {t("expensesArch.sortAmount")}{" "}
                        {filters.sortBy === "amount"
                          ? filters.sortDir === "asc"
                            ? "↑"
                            : "↓"
                          : ""}
                      </button>
                    </th>
                    <th
                      scope="col"
                      className="px-5 py-4 text-start text-[10px] font-black text-content-secondary"
                    >
                      {t("expensesArch.thPayment")}
                    </th>
                    <th
                      scope="col"
                      className="px-5 py-4 text-start text-[10px] font-black text-content-secondary"
                    >
                      {t("expensesArch.thStatus")}
                    </th>
                    <th
                      scope="col"
                      className="px-5 py-4 text-center text-[10px] font-black text-content-secondary print:hidden"
                    >
                      {t("expensesArch.thView")}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/60">
                  {items.map((row) => {
                    const title = String(
                      row.title ||
                        row.name ||
                        t("expensesArch.expenseFallback"),
                    );
                    const creator = getArchiveCreator(row, creators);
                    const rowCreatorName = archiveCreatorName(creator);
                    const creatorUsername = String(
                      creator?.username || "",
                    ).trim();
                    return (
                      <tr
                        key={String(row.id)}
                        className="transition-colors hover:bg-sunken/30"
                      >
                        <td className="whitespace-nowrap px-5 py-3 text-xs font-bold tabular-nums text-content-secondary">
                          {formatDayKey(expenseDateKey(row), locale)}
                        </td>
                        <td className="max-w-[280px] px-5 py-3">
                          <p className="truncate text-sm font-black text-content">
                            {title}
                          </p>
                          <p className="truncate text-[11px] font-bold text-content-tertiary">
                            {String(row.description || "—")}
                          </p>
                        </td>
                        <td className="max-w-[190px] px-5 py-3">
                          {rowCreatorName ? (
                            <>
                              <p className="truncate text-xs font-black text-content">
                                {rowCreatorName}
                              </p>
                              {creatorUsername &&
                                creatorUsername !== rowCreatorName && (
                                  <p
                                    className="truncate text-[10px] font-bold text-content-tertiary"
                                    dir="ltr"
                                  >
                                    {creatorUsername}
                                  </p>
                                )}
                            </>
                          ) : (
                            <span className="text-xs font-bold text-content-tertiary">
                              —
                            </span>
                          )}
                        </td>
                        <td className="px-5 py-3">
                          <Badge
                            variant="outline"
                            className="rounded-full text-[11px] font-black"
                          >
                            {categoryLabel(row.category)}
                          </Badge>
                        </td>
                        <td className="whitespace-nowrap px-5 py-3 text-sm font-black text-content">
                          <Money value={Number(row.amount) || 0} signed />
                        </td>
                        <td className="whitespace-nowrap px-5 py-3 text-xs font-bold text-content-secondary">
                          <span className="inline-flex items-center gap-1.5">
                            <CreditCard size={12} aria-hidden="true" />
                            {methodLabel(row.payment_method)}
                          </span>
                        </td>
                        <td className="px-5 py-3">
                          <Badge
                            variant={getStatusVariant(row.status) as never}
                            className="rounded-full text-[10px] font-black"
                          >
                            {statusLabel(row.status)}
                          </Badge>
                        </td>
                        <td className="px-5 py-3 text-center print:hidden">
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => {
                              setDetailItem(row);
                              setOpenDetail(true);
                            }}
                            aria-label={t("expensesArch.viewExpenseAria", {
                              title,
                            })}
                            className="h-11 w-11 rounded-xl border border-line bg-raised hover:bg-sunken"
                          >
                            <Eye size={15} aria-hidden="true" />
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="grid grid-cols-1 gap-3 p-4 lg:hidden">
              {items.map((row) => {
                const title = String(
                  row.title || row.name || t("expensesArch.expenseFallback"),
                );
                const creator = getArchiveCreator(row, creators);
                const rowCreatorName = archiveCreatorName(creator);
                const creatorUsername = String(creator?.username || "").trim();
                return (
                  <PremiumCard
                    key={String(row.id)}
                    noPadding
                    animate={false}
                    hoverable={false}
                    className="space-y-3 rounded-2xl p-4 shadow-soft"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-line bg-sunken text-content-secondary">
                          <Package size={16} aria-hidden="true" />
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-black text-content">
                            {title}
                          </p>
                          <p className="truncate text-[11px] font-bold text-content-secondary">
                            {categoryLabel(row.category)} •{" "}
                            {formatDayKey(expenseDateKey(row), locale)}
                          </p>
                          {rowCreatorName && (
                            <p className="mt-1 flex items-center gap-1 truncate text-[10px] font-bold text-content-tertiary">
                              <User
                                size={10}
                                className="shrink-0"
                                aria-hidden="true"
                              />
                              <span className="truncate">{rowCreatorName}</span>
                              {creatorUsername &&
                                creatorUsername !== rowCreatorName && (
                                  <span className="shrink-0" dir="ltr">
                                    ({creatorUsername})
                                  </span>
                                )}
                            </p>
                          )}
                        </div>
                      </div>
                      <Badge
                        variant={getStatusVariant(row.status) as never}
                        className="shrink-0 rounded-full text-[10px] font-black"
                      >
                        {statusLabel(row.status)}
                      </Badge>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="rounded-xl border border-line bg-sunken p-3">
                        <p className="text-[9px] font-black uppercase text-content-secondary">
                          {t("expensesArch.detailAmount")}
                        </p>
                        <p className="mt-1 font-black text-content">
                          <Money value={Number(row.amount) || 0} signed />
                        </p>
                      </div>
                      <div className="rounded-xl border border-line bg-sunken p-3">
                        <p className="text-[9px] font-black uppercase text-content-secondary">
                          {t("expensesArch.payShort")}
                        </p>
                        <p className="mt-1 truncate text-xs font-black text-content">
                          {methodLabel(row.payment_method)}
                        </p>
                      </div>
                    </div>
                    <Button
                      variant="outline"
                      onClick={() => {
                        setDetailItem(row);
                        setOpenDetail(true);
                      }}
                      className="h-11 w-full rounded-xl text-xs font-black"
                    >
                      <Eye size={14} className="me-1.5" aria-hidden="true" />{" "}
                      {t("expensesArch.viewDetails")}
                    </Button>
                  </PremiumCard>
                );
              })}
            </div>
          </TableCard>
        </TabsContent>
      </Tabs>

      <Dialog open={openDetail} onOpenChange={setOpenDetail}>
        <DialogContent className="max-h-[90vh] max-w-lg overflow-hidden rounded-2xl border-line bg-raised p-0 shadow-elev4">
          <div className="bg-gradient-to-br from-accent-strong via-accent to-accent-strong p-5 text-primary-foreground sm:p-6">
            <div className="flex items-center gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-white/20 bg-white/10">
                <Package size={19} aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <DialogTitle className="truncate text-lg font-black text-white">
                  {t("expensesArch.detailTitle")}
                </DialogTitle>
                <DialogDescription className="text-xs font-bold text-white/80">
                  {t("expensesArch.detailSubtitle")}
                </DialogDescription>
              </div>
              <Badge className="ms-auto shrink-0 rounded-full border-white/20 bg-white/10 text-[10px] font-black text-white">
                {detailItem ? statusLabel(detailItem.status) : ""}
              </Badge>
            </div>
          </div>
          {detailItem ? (
            <div className="max-h-[65vh] space-y-4 overflow-y-auto p-5 sm:p-6">
              <div className="flex items-center gap-3 rounded-2xl border border-line bg-sunken/50 p-4">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent text-xs font-black text-primary-foreground">
                  {creatorName.slice(0, 1) || "?"}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-black text-content">
                    {creatorName}
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    <Badge className="h-5 rounded-full border-0 bg-sunken px-2 text-[9px] font-black text-content-secondary">
                      {String(
                        detailCreator?.role ||
                          t("expensesArch.employeeFallback"),
                      )}
                    </Badge>
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-content-secondary">
                      <Clock3 size={10} aria-hidden="true" />
                      {formatDayKey(salonDayKey(detailItem.created_at), locale)}
                    </span>
                  </div>
                </div>
                <span className="hidden text-[10px] font-black text-content-tertiary sm:inline">
                  {t("expensesArch.detailCreator")}
                </span>
              </div>

              <div className="space-y-2 rounded-2xl border border-line bg-sunken/30 p-4">
                <p className="text-sm font-black text-content">
                  {String(
                    detailItem.title ||
                      detailItem.name ||
                      t("expensesArch.expenseFallback"),
                  )}
                </p>
                <p className="whitespace-pre-wrap text-xs font-bold leading-relaxed text-content-secondary">
                  {String(
                    detailItem.description ||
                      t("expensesArch.detailDescription"),
                  )}
                </p>
                {detailItem.recipient_name ? (
                  <p className="pt-1 text-xs font-black text-content">
                    {t("expensesArch.detailRecipientLabel")}{" "}
                    <span className="font-bold text-content-secondary">
                      {String(detailItem.recipient_name)}
                    </span>
                  </p>
                ) : null}
              </div>

              <dl className="grid grid-cols-2 gap-3">
                {[
                  [
                    t("expensesArch.detailDate"),
                    formatDayKey(expenseDateKey(detailItem), locale),
                  ],
                  [
                    t("expensesArch.detailAmount"),
                    formatCurrency(detailItem.amount),
                  ],
                  [
                    t("expensesArch.detailCategory"),
                    detailItem.category
                      ? categoryLabel(detailItem.category)
                      : "—",
                  ],
                  [
                    t("expensesArch.detailPayment"),
                    methodLabel(detailItem.payment_method),
                  ],
                ].map(([label, value]) => (
                  <div
                    key={label}
                    className="min-w-0 rounded-2xl border border-line bg-sunken/30 p-4"
                  >
                    <dt className="text-[9px] font-black uppercase text-content-secondary">
                      {label}
                    </dt>
                    <dd className="mt-1 break-words text-sm font-black text-content">
                      {value}
                    </dd>
                  </div>
                ))}
              </dl>

              {detailItem.reference_type || detailItem.reference_id ? (
                <div className="space-y-3 rounded-2xl border border-line-accent bg-accent-soft p-4">
                  <p className="inline-flex items-center gap-2 text-[10px] font-black text-content-accent">
                    <ArrowUpRight size={12} aria-hidden="true" />{" "}
                    {t("expensesArch.detailLinked")}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge className="rounded-full bg-accent px-2 text-[10px] font-black text-primary-foreground">
                      {String(detailItem.reference_type)}
                    </Badge>
                    <span className="text-sm font-black text-content" dir="ltr">
                      #{String(detailItem.reference_id)}
                    </span>
                    {referenceHref && (
                      <Button
                        asChild
                        variant="ghost"
                        size="sm"
                        className="me-auto min-h-11 rounded-xl px-2 text-xs font-black text-content-accent"
                      >
                        <Link to={referenceHref}>
                          {t("expensesArch.detailOpenReference")}
                        </Link>
                      </Button>
                    )}
                  </div>
                </div>
              ) : null}

              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-sunken/30 p-3">
                <Wallet
                  size={14}
                  className="text-content-secondary"
                  aria-hidden="true"
                />
                <span className="text-xs font-bold text-content-secondary">
                  {t("expensesArch.detailLinkedTx")}
                </span>
                <span className="text-xs font-black text-content" dir="ltr">
                  EXP-{String(detailItem.id)}
                </span>
                <Button
                  asChild
                  variant="ghost"
                  size="sm"
                  className="me-auto min-h-11 rounded-xl px-2 text-xs font-black text-content-accent"
                >
                  <Link to="/owner/cashbox">
                    {t("expensesArch.detailViewInCashbox")}
                  </Link>
                </Button>
              </div>

              {detailItem.internal_notes &&
              String(detailItem.internal_notes).trim() ? (
                <div className="rounded-2xl border border-warning-line bg-warning-soft p-4">
                  <p className="inline-flex items-center gap-1.5 text-[10px] font-black text-warning-content">
                    <ShieldCheck size={12} aria-hidden="true" />{" "}
                    {t("expensesArch.detailInternalNotes")}
                  </p>
                  <p className="mt-1 whitespace-pre-wrap text-sm font-bold leading-relaxed text-warning-content">
                    {String(detailItem.internal_notes)}
                  </p>
                </div>
              ) : null}

              <div className="flex gap-2">
                <Button
                  variant="outline"
                  onClick={() => setOpenDetail(false)}
                  className="h-11 flex-1 rounded-xl font-black"
                >
                  {t("expensesArch.detailClose")}
                </Button>
                <Button asChild className="h-11 flex-1 rounded-xl font-black">
                  <Link to="/expenses">
                    {t("expensesArch.detailGoToExpenses")}
                  </Link>
                </Button>
              </div>
            </div>
          ) : (
            <div className="p-10 text-center font-bold text-content-secondary">
              {t("expensesArch.loading")}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Field({
  id,
  label,
  children,
}: {
  id: string;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="min-w-0 space-y-1.5">
      <label
        htmlFor={id}
        className="ms-1 block text-[10px] font-black text-content-secondary"
      >
        {label}
      </label>
      {children}
    </div>
  );
}
