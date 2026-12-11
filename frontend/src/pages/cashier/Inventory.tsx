import {
  AlertCircle,
  Archive,
  ChevronLeft,
  ChevronRight,
  Database,
  FileDown,
  LayoutGrid,
  List,
  MoreHorizontal,
  Plus,
  Printer,
  RefreshCw,
  RotateCw,
  ScanBarcode,
  Search,
  ShoppingCart,
  X,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "react-hot-toast";
import { Button } from "@/components/ui/button";
import { PageShell } from "@/components/shared/PageShell";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { EmptyState } from "@/components/shared/EmptyState";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/core/utils";
import { useSearchParams } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import api, { baseURL } from "@/services/api";
import { normalizeListResponse } from "@/services/apiAdapter";
import { useTranslation } from "react-i18next";
import i18n from "@/i18n";
import {
  getUnitMeta,
  useInventoryData,
  useInventoryForm,
  useInventoryInsights,
  printPurchaseOrderDocument,
  computeReorderSuggestion,
  countOption,
  formatCount,
  isLowStock,
  NATIVE_SELECT_CLASS,
  InventoryCardSkeleton,
  InventoryTableSkeleton,
  ProductFormModal,
  StockSupplyModal,
  HistoryModal,
  ProductDetailsModal,
  InventoryHero,
  InventorySubNav,
  InsightsPanel,
  CategoryChips,
  InventoryCard,
  InventoryTable,
  BulkActionBar,
} from "@/features/inventory";
import type { InventoryProduct } from "@/features/inventory";
import { PageHeader } from "@/components/shared/PremiumUI";
import { printA4Document } from "@/lib/print/a4";

type ViewMode = "cards" | "table";

const SORT_OPTIONS = ["", "name", "-name", "-quantity", "quantity"] as const;

/** Shared interactive-chrome vocabulary for this page (AA focus rings). */
const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50";

export default function Inventory() {
  const { t } = useTranslation("owner");
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuth();
  const role = String(user?.role || "").toLowerCase();
  const isManagement = ["owner", "admin", "manager"].includes(role);

  const [activeTab, setActiveTab] = useState<"active" | "archived">(() =>
    searchParams.get("tab") === "archived" ? "archived" : "active",
  );
  const [searchTerm, setSearchTerm] = useState(() => searchParams.get("q") ?? "");
  const [showLowStockOnly, setShowLowStockOnly] = useState(
    () => searchParams.get("low") === "1",
  );
  const [sort, setSort] = useState<string>(() => searchParams.get("sort") ?? "");
  const [category, setCategory] = useState<string>(() => searchParams.get("category") ?? "");

  // Filters live in the URL so a refresh, a shared link, or the back button
  // lands on the same shelf view instead of resetting to "all products".
  useEffect(() => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        const sync = (key: string, value: string) => {
          if (value) next.set(key, value);
          else next.delete(key);
        };
        sync("q", searchTerm.trim());
        sync("tab", activeTab === "archived" ? "archived" : "");
        sync("category", category);
        sync("sort", sort);
        sync("low", showLowStockOnly ? "1" : "");
        return next;
      },
      { replace: true },
    );
  }, [searchTerm, activeTab, category, sort, showLowStockOnly, setSearchParams]);

  const [view, setView] = useState<ViewMode>(() => {
    try {
      const stored = localStorage.getItem("inventory:view");
      if (stored === "cards" || stored === "table") return stored;
    } catch {
      // Fall through to the width-based default below.
    }
    // Dense table on wide screens; stacked cards where a table would force
    // horizontal scrolling. An explicit user choice always wins.
    return typeof window !== "undefined" && window.innerWidth < 1024
      ? "cards"
      : "table";
  });
  const [selection, setSelection] = useState<Set<number>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [scanCode, setScanCode] = useState("");
  // The upload and details modals still carry the legacy static-base-url prop.
  const staticBaseUrl = baseURL.replace("/api/v1", "");

  const { insights, loading: insightsLoading, refresh: refreshInsights } =
    useInventoryInsights(60, 4);

  const {
    loading,
    loadError,
    stats,
    summaryReady,
    filteredProducts,
    categoryAggregates,
    needsSupplyCount,
    searchedTotal,
    uniqueCategories,
    handleExport,
    fetchAllFilteredMeta,
    fetchData,
    page,
    setPage,
    total,
    totalPages,
  } = useInventoryData(searchTerm, activeTab, showLowStockOnly, sort, category);

  /** Refresh everything the screen shows: the list, the KPIs and the insights. */
  const refreshAll = useCallback(async () => {
    await Promise.all([fetchData(), refreshInsights()]);
  }, [fetchData, refreshInsights]);

  const form = useInventoryForm({
    fetchProducts: refreshAll,
    isManagement,
  });

  const {
    saving,
    isModalOpen,
    setIsModalOpen,
    isStockModalOpen,
    setIsStockModalOpen,
    isHistoryModalOpen,
    setIsHistoryModalOpen,
    editingProduct,
    formData,
    setFormData,
    stockFormData,
    setStockFormData,
    historyLogs,
    historyTotal,
    historyLoading,
    uploading,
    imagePreview,
    setImagePreview,
    viewProduct,
    isViewOpen,
    setIsViewOpen,
    showPriceAlert,
    newSellPrice,
    setNewSellPrice,
    selectedUnit,
    stockUnit,
    fileInputRef,
    openCreate,
    openEdit,
    openStockModal,
    openView,
    openHistory,
    handleImageUpload,
    handleSave,
    handleAddStock,
    handleUpdateSellPrice,
  } = form;

  const datalistCategories = uniqueCategories;

  // The selection is tied to the current page/filters; keeping it across a
  // filter change is how a bulk action lands on the wrong rows.
  useEffect(() => {
    setSelection(new Set());
  }, [activeTab, searchTerm, showLowStockOnly, sort, category, page]);

  const setViewAndPersist = useCallback((next: ViewMode) => {
    setView(next);
    try {
      localStorage.setItem("inventory:view", next);
    } catch {
      /* private mode -- the choice just does not persist */
    }
  }, []);

  const toggleOne = useCallback((id: number) => {
    setSelection((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const toggleAllOnPage = useCallback(
    (checked: boolean) => {
      setSelection((prev) => {
        const next = new Set(prev);
        for (const product of filteredProducts) {
          const id = Number(product.id);
          if (checked) next.add(id);
          else next.delete(id);
        }
        return next;
      });
    },
    [filteredProducts],
  );

  /**
   * Archive or restore the selected rows in one server transaction.
   *
   * The endpoint is management-only -- the server answers 403 for anyone
   * below that -- so the button is disabled for those roles. One bulk
   * request replaces the old per-row loop, which could fail halfway and
   * leave a silent mix of archived and active rows behind a toast.
   */
  const handleBulkArchiveOrRestore = useCallback(async () => {
    if (selection.size === 0 || bulkBusy) return;
    if (!isManagement) {
      toast.error(t("inventory.bulkArchiveOwnerOnly"));
      return;
    }
    setBulkBusy(true);
    try {
      const selectedRows = filteredProducts.filter((p) =>
        selection.has(Number(p.id)),
      );
      const versions =
        selectedRows.length === selection.size &&
        selectedRows.every((p) => p.version != null)
          ? Object.fromEntries(selectedRows.map((p) => [p.id, p.version]))
          : undefined;
      const res = await api.post("/products/bulk-toggle-archive", {
        ids: [...selection],
        archived: activeTab !== "archived",
        versions,
      });
      const done = Number(res.data?.updated ?? selection.size);
      toast.success(
        t(
          activeTab === "archived"
            ? "inventory.bulkRestoreDone"
            : "inventory.bulkArchiveDone",
          { count: done },
        ),
      );
    } catch (error) {
      const detail = (error as { response?: { data?: { detail?: unknown } } })
        ?.response?.data?.detail;
      toast.error(
        typeof detail === "string"
          ? detail
          : t("inventory.bulkArchiveFailed", { count: selection.size, done: 0 }),
      );
    } finally {
      setBulkBusy(false);
      setSelection(new Set());
    }
    await refreshAll();
  }, [selection, bulkBusy, activeTab, t, refreshAll, isManagement, filteredProducts]);

  /**
   * The reorder list, copied to the clipboard.
   *
   * Built from the rows the screen shows -- the same rows the "needs supply"
   * counter is counted from -- so the list the owner pastes into an order is
   * the list they can see, not a second, differently scoped set.
   */
  const handleCopyPurchaseList = useCallback(async () => {
    const suggestions = filteredProducts
      .filter((row) => selection.has(Number(row.id)))
      .filter(
        (row) =>
          !row.is_archived &&
          isLowStock(
            Number(row.quantity || 0),
            Number(row.min_quantity_alert || 0),
          ),
      )
      .map((row) => ({
        id: Number(row.id),
        name: String(row.name || ""),
        suggested: computeReorderSuggestion(
          Number(row.quantity || 0),
          Number(row.min_quantity_alert || 0),
        ),
        unit: row.unit,
      }));
    if (suggestions.length === 0) {
      toast.error(t("inventory.purchaseNothing"));
      return;
    }
    const lines = suggestions.map(
      (row) =>
        `${row.name}: +${formatCount(row.suggested, 0)} ${getUnitMeta(row.unit ?? "g").shortLabel}`,
    );
    const text = [t("inventory.purchaseCopyTitle"), ...lines].join("\n");
    try {
      await navigator.clipboard.writeText(text);
      toast.success(t("inventory.purchaseCopied"));
    } catch {
      toast.error(t("inventory.purchaseCopyFailed"));
    }
  }, [filteredProducts, selection, t]);

  /**
   * Barcode wedge in: a scanner types the code and presses Enter, landing
   * here. Resolve by exact SKU (search is a contains-match, so a lone hit
   * is accepted too) and open the supply dialog for that item.
   */
  const handleScan = useCallback(
    async (code: string) => {
      const trimmed = code.trim();
      if (!trimmed) return;
      try {
        const res = await api.get("/products", { params: { q: trimmed, limit: 20 } });
        const items = normalizeListResponse<InventoryProduct>(res).items;
        const exact = items.find(
          (item) => String(item?.sku || "").toLowerCase() === trimmed.toLowerCase(),
        );
        const target = exact ?? (items.length === 1 ? items[0] : null);
        if (!target) {
          toast.error(t("inventory.scanNotFound"));
          return;
        }
        openStockModal(target);
      } catch {
        toast.error(t("inventory.scanFailed"));
      } finally {
        setScanCode("");
      }
    },
    [openStockModal, t],
  );

  /**
   * The reorder sheet: every short item in the current filtered view with
   * its suggested quantity, printed for the supplier run. Fetches the whole
   * filtered set on demand (like Print), then keeps only low/out rows.
   */
  const handlePrintPurchaseOrder = useCallback(async () => {
    try {
      const [allMeta, consumptionRes] = await Promise.all([
        fetchAllFilteredMeta(),
        api
          .get("/products/consumption", { params: { days: 30 } })
          .catch(() => null),
      ]);
      const all = allMeta.rows;
      if (allMeta.truncated) {
        toast(
          t("inventory.printTruncated", {
            shown: allMeta.rows.length,
            total: allMeta.total,
          }),
        );
      }
      // Real consumption rate floors the suggestion: a product moving 2
      // units/day needs ~28 for two weeks, whatever its alert threshold.
      const consumedByProduct = new Map<number, number>(
        ((consumptionRes?.data?.items ?? []) as Array<{
          product_id: number;
          consumed: number;
        }>).map((row) => [Number(row.product_id), Number(row.consumed || 0)]),
      );
      const rows = all
        .filter(
          (row) =>
            !row.is_archived &&
            isLowStock(Number(row.quantity || 0), Number(row.min_quantity_alert || 0)),
        )
        .map((row) => {
          const quantity = Number(row.quantity || 0);
          const threshold = Number(row.min_quantity_alert || 0);
          const dailyRate = (consumedByProduct.get(Number(row.id)) ?? 0) / 30;
          const suggested = Math.max(
            computeReorderSuggestion(quantity, threshold),
            Math.ceil(dailyRate * 14),
          );
          return {
            name: String(row.name || ""),
            sku: row.sku ?? "",
            companyName: row.company_name ?? "",
            quantity,
            minQuantityAlert: threshold,
            suggested,
            unitLabel: getUnitMeta(row.unit ?? "g").shortLabel,
            status: (quantity <= 0 ? "out" : "low") as "out" | "low",
          };
        });
      if (rows.length === 0) {
        toast.error(t("inventory.purchaseNothing"));
        return;
      }
      const filterParts = [
        searchTerm.trim(),
        category || t("inventory.categoryAll"),
        showLowStockOnly ? t("inventory.showLowStockOnly") : "",
        activeTab === "archived" ? t("inventory.archivedTab") : "",
      ].filter(Boolean);
      if (allMeta.truncated) {
        filterParts.push(
          t("inventory.printTruncated", {
            shown: allMeta.rows.length,
            total: allMeta.total,
          }),
        );
      }
      printPurchaseOrderDocument({
        rows,
        filterLabel: filterParts.join(" · "),
        locale: i18n.language,
        direction: document.documentElement.dir === "rtl" ? "rtl" : "ltr",
        labels: {
          title: t("inventory.poTitle"),
          issuedMeta: (date, filter) => t("inventory.printMeta", { date, filter }),
          filterAll: t("inventory.categoryAll"),
          colName: t("inventory.colName"),
          colSku: t("inventory.modal.skuLabel"),
          colSupplier: t("inventory.poColSupplier"),
          colStock: t("inventory.colStock"),
          colSuggested: t("inventory.poColSuggested"),
          colStatus: t("inventory.printColStatus"),
          totals: t("inventory.totalItems"),
          signatureName: t("inventory.printSignatureName"),
          signatureLine: t("inventory.printSignatureLine"),
          statusLow: t("inventory.low"),
          statusOut: t("inventory.statusOut"),
        },
      });
    } catch {
      toast.error(t("inventory.printFailed"));
    }
  }, [fetchAllFilteredMeta, searchTerm, category, showLowStockOnly, activeTab, t]);

  const clearFilters = useCallback(() => {
    setSearchTerm("");
    setCategory("");
    setShowLowStockOnly(false);
    setSort("");
  }, []);

  const hasFilters = !!(
    searchTerm ||
    category ||
    showLowStockOnly ||
    sort
  );

  /**
   * The ledger on paper.
   *
   * The document is built from the rows the screen shows (the whole filtered
   * set, not just the visible page) and printed from a hidden iframe -- the
   * pattern the attendance / archive / expenses pages use. Printing the live
   * page instead would print the whole application chrome.
   */
  const handlePrint = useCallback(async () => {
    try {
      // The whole filtered set, generated server-side as streamed HTML:
      // the screen holds one server page, the document streams every row
      // the filters match with no client-side cap.
      if (total === 0) {
        toast.error(t("inventory.noResults"));
        return;
      }
      const filterParts = [
        searchTerm.trim(),
        category || t("inventory.categoryAll"),
        showLowStockOnly ? t("inventory.showLowStockOnly") : "",
        activeTab === "archived" ? t("inventory.archivedTab") : "",
      ].filter(Boolean);
      const res = await api.get<string>("/exports/inventory-print", {
        params: {
          q: searchTerm.trim() || undefined,
          category: category || undefined,
          is_archived: activeTab === "archived",
          low_stock: showLowStockOnly || undefined,
          lang: i18n.language,
          dir: document.documentElement.dir === "rtl" ? "rtl" : "ltr",
          filter: filterParts.join(" · "),
        },
        responseType: "text",
      });
      printA4Document(String(res.data));
    } catch {
      toast.error(t("inventory.printFailed"));
    }
  }, [total, searchTerm, category, showLowStockOnly, activeTab, t]);

  /**
   * One primary action in the header. Refresh stays visible; print, export
   * and the purchase order live in the overflow menu, and bundles/archive
   * navigation lives in InventorySubNav below the header.
   */
  const headerActions = (
    <div className="flex w-full flex-wrap justify-end gap-2 sm:w-auto">
      <Button
        variant="outline"
        size="sm"
        className={cn("h-11 gap-2 rounded-2xl px-4 text-sm", FOCUS_RING)}
        onClick={() => void refreshAll()}
        title={t("inventory.refresh")}
        aria-label={t("inventory.refresh")}
      >
        <RefreshCw size={15} aria-hidden />
        <span className="hidden md:inline">{t("inventory.refresh")}</span>
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="outline"
            size="sm"
            className={cn("h-11 gap-2 rounded-2xl px-3 text-sm", FOCUS_RING)}
            aria-label={t("inventory.moreActions")}
            title={t("inventory.moreActions")}
          >
            <MoreHorizontal size={17} aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-52 rounded-2xl p-1.5">
          <DropdownMenuItem
            className="min-h-11 rounded-xl px-3 text-sm font-bold"
            onSelect={() => void handlePrint()}
          >
            <Printer size={16} className="me-2" aria-hidden />
            {t("inventory.print")}
          </DropdownMenuItem>
          <DropdownMenuItem
            className="min-h-11 rounded-xl px-3 text-sm font-bold"
            onSelect={() => handleExport("excel")}
          >
            <FileDown size={16} className="me-2" aria-hidden />
            {t("inventory.export")}
          </DropdownMenuItem>
          <DropdownMenuItem
            className="min-h-11 rounded-xl px-3 text-sm font-bold"
            onSelect={() => void handlePrintPurchaseOrder()}
          >
            <ShoppingCart size={16} className="me-2" aria-hidden />
            {t("inventory.purchaseOrder")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Button
        variant="primary"
        size="sm"
        className={cn("h-11 rounded-2xl px-5 text-sm", FOCUS_RING)}
        onClick={openCreate}
      >
        <Plus size={15} className="me-1.5" aria-hidden />
        {t("inventory.addProduct")}
      </Button>
    </div>
  );

  if (loading && filteredProducts.length === 0) {
    return (
      <PageShell className="gap-5">
        <PageHeader
          title={t("inventory.title")}
          subtitle={t("inventory.subtitle")}
          badge={t("inventory.badge")}
          icon={Database}
          className="mb-0"
          actions={headerActions}
        />
        <InventorySubNav />
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 2xl:grid-cols-3">
          {Array.from({ length: 8 }, (_, i) => (
            <InventoryCardSkeleton key={i} />
          ))}
        </div>
        <InventoryTableSkeleton className="mt-2" rows={6} />
      </PageShell>
    );
  }

  return (
    <PageShell className="gap-5">
      <PageHeader
        title={t("inventory.title")}
        subtitle={t("inventory.subtitle")}
        badge={t("inventory.badge")}
        icon={Database}
        className="mb-0"
        actions={headerActions}
      />
      <InventorySubNav />

      {/* Hero: the money on the shelf + the analytics behind it */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="lg:col-span-8">
          <InventoryHero
            value={stats.value}
            cost={stats.cost}
            totals={insights?.totals ?? null}
            loading={!summaryReady}
            lowStock={needsSupplyCount}
            showLowStockOnly={showLowStockOnly}
            onToggleLowStock={() => setShowLowStockOnly((v) => !v)}
            categories={insights?.categories ?? []}
          />
        </div>
        <div className="lg:col-span-4">
          <InsightsPanel insights={insights ?? null} loading={insightsLoading} />
        </div>
      </div>

      {/* Tabs + search + sort + view toggle */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        {/* Filter toggle, not tab panels: the results region below is shared,
            so pressed buttons describe it honestly to assistive tech. */}
        <div className="flex h-12 w-full rounded-3xl bg-inset p-1 sm:w-auto" role="group">
          <button
            type="button"
            aria-pressed={activeTab === "active"}
            onClick={() => {
              setActiveTab("active");
              setShowLowStockOnly(false);
              setCategory("");
            }}
            className={cn(
              "h-10 flex-1 rounded-2xl px-5 text-sm font-bold tabular-nums sm:flex-none",
              activeTab === "active"
                ? "bg-raised text-content shadow-elev1"
                : "text-content-secondary hover:text-content",
              FOCUS_RING,
            )}
          >
            {t("inventory.activeTab")} ({formatCount(stats.active, 0)})
          </button>
          <button
            type="button"
            aria-pressed={activeTab === "archived"}
            onClick={() => {
              setActiveTab("archived");
              setShowLowStockOnly(false);
              setCategory("");
            }}
            className={cn(
              "h-10 flex-1 rounded-2xl px-5 text-sm font-bold tabular-nums sm:flex-none",
              activeTab === "archived"
                ? "bg-raised text-content shadow-elev1"
                : "text-content-secondary hover:text-content",
              FOCUS_RING,
            )}
          >
            <Archive size={13} className="me-1.5" aria-hidden />{" "}
            {t("inventory.archivedTab")} ({formatCount(stats.archived, 0)})
          </button>
        </div>

        <div className="flex w-full flex-wrap items-center gap-2 lg:w-auto lg:justify-end">
          <div className="relative min-w-0 flex-1 sm:w-64 sm:flex-none">
            <Search
              className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-content-tertiary"
              size={15}
              aria-hidden
            />
            <Input
              value={searchTerm}
              onChange={(event) => setSearchTerm(event.target.value)}
              placeholder={t("inventory.searchPlaceholder")}
              className={cn(
                "h-11 rounded-2xl bg-raised ps-11 pe-10 text-sm font-medium focus-visible:border-line-accent",
                FOCUS_RING,
              )}
              aria-label={t("inventory.searchPlaceholder")}
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm("")}
                className={cn(
                  "absolute end-3 top-1/2 -translate-y-1/2 rounded-xl p-1.5 text-content-tertiary",
                  "hover:bg-inset hover:text-content focus-visible:ring-2 focus-visible:ring-accent/50",
                )}
                aria-label={t("inventory.clearSearch")}
              >
                <X size={14} />
              </button>
            )}
          </div>
          <form
            className="relative w-full sm:w-48"
            onSubmit={(event) => {
              event.preventDefault();
              void handleScan(scanCode);
            }}
          >
            <ScanBarcode
              className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-content-tertiary"
              aria-hidden
            />
            <Input
              value={scanCode}
              onChange={(event) => setScanCode(event.target.value)}
              placeholder={t("inventory.scanPlaceholder")}
              aria-label={t("inventory.scanPlaceholder")}
              autoComplete="off"
              className={cn(
                "h-11 rounded-2xl bg-raised ps-10 font-mono text-sm focus-visible:border-line-accent",
                FOCUS_RING,
              )}
            />
          </form>
          <select
            value={sort}
            onChange={(event) => setSort(event.target.value)}
            className={cn(
              NATIVE_SELECT_CLASS,
              "h-11 w-auto rounded-2xl px-3 text-sm font-bold",
              FOCUS_RING,
            )}
            aria-label={t("inventory.sortLabel")}
          >
            <option value="">{t("inventory.sortRecent")}</option>
            <option value="name">{t("inventory.sortName")}</option>
            <option value="-name">{t("inventory.sortNameDesc")}</option>
            <option value="-quantity">{t("inventory.sortQuantityDesc")}</option>
            <option value="quantity">{t("inventory.sortLowFirst")}</option>
          </select>
          <div
            role="group"
            aria-label={t("inventory.viewToggle")}
            className="flex h-11 items-center rounded-2xl border border-line bg-raised p-1"
          >
            <button
              type="button"
              aria-pressed={view === "cards"}
              onClick={() => setViewAndPersist("cards")}
              className={cn(
                "flex h-9 w-9 items-center justify-center rounded-xl transition-colors",
                view === "cards" ? "bg-accent text-white" : `text-content-tertiary hover:text-content ${FOCUS_RING}`,
              )}
              title={t("inventory.viewCards")}
              aria-label={t("inventory.viewCards")}
            >
              <LayoutGrid size={16} />
            </button>
            <button
              type="button"
              aria-pressed={view === "table"}
              onClick={() => setViewAndPersist("table")}
              className={cn(
                "flex h-9 w-9 items-center justify-center rounded-xl transition-colors",
                view === "table" ? "bg-accent text-white" : `text-content-tertiary hover:text-content ${FOCUS_RING}`,
              )}
              title={t("inventory.viewTable")}
              aria-label={t("inventory.viewTable")}
            >
              <List size={16} />
            </button>
          </div>
        </div>
      </div>

      {/*
        Category filters (active tab, named categories only).

        The chips are counted from the rows the search returned -- the same
        rows the table lists -- so the "All" chip and the category chips can
        never disagree with each other.
      */}
      {activeTab === "active" && (
        <CategoryChips
          options={categoryAggregates}
          active={category}
          onChange={setCategory}
          totalCount={searchedTotal}
        />
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold tabular-nums text-content-tertiary">
        <div className="flex flex-wrap items-center gap-2">
          <span>{t("inventory.resultsCount", { count: countOption(total) })}</span>
          <span className="rounded-pill border border-line bg-inset px-2 py-0.5 text-label-sm font-black uppercase tracking-wide">
            {t("inventory.scopeCurrentResults")}
          </span>
          {needsSupplyCount > 0 && (
            <span className="rounded-pill border border-warning-line bg-warning-bg px-2 py-0.5 text-label-sm font-black text-warning-content">
              {t("inventory.needsSupplyCount", { count: countOption(needsSupplyCount) })}
            </span>
          )}
        </div>
        {totalPages > 1 && (
          <span>{t("inventory.showingPage", { page, pages: totalPages })}</span>
        )}
      </div>

      {/*
        Results.

        The region is marked busy while a new filter is on its way, and the
        skeleton that replaces the list matches the layout that is coming
        (cards or the table) so the page does not jump when the rows land.
      */}
      <div aria-busy={loading} aria-live="polite">
        {loading ? (
          view === "cards" ? (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 2xl:grid-cols-3">
              {Array.from({ length: 8 }, (_, i) => (
                <InventoryCardSkeleton key={i} />
              ))}
            </div>
          ) : (
            <InventoryTableSkeleton rows={8} />
          )
        ) : filteredProducts.length === 0 ? (
        loadError ? (
          <EmptyState
            variant="section"
            icon={AlertCircle}
            title={t("inventory.loadError")}
            className="border-danger-line bg-danger-bg"
            action={
              <Button
                type="button"
                variant="outline"
                size="sm"
                className={cn("rounded-2xl", FOCUS_RING)}
                onClick={() => void refreshAll()}
              >
                <RotateCw size={14} className="me-2" aria-hidden />
                {t("inventory.refresh")}
              </Button>
            }
          />
        ) : activeTab === "archived" ? (
          <EmptyState
            variant="section"
            title={t("inventory.archivedNoResults")}
            message={t("inventory.archivedNoResultsHint")}
            icon={Database}
          />
        ) : (
          <EmptyState
            variant="section"
            title={t("inventory.noResults")}
            message={t("inventory.noResultsHint")}
            icon={Database}
            action={
              hasFilters ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className={cn("rounded-2xl", FOCUS_RING)}
                  onClick={clearFilters}
                >
                  {t("inventory.showAllProducts")}
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  className={cn("rounded-2xl", FOCUS_RING)}
                  onClick={openCreate}
                >
                  <Plus size={14} className="me-2" aria-hidden />
                  {t("inventory.addProductBtn")}
                </Button>
              )
            }
          />
        )
      ) : view === "cards" ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 2xl:grid-cols-3">
          {filteredProducts.map((product) => (
            <InventoryCard
              key={product.id}
              product={product}
              selected={selection.has(Number(product.id))}
              onToggleSelected={toggleOne}
              onView={openView}
              onSupply={openStockModal}
              onEdit={openEdit}
              onHistory={openHistory}
            />
          ))}
        </div>
      ) : (
        <InventoryTable
          products={filteredProducts}
          selection={selection}
          onToggleOne={toggleOne}
          onToggleAll={toggleAllOnPage}
          sort={sort}
          onSortChange={setSort}
          onView={openView}
          onSupply={openStockModal}
          onEdit={openEdit}
          onHistory={openHistory}
        />
        )}
      </div>

      {/*
        Pagination.

        The buttons carry a real label and a real icon: the glyph they used
        before was a bidi-fragile character that printed as "??????" on the
        page. The chevrons point the way an RTL reader expects -- "next" goes
        left.
      */}
      {totalPages > 1 && (
        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
          <Button
            variant="outline"
            size="sm"
            className="h-10 gap-1.5 rounded-2xl px-4"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            aria-label={t("inventory.prevPage")}
            title={t("inventory.prevPage")}
          >
            <ChevronRight size={14} aria-hidden /> {t("inventory.prevPage")}
          </Button>
          <span className="px-2 text-sm font-bold tabular-nums text-content-tertiary">
            {t("inventory.showingPage", { page, pages: totalPages })}
          </span>
          <Button
            variant="outline"
            size="sm"
            className="h-10 gap-1.5 rounded-2xl px-4"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            aria-label={t("inventory.nextPage")}
            title={t("inventory.nextPage")}
          >
            {t("inventory.nextPage")}
            <ChevronLeft size={14} aria-hidden />
          </Button>
        </div>
      )}

      <BulkActionBar
        count={selection.size}
        mode={activeTab}
        busy={bulkBusy}
        canArchive={isManagement}
        onArchiveOrRestore={() => void handleBulkArchiveOrRestore()}
        onCopyPurchaseList={() => void handleCopyPurchaseList()}
        onClear={() => setSelection(new Set())}
      />

      {/* Modals */}
      <ProductFormModal
        open={isModalOpen}
        onOpenChange={setIsModalOpen}
        editingProduct={editingProduct}
        formData={formData}
        setFormData={setFormData}
        uniqueCategories={datalistCategories}
        imagePreview={imagePreview}
        staticBaseUrl={staticBaseUrl}
        onClearImage={() => {
          setImagePreview(null);
          form.setProductImage(null);
        }}
        fileInputRef={fileInputRef}
        onImageFile={handleImageUpload}
        uploading={uploading}
        selectedUnitLabel={selectedUnit.label}
        saving={saving}
        onSave={handleSave}
        isManagement={isManagement}
      />
      <StockSupplyModal
        open={isStockModalOpen}
        onOpenChange={setIsStockModalOpen}
        editingProduct={editingProduct}
        stockUnitValue={stockUnit.value}
        stockUnitShortLabel={stockUnit.shortLabel}
        stockFormData={stockFormData}
        setStockFormData={setStockFormData}
        showPriceAlert={showPriceAlert}
        newSellPrice={newSellPrice}
        setNewSellPrice={setNewSellPrice}
        saving={saving}
        onConfirmSupply={handleAddStock}
        onUpdateSellPrice={handleUpdateSellPrice}
        isManagement={isManagement}
      />
      <HistoryModal
        open={isHistoryModalOpen}
        onOpenChange={setIsHistoryModalOpen}
        productName={editingProduct?.name}
        historyLoading={historyLoading}
        historyLogs={historyLogs}
        historyTotal={historyTotal}
        unitShortLabel={stockUnit.shortLabel}
      />
      <ProductDetailsModal
        open={isViewOpen}
        onOpenChange={setIsViewOpen}
        product={viewProduct}
        staticBaseUrl={staticBaseUrl}
        onOpenHistory={(p) => {
          setIsViewOpen(false);
          openHistory(p);
        }}
        onEdit={openEdit}
      />
    </PageShell>
  );
}
