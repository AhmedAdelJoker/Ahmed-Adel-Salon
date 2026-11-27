import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "react-hot-toast";
import {
  Archive,
  ArrowRight,
  ArrowUpRight,
  Clock,
  CreditCard,
  Eye,
  FileSpreadsheet,
  Filter,
  History,
  LockKeyhole,
  Package,
  Printer,
  Search,
  ShieldCheck,
  Wallet,
  X,
} from "lucide-react";
import { expenseService, ArchiveMonthGrid } from "@/features/expenses";
import api from "@/services/api";
import exportService from "@/services/exportService";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { PageHeader, PremiumCard, SkeletonCard } from "@/components/shared/PremiumUI";
import { Pagination, createPaginationState } from "@/components/shared/Pagination";
import { formatCurrency } from "@/lib/core/utils";
import { useTranslation } from "react-i18next";
import { getIntlLocale } from "@/lib/format/locale";
import { expenseCatLabelFor } from "@/features/financial-reports/utils";

// Expense category values are stored in the database as Arabic labels — they are
// data, not UI text. Display labels are resolved via finFeat.cat.* / expensesArch.* keys.
const CATEGORY_VALUES = ["all", "رواتب", "إيجار", "مشتريات", "كهرباء", "مياه", "إنترنت", "صيانة", "تسويق", "ضيافة", "أخرى"] as const;

const PAYMENT_METHOD_VALUES = ["all", "cash", "card", "bank_transfer", "wallet"] as const;

const LIMITS = [20, 50, 100];

function getStatusVariant(status: unknown): "success" | "danger" | "secondary" | "warning" {
  const s = String(status || "").toLowerCase();
  if (s === "approved") return "success";
  if (s === "cancelled" || s === "canceled") return "danger";
  if (s === "recorded") return "warning";
  return "secondary";
}

type ArchiveFilters = {
  start_date: string;
  end_date: string;
  category: string;
  payment_method: string;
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
  q: "",
  page: 1,
  limit: 20,
  sortBy: "date",
  sortDir: "desc",
};

function buildCleanParams(filters: ArchiveFilters): Record<string, unknown> {
  const skip = (Math.max(1, filters.page) - 1) * filters.limit;
  const out: Record<string, unknown> = {
    skip,
    limit: filters.limit,
  };
  if (filters.start_date) out.start_date = filters.start_date;
  if (filters.end_date) out.end_date = filters.end_date;
  if (filters.category && filters.category !== "all") out.category = filters.category;
  if (filters.payment_method && filters.payment_method !== "all") out.payment_method = filters.payment_method;
  if (filters.q && String(filters.q).trim()) out.q = String(filters.q).trim();
  // also support backend alias 'search' for compatibility
  if (filters.q && String(filters.q).trim()) out.search = String(filters.q).trim();
  return out;
}


/** Modern chip strip showing months already approved (immutable). */
function LockedMonthsStrip() {
  const { t } = useTranslation("owner");
  const [months, setMonths] = useState<Array<{ year: number; month: number; key: string }>>([]);
  useEffect(() => {
    api.get("/expenses/months/locked").then((res) => setMonths(Array.isArray(res.data) ? res.data : [])).catch(() => setMonths([]));
  }, []);
  if (!months.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-[1.25rem] border border-line bg-raised px-4 py-2.5 shadow-soft">
      <span className="text-[10px] font-black uppercase tracking-widest text-content-tertiary">
        {t("expensesArch.lockedMonths")}
      </span>
      {months.map((m) => (
        <span key={m.key} className="inline-flex items-center gap-1.5 rounded-full border border-danger-line bg-danger-soft px-2.5 py-1 text-[10px] font-black text-danger-content">
          <LockKeyhole size={10} />
          {m.key}
        </span>
      ))}
    </div>
  );
}

export default function ExpensesArchive() {
  const { t, i18n } = useTranslation("owner");
  const locale = getIntlLocale(i18n.resolvedLanguage || i18n.language || "ar");
  const lang: "ar" | "en" = (i18n.resolvedLanguage || i18n.language || "ar").startsWith("en") ? "en" : "ar";
  const navigate = useNavigate();
  const [items, setItems] = useState<unknown[]>([]);
  const [total, setTotal] = useState(0);
  const [totalAmount, setTotalAmount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState<ArchiveFilters>(DEFAULT_FILTERS);
  const [qDraft, setQDraft] = useState("");
  const [detailItem, setDetailItem] = useState<Record<string, unknown> | null>(null);
  const [openDetail, setOpenDetail] = useState(false);
  const [viewMode, setViewMode] = useState<"months" | "details">("months");
  const [gridYear, setGridYear] = useState(() => new Date().getFullYear());

  const methodLabel = (v: unknown): string => {
    const k = String(v || "").trim().toLowerCase();
    if (k === "cash") return t("expensesArch.methodCash");
    if (k === "card") return t("expensesArch.methodCard");
    if (k === "bank_transfer") return t("expensesArch.methodBankTransfer");
    if (k === "wallet") return t("expensesArch.methodWallet");
    return k ? k : "—";
  };

  const statusLabel = (v: unknown): string => {
    const s = String(v || "").toLowerCase();
    if (s === "approved") return t("expensesArch.statusApproved");
    if (s === "recorded") return t("expensesArch.statusRecorded");
    if (s === "cancelled" || s === "canceled") return t("expensesArch.statusCancelled");
    return s ? s : t("expensesArch.statusUnspecified");
  };

  const categoryLabel = (v: unknown): string => {
    const raw = String(v ?? "").trim();
    return raw ? expenseCatLabelFor(raw, t) : t("expensesArch.categoryFallback");
  };

  // debounce search
  useEffect(() => {
    const t = setTimeout(() => {
      setFilters((prev) => (prev.q === qDraft.trim() ? prev : { ...prev, q: qDraft, page: 1 }));
    }, 400);
    return () => clearTimeout(t);
  }, [qDraft]);

  const fetchArchive = useCallback(async (activeFilters: ArchiveFilters) => {
    setLoading(true);
    try {
      const params = buildCleanParams(activeFilters);
      const response = (await expenseService.archive(params as never)) as unknown as Record<string, unknown>;
      const normalizedItems = Array.isArray((response as Record<string, unknown>)?.items) ? ((response as Record<string, unknown>).items as unknown[]) : Array.isArray(response) ? (response as unknown[]) : [];
      setItems(normalizedItems);
      setTotal(Number((response as Record<string, unknown>)?.total ?? normalizedItems.length ?? 0));
      const amt = Number((response as Record<string, unknown>)?.total_amount ?? (response as Record<string, unknown>)?.totalAmount ?? 0);
      if (amt) setTotalAmount(amt);
      else {
        // fallback: sum of current page if backend doesn't return total_amount
        const sum = normalizedItems.reduce((s: number, it: unknown) => s + Number((it as Record<string, unknown>)?.amount || 0), 0);
        // only use fallback when not paginated beyond first page? keep as is for display
        if (normalizedItems.length > 0 && total === 0) setTotalAmount(sum);
        else if (normalizedItems.length === 0) setTotalAmount(0);
        else if (amt === 0 && normalizedItems.length > 0) {
          // if backend didn't return total_amount, estimate from page sum when filtering narrowly
          // keep previous totalAmount if we have no reliable total
        }
      }
      // if backend returned total_amount reliably, use it; otherwise compute from all items if we have them
      if (Number((response as Record<string, unknown>)?.total_amount) > 0) setTotalAmount(Number((response as Record<string, unknown>).total_amount));
    } catch {
      toast.error(t("expensesArch.loadFailed"));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchArchive(filters);
  }, [fetchArchive, filters]);

  const totalPages = useMemo(() => Math.max(1, Math.ceil(total / filters.limit)), [total, filters.limit]);

  const sortedItems = useMemo(() => {
    const rows = [...(items as Array<Record<string, unknown>>)];
    rows.sort((a, b) => {
      if (filters.sortBy === "amount") {
        const av = Number(a.amount || 0);
        const bv = Number(b.amount || 0);
        return filters.sortDir === "asc" ? av - bv : bv - av;
      }
      const av = new Date(String(a.expense_date || a.created_at || 0)).getTime() || 0;
      const bv = new Date(String(b.expense_date || b.created_at || 0)).getTime() || 0;
      return filters.sortDir === "asc" ? av - bv : bv - av;
    });
    return rows;
  }, [items, filters.sortBy, filters.sortDir]);

  const kpis = useMemo(() => {
    const rows = items as Array<Record<string, unknown>>;
    const sumPage = rows.reduce((s, r) => s + Number(r.amount || 0), 0);
    const avg = rows.length ? sumPage / rows.length : 0;
    // totalAmount from backend is more accurate for whole filtered set; use it if available
    const displayTotal = totalAmount > 0 ? totalAmount : sumPage;
    return { displayTotal, count: total, pageCount: rows.length, avg };
  }, [items, total, totalAmount]);

  const handleReset = () => {
    setQDraft("");
    setFilters({ ...DEFAULT_FILTERS });
  };

  // Category mix for the current view — insight strip above the ledger.
  const categoryBreakdown = useMemo(() => {
    const rows = items as Array<Record<string, unknown>>;
    const map = new Map<string, number>();
    rows.forEach((r) => {
      const key = categoryLabel(r.category);
      map.set(key, (map.get(key) || 0) + Number(r.amount || 0));
    });
    return [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  }, [items, categoryLabel]);

  const handlePrint = () => window.print();

  const selectMonth = (year: number, month: number) => {
    const last = new Date(year, month, 0).getDate();
    setFilters((p) => ({
      ...p,
      start_date: `${year}-${String(month).padStart(2, "0")}-01`,
      end_date: `${year}-${String(month).padStart(2, "0")}-${String(last).padStart(2, "0")}`,
      page: 1,
    }));
    setGridYear(year);
    setViewMode("details");
  };

  const selectYear = (year: number) => {
    setFilters((p) => ({ ...p, start_date: `${year}-01-01`, end_date: `${year}-12-31`, page: 1 }));
    setGridYear(year);
    setViewMode("details");
  };

  const toggleSort = (key: "date" | "amount") => {
    setFilters((p) => {
      if (p.sortBy === key) return { ...p, sortDir: p.sortDir === "asc" ? "desc" : "asc" };
      return { ...p, sortBy: key, sortDir: key === "amount" ? "desc" : "desc" };
    });
  };

  return (
    <div className="erp-page-container space-y-6 pb-10">
      <PageHeader
        title={t("expensesArch.title")}
        subtitle={t("expensesArch.subtitle")}
        badge={t("expensesArch.badge")}
        icon={Archive}
        actions={
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <Button variant="outline" onClick={() => exportService.downloadExcel("/exports/expenses/archive/excel", "expenses_archive", buildCleanParams(filters) as Record<string, unknown>)} className="h-11 rounded-xl px-4 font-black text-xs">
              <FileSpreadsheet size={16} className="ms-1.5" /> Excel
            </Button>
            <Button variant="outline" onClick={handlePrint} className="h-11 rounded-xl px-4 font-black text-xs">
              <Printer size={16} className="ms-1.5" /> {t("expensesArch.print")}
            </Button>
            <Link to="/expenses">
              <Button variant="ghost" className="h-11 rounded-xl border border-line bg-raised px-4 font-black text-xs">
                <ArrowRight size={16} className="ms-1.5" /> {t("expensesArch.backToExpenses")}
              </Button>
            </Link>
          </div>
        }
      />

      {/* View switcher — month archive vs full detail */}
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-raised p-1.5 print:hidden">
        {(["months", "details"] as const).map((mode) => (
          <button
            key={mode}
            type="button"
            onClick={() => setViewMode(mode)}
            aria-pressed={viewMode === mode}
            className={
              "h-10 flex-1 rounded-xl px-5 text-xs font-black transition-all sm:flex-none " +
              (viewMode === mode
                ? "bg-primary text-primary-foreground shadow-sm"
                : "text-content-secondary hover:bg-sunken hover:text-content")
            }
          >
            {t(mode === "months" ? "expensesArch.viewMonths" : "expensesArch.viewDetails")}
          </button>
        ))}
        <Badge variant="outline" className="ms-auto rounded-full text-[10px] font-black text-content-tertiary">
          <LockKeyhole size={11} className="me-1" /> {t("expensesArch.readOnly")}
        </Badge>
      </div>

      {viewMode === "months" ? (
        <ArchiveMonthGrid
          year={gridYear}
          onYearChange={setGridYear}
          onSelectMonth={selectMonth}
          onYearDetail={selectYear}
        />
      ) : (
        <>
      {/* Year hero — branded band with totals */}
      <div className="relative overflow-hidden rounded-[1.75rem] border border-primary/25 bg-gradient-to-br from-primary-strong via-primary to-primary-strong p-5 text-white shadow-premium sm:p-6">
        <div aria-hidden="true" className="pointer-events-none absolute -top-28 start-[-12%] h-72 w-72 rounded-full bg-white/10 blur-3xl" />
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 opacity-[0.07]" style={{ backgroundImage: "radial-gradient(circle at 1px 1px, rgba(255,255,255,0.4) 1px, transparent 0)", backgroundSize: "20px 20px" }} />
        <div className="relative flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl border border-white/25 bg-white/15 backdrop-blur"><History size={22} /></span>
            <div>
              <h2 className="text-lg font-black sm:text-xl">{t("expensesArch.yearDetail")}</h2>
              <p className="mt-0.5 text-xs font-bold text-white/80">{t("expensesArch.opsCount", { count: kpis.count })} · {formatCurrency(kpis.displayTotal)}</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Badge className="rounded-full border-white/20 bg-white/10 text-[10px] font-black text-white">{formatCurrency(kpis.displayTotal)}</Badge>
            <Badge className="rounded-full border-white/20 bg-white/10 text-[10px] font-black text-white">{formatCurrency(kpis.avg)}</Badge>
            <Badge className="rounded-full border-white/20 bg-white/10 text-[10px] font-black text-white"><LockKeyhole size={11} className="me-1" /> {t("expensesArch.readOnly")}</Badge>
          </div>
        </div>
      </div>

      {/* Locked months strip */}
      <LockedMonthsStrip />

      {/* Filters */}
      <PremiumCard noPadding className="overflow-hidden" animate={false}>
        <div className="p-5 sm:p-6 space-y-5">
          <div className="flex items-center gap-2">
            <div className="h-8 w-8 rounded-xl bg-primary/10 text-primary flex items-center justify-center"><Filter size={14} /></div>
            <div>
              <h3 className="text-sm font-black">{t("expensesArch.filterTitle")}</h3>
              <p className="text-[11px] font-bold text-content-secondary">{t("expensesArch.filterSubtitle")}</p>
            </div>
            <Button variant="ghost" size="sm" onClick={handleReset} className="me-auto h-8 rounded-xl text-xs font-black gap-1"><X size={12} /> {t("expensesArch.resetFilters")}</Button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Field label={t("expensesArch.fieldFrom")}>
              <Input type="date" value={filters.start_date} max={filters.end_date || undefined} onChange={(e) => setFilters((p) => ({ ...p, start_date: e.target.value, page: 1 }))} className="h-11 rounded-xl bg-sunken border-line font-bold" />
            </Field>
            <Field label={t("expensesArch.fieldTo")}>
              <Input type="date" value={filters.end_date} min={filters.start_date || undefined} onChange={(e) => setFilters((p) => ({ ...p, end_date: e.target.value, page: 1 }))} className="h-11 rounded-xl bg-sunken border-line font-bold" />
            </Field>
            <Field label={t("expensesArch.fieldCategory")}>
              <Select value={filters.category} onValueChange={(v) => setFilters((p) => ({ ...p, category: v, page: 1 }))}>
                <SelectTrigger className="h-11 rounded-xl bg-sunken border-line font-bold"><SelectValue /></SelectTrigger>
                <SelectContent>{CATEGORY_VALUES.map((v) => <SelectItem key={v} value={v}>{v === "all" ? t("expensesArch.all") : expenseCatLabelFor(v, t)}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
            <Field label={t("expensesArch.fieldPayment")}>
              <Select value={filters.payment_method} onValueChange={(v) => setFilters((p) => ({ ...p, payment_method: v, page: 1 }))}>
                <SelectTrigger className="h-11 rounded-xl bg-sunken border-line font-bold"><SelectValue /></SelectTrigger>
                <SelectContent>{PAYMENT_METHOD_VALUES.map((v) => <SelectItem key={v} value={v}>{v === "all" ? t("expensesArch.all") : methodLabel(v)}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <Field label={t("expensesArch.fieldSearch")}>
                <div className="relative">
                  <Search size={16} className="absolute right-3 top-1/2 -translate-y-1/2 text-content-secondary" />
                  <Input value={qDraft} onChange={(e) => setQDraft(e.target.value)} placeholder={t("expensesArch.searchPlaceholder")} className="h-11 pe-9 rounded-xl bg-sunken border-line font-bold" />
                  {qDraft && <button onClick={() => setQDraft("")} className="absolute left-2 top-1/2 -translate-y-1/2 h-7 w-7 rounded-lg bg-raised border flex items-center justify-center text-content-secondary"><X size={12} /></button>}
                </div>
              </Field>
            </div>
            <Field label={t("expensesArch.fieldLimit")}>
              <Select value={String(filters.limit)} onValueChange={(v) => setFilters((p) => ({ ...p, limit: Number(v), page: 1 }))}>
                <SelectTrigger className="h-11 rounded-xl bg-sunken border-line font-black"><SelectValue /></SelectTrigger>
                <SelectContent>{LIMITS.map((n) => <SelectItem key={n} value={String(n)}>{t("expensesArch.perPage", { n })}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
          </div>

          {filters.start_date && filters.end_date && filters.start_date > filters.end_date && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-black text-amber-800">{t("expensesArch.invalidDateRange")}</div>
          )}

          <div className="flex items-center gap-2 text-[11px] font-bold text-content-secondary">
            <span className="hidden sm:inline">{t("expensesArch.autoUpdate")}</span>
            <span>{t("expensesArch.pageOf", { page: filters.page, total: totalPages, count: total })}</span>
            <span className="me-auto hidden sm:inline-flex items-center gap-1">{t("expensesArch.sortHint", { sortBy: filters.sortBy === "amount" ? t("expensesArch.sortAmount") : t("expensesArch.sortDate"), dir: filters.sortDir === "asc" ? "↑" : "↓" })}</span>
          </div>
        </div>
      </PremiumCard>

      {/* Category insight strip */}
      {categoryBreakdown.length > 0 && (
        <div className="rounded-[1.5rem] border border-line bg-raised p-4 shadow-soft">
          <div className="flex items-center gap-2 text-xs font-black text-content">
            <Filter size={14} className="text-primary" /> {t("expensesArch.mixTitle")}
            <span className="text-[10px] font-bold text-content-tertiary">{t("expensesArch.mixHint")}</span>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {categoryBreakdown.map(([name, amount]) => (
              <div key={name} className="flex items-center gap-2 rounded-full border border-line bg-sunken px-3 py-1.5">
                <span className="text-[11px] font-black text-content">{name}</span>
                <span className="text-[11px] font-black tabular-nums text-success">{formatCurrency(amount)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Table */}
      <Card className="overflow-hidden rounded-[24px] border-line bg-raised p-0 shadow-soft">
        <div className="relative overflow-hidden border-b border-line bg-gradient-to-l from-accent/10 via-raised to-raised px-5 py-3.5">
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 opacity-[0.05]" style={{ backgroundImage: "radial-gradient(circle at 1px 1px, currentColor 1px, transparent 0)", backgroundSize: "18px 18px" }} />
          <div className="relative flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-accent/25 bg-accent/10 text-content-accent"><History size={16} /></span>
              <div>
                <h2 className="text-xs font-black text-content">{t("expensesArch.tableTitle")}</h2>
                <p className="text-[10px] font-bold text-content-tertiary">{t("expensesArch.opsCount", { count: kpis.pageCount })} · {formatCurrency(kpis.displayTotal)}</p>
              </div>
            </div>
            <Badge variant="outline" className="rounded-full border-accent/30 bg-accent/5 text-[10px] font-black text-content-accent">{t("expensesArch.approvedOnly")}</Badge>
          </div>
        </div>
        {loading ? (
          <div className="p-6 space-y-3">
            <SkeletonCard variant="stats" />
            <SkeletonCard variant="stats" />
            <SkeletonCard variant="stats" />
          </div>
        ) : (
          <>
            {/* Desktop */}
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full text-start">
                <thead className="sticky top-0 z-10 bg-sunken/70 backdrop-blur border-b border-line">
                  <tr>
                    <th className="px-6 py-4 text-[10px] font-black uppercase tracking-widest text-content-secondary">
                      <button onClick={() => toggleSort("date")} className="flex items-center gap-1">{t("expensesArch.sortDate")} {filters.sortBy === "date" ? (filters.sortDir === "asc" ? "↑" : "↓") : ""}</button>
                    </th>
                    <th className="px-6 py-4 text-[10px] font-black uppercase tracking-widest text-content-secondary">{t("expensesArch.thExpense")}</th>
                    <th className="px-6 py-4 text-[10px] font-black uppercase tracking-widest text-content-secondary">{t("expensesArch.thCategory")}</th>
                    <th className="px-6 py-4 text-[10px] font-black uppercase tracking-widest text-content-secondary">
                      <button onClick={() => toggleSort("amount")} className="flex items-center gap-1">{t("expensesArch.sortAmount")} {filters.sortBy === "amount" ? (filters.sortDir === "asc" ? "↑" : "↓") : ""}</button>
                    </th>
                    <th className="px-6 py-4 text-[10px] font-black uppercase tracking-widest text-content-secondary">{t("expensesArch.thPayment")}</th>
                    <th className="px-6 py-4 text-[10px] font-black uppercase tracking-widest text-content-secondary">{t("expensesArch.thStatus")}</th>
                    <th className="px-6 py-4 text-center text-[10px] font-black uppercase tracking-widest text-content-secondary print:hidden">{t("expensesArch.thView")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/40">
                  {sortedItems.map((item) => {
                    const r = item as Record<string, unknown>;
                    return (
                      <tr key={String(r.id)} className="hover:bg-sunken/20 transition-colors">
                        <td className="px-6 py-4 text-xs font-bold tabular-nums">{r.expense_date ? new Date(String(r.expense_date)).toLocaleDateString(locale) : r.created_at ? new Date(String(r.created_at)).toLocaleDateString(locale) : "—"}</td>
                        <td className="px-6 py-4"><div className="text-sm font-black truncate max-w-[260px]">{String(r.title || r.name || t("expensesArch.expenseFallback"))}</div><div className="text-[11px] font-bold text-content-secondary truncate max-w-[260px]">{String(r.description || "—")}</div></td>
                        <td className="px-6 py-4"><Badge variant="outline" className="rounded-full font-black text-[11px]">{categoryLabel(r.category)}</Badge></td>
                        <td className="px-6 py-4 text-sm font-black tabular-nums">{formatCurrency(r.amount)}</td>
                        <td className="px-6 py-4 text-xs font-bold flex items-center gap-1"><CreditCard size={12} className="text-content-secondary" />{methodLabel(r.payment_method)}</td>
                        <td className="px-6 py-4"><Badge variant={getStatusVariant(r.status) as never} className="rounded-full text-[10px] font-black">{statusLabel(r.status)}</Badge></td>
                        <td className="px-6 py-4 text-center print:hidden">
                          <Button variant="ghost" size="icon" onClick={() => { setDetailItem(r); setOpenDetail(true); }} className="h-8 w-8 rounded-xl border bg-raised hover:bg-sunken">
                            <Eye size={14} />
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                  {sortedItems.length === 0 && (
                    <tr><td colSpan={7} className="py-20 text-center"><History size={40} className="mx-auto text-content-secondary/20 mb-3" /><p className="text-sm font-black">{t("expensesArch.noResults")}</p><p className="text-[11px] font-bold text-content-secondary">{t("expensesArch.noResultsSub")}</p></td></tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Mobile cards */}
            <div className="lg:hidden p-4 grid grid-cols-1 gap-3">
              {sortedItems.map((item) => {
                const r = item as Record<string, unknown>;
                return (
                  <PremiumCard key={String(r.id)} className="p-4 space-y-3" animate={false} hoverable={false}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="h-10 w-10 rounded-xl bg-sunken border flex items-center justify-center text-content-secondary shrink-0"><Package size={16} /></div>
                        <div className="min-w-0"><div className="text-sm font-black truncate">{String(r.title || t("expensesArch.expenseFallback"))}</div><div className="text-[11px] font-bold text-content-secondary truncate">{r.category ? expenseCatLabelFor(r.category, t) : "—"} • {r.expense_date ? new Date(String(r.expense_date)).toLocaleDateString(locale) : "—"}</div></div>
                      </div>
                      <Badge variant={getStatusVariant(r.status) as never} className="shrink-0 rounded-full text-[10px]">{statusLabel(r.status)}</Badge>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="rounded-xl bg-sunken border p-3"><div className="text-[9px] font-black text-content-secondary uppercase">{t("expensesArch.detailAmount")}</div><div className="font-black tabular-nums">{formatCurrency(r.amount)}</div></div>
                      <div className="rounded-xl bg-sunken border p-3"><div className="text-[9px] font-black text-content-secondary uppercase">{t("expensesArch.payShort")}</div><div className="font-black text-xs">{methodLabel(r.payment_method)}</div></div>
                    </div>
                    <Button variant="outline" onClick={() => { setDetailItem(r); setOpenDetail(true); }} className="w-full h-9 rounded-xl text-xs font-black">{t("expensesArch.viewDetails")}</Button>
                  </PremiumCard>
                );
              })}
              {sortedItems.length === 0 && <div className="py-10 text-center font-bold text-content-secondary">{t("expensesArch.noResultsHint")}</div>}
            </div>

            {/* Phase 2: unified pagination — reads X-Total-Count header */}
            {total > 0 && (() => {
              const paginator = createPaginationState({
                page: filters.page,
                size: filters.limit,
                total,
              });
              return (
                <div className="border-t border-line bg-sunken/20 px-2 py-3 print:hidden">
                  <Pagination
                    paginator={paginator}
                    onPageChange={(p) => setFilters((prev) => ({ ...prev, page: p }))}
                    onSizeChange={(s) => setFilters((prev) => ({ ...prev, limit: s, page: 1 }))}
                    locale={lang}
                  />
                  <div className="flex items-center justify-center gap-2 px-3 pb-1 text-[10px] font-bold text-content-secondary">
                    <span>{t("expensesArch.pageOnly", { page: filters.page, total: totalPages })}</span>
                    <span>•</span>
                    <span>{t("expensesArch.opsCount", { count: total })}</span>
                  </div>
                </div>
              );
            })()}
          </>
        )}
      </Card>
        </>
      )}

      {/* Detail dialog */}
      <Dialog open={openDetail} onOpenChange={setOpenDetail}>
        <DialogContent className="max-w-lg rounded-[24px] border-0 p-0 overflow-hidden bg-raised shadow-[0_50px_100px_-20px_rgba(0,0,0,0.3)]">
          <div className="bg-gradient-to-br from-slate-900 to-slate-800 p-6 text-white relative overflow-hidden">
            <div className="absolute -left-10 -top-10 h-32 w-32 rounded-full bg-white/5" />
            <div className="relative flex items-center gap-3">
              <div className="h-12 w-12 rounded-2xl bg-white/10 flex items-center justify-center border border-white/10"><Package size={20} /></div>
              <div>
                <DialogTitle className="text-lg font-black text-white">{t("expensesArch.detailTitle")}</DialogTitle>
                <DialogDescription className="text-xs font-bold text-slate-300">{t("expensesArch.detailSubtitle")}</DialogDescription>
              </div>
              <div className="me-auto"><Badge variant={detailItem ? getStatusVariant(detailItem.status) as never : "secondary"} className="rounded-full bg-white/10 text-white border-white/10">{detailItem ? statusLabel(detailItem.status) : ""}</Badge></div>
            </div>
          </div>
          {detailItem ? (
            <div className="p-6 space-y-4 max-h-[65vh] overflow-y-auto">
              {/* Creator */}
              <div className="rounded-2xl border border-slate-200 bg-gradient-to-br from-slate-50 to-white p-4 flex items-center gap-3">
                <div className="h-10 w-10 rounded-xl bg-slate-900 text-white flex items-center justify-center font-black text-xs shrink-0">
                  {String(((detailItem.created_by as Record<string, unknown>)?.full_name as string) || ((detailItem.created_by_user as Record<string, unknown>)?.full_name as string) || (detailItem.recipient_name as string) || "?")[0]}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-black truncate">{String(((detailItem.created_by as Record<string, unknown>)?.full_name as string) || ((detailItem.created_by_user as Record<string, unknown>)?.full_name as string) || ((detailItem.created_by as Record<string, unknown>)?.username as string) || t("expensesArch.unknownPerson"))}</div>
                  <div className="flex items-center gap-2 mt-1">
                    <Badge className="h-5 rounded-full px-2 text-[9px] font-black border-0 bg-slate-900 text-white">{String(((detailItem.created_by as Record<string, unknown>)?.role || (detailItem.created_by_user as Record<string, unknown>)?.role || t("expensesArch.employeeFallback")))}</Badge>
                    <span className="text-[11px] font-bold text-content-secondary flex items-center gap-1"><Clock size={10} />{detailItem.created_at ? new Date(String(detailItem.created_at)).toLocaleDateString(locale) : "—"}</span>
                  </div>
                </div>
                <span className="text-[10px] font-black text-content-secondary">{t("expensesArch.detailCreator")}</span>
              </div>

              <div className="rounded-2xl bg-sunken border p-4 space-y-2">
                <div className="text-sm font-black">{String(detailItem.title || detailItem.name || t("expensesArch.expenseFallback"))}</div>
                <div className="text-xs font-bold text-content-secondary whitespace-pre-wrap leading-relaxed">{String(detailItem.description || t("expensesArch.detailDescription"))}</div>
                {detailItem.recipient_name ? <div className="text-xs font-black text-content mt-2">{t("expensesArch.detailRecipientLabel")} <span className="font-bold text-content-secondary">{String(detailItem.recipient_name)}</span></div> : null}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-2xl bg-sunken border p-4"><div className="text-[9px] font-black text-content-secondary uppercase">{t("expensesArch.detailDate")}</div><div className="text-sm font-black">{detailItem.expense_date ? new Date(String(detailItem.expense_date)).toLocaleDateString(locale) : detailItem.created_at ? new Date(String(detailItem.created_at)).toLocaleDateString(locale) : "—"}</div></div>
                <div className="rounded-2xl bg-sunken border p-4"><div className="text-[9px] font-black text-content-secondary uppercase">{t("expensesArch.detailAmount")}</div><div className="text-sm font-black tabular-nums">{formatCurrency(detailItem.amount)}</div></div>
                <div className="rounded-2xl bg-sunken border p-4"><div className="text-[9px] font-black text-content-secondary uppercase">{t("expensesArch.detailCategory")}</div><div className="text-sm font-black">{detailItem.category ? expenseCatLabelFor(detailItem.category, t) : "—"}</div></div>
                <div className="rounded-2xl bg-sunken border p-4"><div className="text-[9px] font-black text-content-secondary uppercase">{t("expensesArch.detailPayment")}</div><div className="text-sm font-black flex items-center gap-1"><CreditCard size={12} />{methodLabel(detailItem.payment_method)}</div></div>
              </div>

              {(detailItem.reference_type || detailItem.reference_id) ? (
                <div className="rounded-2xl border border-indigo-200 bg-indigo-50/50 p-4 space-y-2">
                  <div className="text-[10px] font-black text-indigo-700 uppercase flex items-center gap-2"><ArrowUpRight size={12} /> {t("expensesArch.detailLinked")}</div>
                  <div className="flex items-center gap-2">
                    <Badge className="bg-indigo-600 text-white rounded-full text-[10px] font-black">{String(detailItem.reference_type)}</Badge>
                    <span className="font-black text-sm">#{String(detailItem.reference_id)}</span>
                    <button onClick={() => {
                      const t = String(detailItem.reference_type);
                      if (t === "payroll") navigate("/owner/payroll");
                      else if (t === "invoice") navigate("/invoices");
                      else if (t === "product") navigate("/inventory");
                      else if (t === "booking") navigate("/bookings");
                    }} className="me-auto text-xs font-black text-indigo-600 hover:underline">{t("expensesArch.detailOpenReference")}</button>
                  </div>
                </div>
              ) : null}

              <div className="rounded-xl border bg-sunken/30 p-3 flex items-center gap-2">
                <Wallet size={14} className="text-content-secondary" />
                <span className="text-xs font-bold text-content-secondary">{t("expensesArch.detailLinkedTx")}</span>
                <span className="font-black text-xs">EXP-{String(detailItem.id)}</span>
                <button onClick={() => navigate("/owner/cashbox")} className="me-auto text-xs font-black text-primary hover:underline">{t("expensesArch.detailViewInCashbox")}</button>
              </div>

              {detailItem.internal_notes && String(detailItem.internal_notes).trim() ? (
                <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
                  <div className="text-[10px] font-black text-amber-700 uppercase flex items-center gap-1"><ShieldCheck size={12} /> {t("expensesArch.detailInternalNotes")}</div>
                  <p className="text-sm font-bold leading-relaxed text-amber-900 whitespace-pre-wrap mt-1">{String(detailItem.internal_notes)}</p>
                </div>
              ) : null}

              <div className="flex gap-2">
                <Button variant="outline" onClick={() => setOpenDetail(false)} className="flex-1 h-11 rounded-xl font-black">{t("expensesArch.detailClose")}</Button>
                <Link to="/expenses" className="flex-1"><Button className="w-full h-11 rounded-xl bg-slate-900 text-white font-black">{t("expensesArch.detailGoToExpenses")}</Button></Link>
              </div>
            </div>
          ) : (
            <div className="p-10 text-center font-bold text-content-secondary">{t("expensesArch.loading")}</div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="space-y-2"><label className="me-1 text-[11px] font-black uppercase tracking-widest text-content-secondary">{label}</label>{children}</div>;
}
