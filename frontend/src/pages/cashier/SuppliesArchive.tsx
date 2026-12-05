import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Archive,
  ChevronLeft,
  ChevronRight,
  Download,
  History,
  Package,
  RefreshCw,
  Printer,
  Loader2,
  Wallet,
  Receipt,
  Gift,
  ArrowRight,
  Plus,
} from "lucide-react";
import { toast } from "react-hot-toast";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import i18n from "@/i18n";
import { baseURL } from "@/services/api";
import exportService from "@/services/exportService";
import { useAuth } from "@/context/AuthContext";
import { formatDate } from "@/lib/core/utils";
import { EmptyState } from "@/components/shared/EmptyState";
import { PageShell } from "@/components/shared/PageShell";
import { PageHeader } from "@/components/shared/PremiumUI";
import { Button } from "@/components/ui/button";
import {
  LogDetailDialog,
  ArchiveHero,
  ArchiveFilters,
  ArchiveTable,
  StockAdjustDialog,
  printArchiveDocument,
  useInventoryArchiveData,
  type InventoryLog,
  type ArchiveTypeValue,
  type ArchivePreset,
} from "@/features/inventory-archive";

const PAGE_SIZE = 25;

const LINKS = [
  { labelKey: "inventoryArchive.goInventory", descKey: "inventoryArchive.goInventoryDesc", href: "/inventory", icon: Package },
  { labelKey: "inventoryArchive.goBundles", descKey: "inventoryArchive.goBundlesDesc", href: "/inventory/bundles", icon: Gift },
  { labelKey: "inventoryArchive.goExpenses", descKey: "inventoryArchive.goExpensesDesc", href: "/expenses", icon: Wallet },
  { labelKey: "inventoryArchive.goInvoices", descKey: "inventoryArchive.goInvoicesDesc", href: "/invoices", icon: Receipt },
] as const;

function presetRange(preset: Exclude<ArchivePreset, null>): { from: string; to: string } {
  const today = new Date();
  const toISO = (d: Date) => d.toISOString().slice(0, 10);
  if (preset === "today") return { from: toISO(today), to: toISO(today) };
  if (preset === "week") {
    const start = new Date(today);
    start.setDate(start.getDate() - 6);
    return { from: toISO(start), to: toISO(today) };
  }
  if (preset === "month") {
    const start = new Date(today.getFullYear(), today.getMonth(), 1);
    return { from: toISO(start), to: toISO(today) };
  }
  // "lastMonth" — a full previous month, day 1 through its last day.
  const start = new Date(today.getFullYear(), today.getMonth() - 1, 1);
  const end = new Date(today.getFullYear(), today.getMonth(), 0);
  return { from: toISO(start), to: toISO(end) };
}

export default function SuppliesArchive() {
  const { t } = useTranslation("owner");
  const navigate = useNavigate();
  const { user } = useAuth();
  const role = String(user?.role || "").toLowerCase();
  const isManagement = ["owner", "admin", "manager"].includes(role);

  const [searchTerm, setSearchTerm] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [filterType, setFilterType] = useState<ArchiveTypeValue>("all");
  // The archive opens on the CURRENT MONTH — the full year is no longer the
  // default; the owner asked for month-at-a-time, not an annual dump.
  const [fromDate, setFromDate] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1).toISOString().slice(0, 10);
  });
  const [toDate, setToDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [preset, setPreset] = useState<ArchivePreset>("month");
  const [page, setPage] = useState(1);
  const [selectedLog, setSelectedLog] = useState<InventoryLog | null>(null);
  const [isDetailOpen, setIsDetailOpen] = useState(false);
  const [isAdjustOpen, setIsAdjustOpen] = useState(false);
  const [exporting, setExporting] = useState(false);

  const staticBaseUrl = baseURL.replace("/api/v1", "");

  useEffect(() => {
    const id = setTimeout(() => setDebouncedSearch(searchTerm.trim()), 350);
    return () => clearTimeout(id);
  }, [searchTerm]);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, filterType, fromDate, toDate]);

  const {
    logs,
    summary,
    total,
    totalPages,
    loading,
    activity,
    activityLoading,
    refresh,
    fetchAllLogs,
  } = useInventoryArchiveData({
    searchTerm: debouncedSearch,
    filterType,
    fromDate,
    toDate,
    page,
  });

  const adjusts = Math.max(0, summary.total - summary.adds - summary.removes);

  const applyPreset = useCallback((next: Exclude<ArchivePreset, null>) => {
    setPreset(next);
    const { from, to } = presetRange(next);
    setFromDate(from);
    setToDate(to);
  }, []);

  const clearFilters = useCallback(() => {
    setSearchTerm("");
    setDebouncedSearch("");
    setFilterType("all");
    setFromDate("");
    setToDate("");
    setPreset(null);
    setPage(1);
  }, []);

  const hasFilters = !!(
    searchTerm ||
    filterType !== "all" ||
    fromDate ||
    toDate
  );

  const rangeLabel = useMemo(() => {
    if (filterType !== "all") {
      const typeLabel =
        filterType === "add"
          ? t("inventoryArchive.add")
          : filterType === "remove"
            ? t("inventoryArchive.remove")
            : t("inventoryArchive.adjust");
      return `${typeLabel}${fromDate && toDate ? ` · ${formatDate(fromDate)} → ${formatDate(toDate)}` : ""}`;
    }
    if (fromDate && toDate) {
      return t("inventoryArchive.heroRangeFromTo", {
        from: formatDate(fromDate),
        to: formatDate(toDate),
      });
    }
    if (fromDate) return `${t("inventoryArchive.fromDate")}: ${formatDate(fromDate)}`;
    if (toDate) return `${t("inventoryArchive.toDate")}: ${formatDate(toDate)}`;
    return t("inventoryArchive.heroRangeAll");
  }, [filterType, fromDate, toDate, t]);

  const exportCsv = async () => {
    setExporting(true);
    try {
      await exportService.downloadCsv(
        "/exports/inventory-logs/csv",
        "inventory_logs",
        {
          type: filterType !== "all" ? filterType : undefined,
          q: debouncedSearch || undefined,
          from_date: fromDate || undefined,
          to_date: toDate || undefined,
        },
      );
    } finally {
      setExporting(false);
    }
  };

  const handlePrint = async () => {
    try {
      // Same scope as the CSV export: the whole filtered set, fetched on
      // demand — the screen itself only holds the current page.
      const rows = await fetchAllLogs();
      printArchiveDocument({
        logs: rows,
        summary,
        filterLabel: rangeLabel,
        locale: i18n.language,
        direction: document.documentElement.dir === "rtl" ? "rtl" : "ltr",
        labels: {
          title: t("inventoryArchive.printTitle"),
          issuedMeta: (date, filter) =>
            t("inventoryArchive.printMeta", { date, filter }),
          filterAll: t("inventoryArchive.allTypes"),
          movementNo: (id: number) => t("inventoryArchive.movementNo", { id }),
          colMovement: t("inventoryArchive.colMovement"),
          colDate: t("inventoryArchive.colDate"),
          colType: t("inventoryArchive.type"),
          colProduct: t("inventoryArchive.colProduct"),
          colChange: t("inventoryArchive.colChange"),
          colBalance: t("inventoryArchive.colBalance"),
          colUser: t("inventoryArchive.colUser"),
          colNote: t("inventoryArchive.notes"),
          net: t("inventoryArchive.statNet"),
          adds: t("inventoryArchive.statAdds"),
          removes: t("inventoryArchive.statRemoves"),
          adjusts: t("inventoryArchive.statAdjusts"),
          totals: t("inventoryArchive.printTotals"),
          signatureName: t("inventoryArchive.printSignatureName"),
          signatureLine: t("inventoryArchive.printSignatureLine"),
          system: t("inventoryArchive.creatorSystem"),
          user: (id: number) => t("inventoryArchive.creatorUser", { id }),
          typeAdd: t("inventoryArchive.add"),
          typeRemove: t("inventoryArchive.remove"),
          typeAdjust: t("inventoryArchive.adjust"),
        },
      });
    } catch {
      toast.error(t("inventoryArchive.loadError"));
    }
  };

  const productFor = useCallback((log: InventoryLog) => ({
    id: log.product_id,
    name: log.product_name || undefined,
    category: log.product_category || undefined,
    unit: log.product_unit || undefined,
  }), []);

  const openDetail = useCallback((log: InventoryLog) => {
    setSelectedLog(log);
    setIsDetailOpen(true);
  }, []);

  return (
    <PageShell className="gap-4 sm:gap-5">
      <PageHeader
        title={t("inventoryArchive.title")}
        subtitle={t("inventoryArchive.subtitle")}
        badge={t("inventoryArchive.badge")}
        icon={History}
        className="mb-0"
        actions={
          <div className="flex w-full flex-wrap gap-2 sm:w-auto">
            <Button
              variant="ghost"
              size="sm"
              className="h-10 rounded-xl border border-line bg-raised px-3 text-xs"
              onClick={() => navigate("/inventory")}
              title={t("inventoryArchive.backToInventory")}
              aria-label={t("inventoryArchive.backToInventory")}
            >
              <ArrowRight size={14} className="me-1.5" />
              <span className="hidden md:inline">{t("inventoryArchive.backToInventory")}</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-10 flex-1 rounded-xl gap-2 px-3 text-xs sm:flex-none"
              onClick={() => void refresh()}
              title={t("inventoryArchive.refresh")}
              aria-label={t("inventoryArchive.refresh")}
            >
              <RefreshCw size={14} />
              <span className="hidden md:inline">{t("inventoryArchive.refresh")}</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-10 flex-1 rounded-xl gap-2 px-3 text-xs sm:flex-none"
              onClick={() => void handlePrint()}
              title={t("inventoryArchive.print")}
              aria-label={t("inventoryArchive.print")}
            >
              <Printer size={14} />
              <span className="hidden md:inline">{t("inventoryArchive.print")}</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-10 flex-1 rounded-xl gap-2 px-3 text-xs sm:flex-none"
              onClick={() => void exportCsv()}
              disabled={exporting}
              title={t("inventoryArchive.exportCsv")}
              aria-label={t("inventoryArchive.exportCsv")}
            >
              {exporting ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <Download size={14} />
              )}
              <span className="hidden md:inline">{t("inventoryArchive.exportCsv")}</span>
            </Button>
            {isManagement && (
              <Button
                variant="primary"
                size="sm"
                className="h-10 flex-[2] rounded-xl px-4 text-xs sm:flex-none"
                onClick={() => setIsAdjustOpen(true)}
                title={t("inventoryArchive.addAdjustment")}
                aria-label={t("inventoryArchive.addAdjustment")}
              >
                <Plus size={14} className="me-1.5" />
                {t("inventoryArchive.addAdjustment")}
              </Button>
            )}
          </div>
        }
      />

      <ArchiveHero
        summary={summary}
        activity={activity}
        activityLoading={activityLoading}
        rangeLabel={rangeLabel}
        loading={loading}
      />

      <ArchiveFilters
        filterType={filterType}
        onTypeChange={(value) => setFilterType(value)}
        counts={{ all: summary.total, add: summary.adds, remove: summary.removes, adjust: adjusts }}
        searchTerm={searchTerm}
        onSearchChange={setSearchTerm}
        fromDate={fromDate}
        toDate={toDate}
        onFromDate={(value) => { setFromDate(value); setPreset(null); }}
        onToDate={(value) => { setToDate(value); setPreset(null); }}
        preset={preset}
        onPreset={applyPreset}
        onClear={clearFilters}
        hasFilters={hasFilters}
      />

      <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-content-secondary">
        <span>{t("inventoryArchive.resultsCount", { count: total })}</span>
        {totalPages > 1 && (
          <span>{t("inventoryArchive.showingPage", { page, pages: totalPages })}</span>
        )}
      </div>

      {loading && logs.length === 0 ? (
        <div className="flex min-h-[220px] items-center justify-center gap-2 rounded-3xl border border-line bg-raised text-sm font-bold text-content-secondary">
          <Loader2 className="animate-spin" size={17} />
          {t("inventoryArchive.loading")}
        </div>
      ) : logs.length === 0 ? (
        <div className="rounded-3xl border border-line bg-raised p-2 shadow-soft sm:p-4">
          <EmptyState
            variant="section"
            title={t("inventoryArchive.emptyTitle")}
            message={t("inventoryArchive.emptyMessage")}
            icon={Archive}
            action={
              hasFilters ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="rounded-xl"
                  onClick={clearFilters}
                >
                  {t("inventoryArchive.resetFilters")}
                </Button>
              ) : undefined
            }
          />
        </div>
      ) : (
        <ArchiveTable logs={logs} onOpen={openDetail} />
      )}

      {totalPages > 1 && (
        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
          <Button
            variant="outline"
            size="sm"
            className="h-10 rounded-xl px-4"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            aria-label={t("common.back", { defaultValue: "السابق" })}
          >
            <ChevronRight size={15} />
          </Button>
          <span className="px-2 text-sm font-bold text-content-secondary tabular-nums">
            {t("inventoryArchive.showingPage", { page, pages: totalPages })}
          </span>
          <Button
            variant="outline"
            size="sm"
            className="h-10 rounded-xl px-4"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            aria-label={t("common.next", { defaultValue: "التالي" })}
          >
            <ChevronLeft size={15} />
          </Button>
        </div>
      )}

      <div>
        <p className="mb-2 text-[10px] font-black uppercase tracking-[0.18em] text-content-secondary">
          {t("inventoryArchive.systemTitle")}
        </p>
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
          {LINKS.map(({ labelKey, descKey, href, icon: Icon }) => (
            <button
              key={href}
              type="button"
              onClick={() => navigate(href)}
              className="rounded-2xl border border-line bg-raised p-3.5 text-start transition-all hover:border-accent/30 hover:shadow-soft"
            >
              <div className="flex items-center gap-2 text-sm font-black text-content">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-accent/10 text-accent">
                  <Icon size={14} />
                </span>
                {t(labelKey)}
              </div>
              <div className="mt-1.5 text-[10px] font-medium leading-snug text-content-secondary">
                {t(descKey)}
              </div>
            </button>
          ))}
        </div>
      </div>

      <StockAdjustDialog
        open={isAdjustOpen}
        onOpenChange={setIsAdjustOpen}
        onAdjusted={() => void refresh()}
      />
      <LogDetailDialog
        open={isDetailOpen}
        onOpenChange={setIsDetailOpen}
        log={selectedLog}
        product={selectedLog ? productFor(selectedLog) : undefined}
        staticBaseUrl={staticBaseUrl}
        onGoInventory={() => {
          setIsDetailOpen(false);
          navigate("/inventory");
        }}
      />
    </PageShell>
  );
}
