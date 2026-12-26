import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Archive,
  Download,
  History,
  RefreshCw,
  Printer,
  Loader2,
  MoreHorizontal,
  Plus,
} from "lucide-react";
import { toast } from "react-hot-toast";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import i18n from "@/i18n";
import api, { baseURL } from "@/services/api";
import { printA4Document } from "@/lib/print/a4";
import exportService from "@/services/exportService";
import { useAuth } from "@/context/AuthContext";
import { formatDate } from "@/lib/core/utils";
import { InventorySubNav } from "@/features/inventory";
import { salonDayKey } from "@/lib/format/salonTime";
import { EmptyState } from "@/components/shared/EmptyState";
import { PageShell } from "@/components/shared/PageShell";
import { PageHeader } from "@/components/shared/PremiumUI";
import { Pagination, createPaginationState } from "@/components/shared/Pagination";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  LogDetailDialog,
  ArchiveHero,
  ArchiveFilters,
  ArchiveTable,
  StockAdjustDialog,
  presetRange,
  useInventoryArchiveData,
  type InventoryLog,
  type ArchiveTypeValue,
  type ArchivePreset,
} from "@/features/inventory-archive";

const PAGE_SIZE = 25;

const ARCHIVE_TYPES = ["all", "add", "remove", "adjust"] as const;
const ARCHIVE_PRESETS = ["today", "week", "month", "lastMonth"] as const;

export default function SuppliesArchive() {
  const { t } = useTranslation("owner");
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuth();
  const role = String(user?.role || "").toLowerCase();
  const isManagement = ["owner", "admin", "manager"].includes(role);

  const [searchTerm, setSearchTerm] = useState(() => searchParams.get("q") ?? "");
  const [debouncedSearch, setDebouncedSearch] = useState(() => searchParams.get("q") ?? "");
  const [filterType, setFilterType] = useState<ArchiveTypeValue>(() => {
    const type = searchParams.get("type") ?? "all";
    return (ARCHIVE_TYPES as readonly string[]).includes(type)
      ? (type as ArchiveTypeValue)
      : "all";
  });
  // The archive opens on the CURRENT MONTH in salon time. salonDayKey (not
  // toISOString) matters: UTC slicing starts the month a day early in Cairo.
  const [fromDate, setFromDate] = useState(() => {
    const fromParam = searchParams.get("from");
    if (fromParam) return fromParam;
    const today = salonDayKey(new Date());
    return today ? `${today.slice(0, 7)}-01` : "";
  });
  const [toDate, setToDate] = useState(
    () => searchParams.get("to") ?? salonDayKey(new Date()),
  );
  const [preset, setPreset] = useState<ArchivePreset>(() => {
    const presetParam = searchParams.get("preset");
    if (presetParam && (ARCHIVE_PRESETS as readonly string[]).includes(presetParam)) {
      return presetParam as ArchivePreset;
    }
    return searchParams.has("from") || searchParams.has("to") ? null : "month";
  });
  const [page, setPage] = useState(() => {
    const parsed = Number(searchParams.get("page") ?? 1);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : 1;
  });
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

  // Filters and page live in the URL so a refresh, shared link, or Back
  // button restores the exact audit view instead of resetting to this month.
  useEffect(() => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        const sync = (key: string, value: string) => {
          if (value) next.set(key, value);
          else next.delete(key);
        };
        sync("q", searchTerm.trim());
        sync("type", filterType === "all" ? "" : filterType);
        sync("from", fromDate);
        sync("to", toDate);
        sync("preset", preset ?? "");
        sync("page", page > 1 ? String(page) : "");
        return next;
      },
      { replace: true },
    );
  }, [searchTerm, filterType, fromDate, toDate, preset, page, setSearchParams]);

  const {
    logs,
    summary,
    total,
    totalPages,
    loading,
    error,
    activity,
    activityLoading,
    refresh,
  } = useInventoryArchiveData({
    searchTerm: debouncedSearch,
    filterType,
    fromDate,
    toDate,
    page,
  });

  const adjusts =
    summary.adjusts ??
    Math.max(0, summary.total - summary.adds - summary.removes);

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
      // Server-generated streamed HTML for the whole filtered set — the
      // screen holds one page; the document is built row-by-row on the
      // server with no client-side row cap.
      const res = await api.get<string>("/exports/inventory-logs-print", {
        params: {
          type: filterType !== "all" ? filterType : undefined,
          q: debouncedSearch || undefined,
          from_date: fromDate || undefined,
          to_date: toDate || undefined,
          lang: i18n.language,
          dir: document.documentElement.dir === "rtl" ? "rtl" : "ltr",
          filter: rangeLabel,
        },
        responseType: "text",
      });
      printA4Document(String(res.data));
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
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-10 rounded-xl px-3 text-xs"
                  aria-label={t("inventory.moreActions")}
                  title={t("inventory.moreActions")}
                >
                  {exporting ? (
                    <Loader2 size={15} className="animate-spin" aria-hidden />
                  ) : (
                    <MoreHorizontal size={16} aria-hidden />
                  )}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-52 rounded-2xl p-1.5">
                <DropdownMenuItem
                  className="min-h-11 rounded-xl px-3 text-sm font-bold"
                  onSelect={() => void handlePrint()}
                >
                  <Printer size={16} className="me-2" aria-hidden />
                  {t("inventoryArchive.print")}
                </DropdownMenuItem>
                <DropdownMenuItem
                  className="min-h-11 rounded-xl px-3 text-sm font-bold"
                  disabled={exporting}
                  onSelect={() => void exportCsv()}
                >
                  <Download size={16} className="me-2" aria-hidden />
                  {t("inventoryArchive.exportCsv")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            {isManagement && (
              <Button
                variant="primary"
                size="sm"
                data-testid="archive-adjust"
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
      <InventorySubNav />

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
      ) : error && logs.length === 0 ? (
        <div className="rounded-3xl border border-danger-line bg-danger-bg p-2 shadow-soft sm:p-4">
          <EmptyState
            variant="section"
            title={t("inventoryArchive.loadError")}
            message={t("inventoryArchive.loadError")}
            icon={AlertCircle}
            action={
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="rounded-xl"
                onClick={() => void refresh()}
              >
                <RefreshCw size={14} className="me-1.5" aria-hidden />
                {t("inventoryArchive.refresh")}
              </Button>
            }
          />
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
        <div className="rounded-xl border border-line bg-raised px-2 py-2">
          <Pagination
            paginator={createPaginationState({ page, size: PAGE_SIZE, total })}
            onPageChange={setPage}
            showSizeChanger={false}
            locale={i18n.language.startsWith("ar") ? "ar" : "en"}
          />
        </div>
      )}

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
