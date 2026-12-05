import {
  AlertCircle,
  Archive,
  Camera,
  ChevronLeft,
  ChevronRight,
  Database,
  FileDown,
  Gift,
  History,
  LayoutGrid,
  List,
  Plus,
  Printer,
  RefreshCw,
  RotateCw,
  ScanBarcode,
  Search,
  ShoppingCart,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "react-hot-toast";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PageShell } from "@/components/shared/PageShell";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EmptyState } from "@/components/shared/EmptyState";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/core/utils";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import api, { baseURL } from "@/services/api";
import { normalizeListResponse } from "@/services/apiAdapter";
import { useTranslation } from "react-i18next";
import i18n from "@/i18n";
import {
  getUnitMeta,
  getStockValue,
  useInventoryData,
  useInventoryForm,
  useInventoryInsights,
  printInventoryDocument,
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
  InsightsPanel,
  CategoryChips,
  InventoryCard,
  InventoryTable,
  BulkActionBar,
} from "@/features/inventory";
import { PageHeader } from "@/components/shared/PremiumUI";

type ViewMode = "cards" | "table";

const SORT_OPTIONS = ["", "name", "-name", "-quantity", "quantity"] as const;

/** Shared interactive-chrome vocabulary for this page (AA focus rings). */
const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50";

export default function Inventory() {
  const { t } = useTranslation("owner");
  const navigate = useNavigate();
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
      return (localStorage.getItem("inventory:view") as ViewMode) || "cards";
    } catch {
      return "cards";
    }
  });
  const [selection, setSelection] = useState<Set<number>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [scanCode, setScanCode] = useState("");
  const [cameraOpen, setCameraOpen] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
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
    fetchAllFiltered,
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
      const res = await api.post("/products/bulk-toggle-archive", {
        ids: [...selection],
        archived: activeTab !== "archived",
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
  }, [selection, bulkBusy, activeTab, t, refreshAll, isManagement]);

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
        const items = normalizeListResponse<any>(res).items;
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

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }, []);

  // Camera scan via the native BarcodeDetector (Chromium/Electron): no
  // scanning library to ship. Where the API or getUserMedia is unavailable
  // the dialog explains instead of failing silently.
  useEffect(() => {
    if (!cameraOpen) return;
    let cancelled = false;
    let timer: number | undefined;
    void (async () => {
      const Detector = (
        window as unknown as {
          BarcodeDetector?: new (options?: { formats?: string[] }) => {
            detect(source: HTMLVideoElement): Promise<Array<{ rawValue?: string }>>;
          };
        }
      ).BarcodeDetector;
      if (!Detector || !navigator.mediaDevices?.getUserMedia) {
        toast.error(t("inventory.scanCameraUnsupported"));
        setCameraOpen(false);
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "environment" },
        });
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play().catch(() => undefined);
        const detector = new Detector({
          formats: ["qr_code", "ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "itf"],
        });
        const tick = async () => {
          if (cancelled) return;
          try {
            const codes = await detector.detect(video);
            const raw = codes?.[0]?.rawValue?.trim();
            if (raw) {
              setCameraOpen(false);
              void handleScan(raw);
              return;
            }
          } catch {
            // Frame not ready yet — next tick.
          }
          timer = window.setTimeout(() => void tick(), 300);
        };
        void tick();
      } catch {
        if (!cancelled) {
          toast.error(t("inventory.scanCameraUnsupported"));
          setCameraOpen(false);
        }
      }
    })();
    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
      stopCamera();
    };
  }, [cameraOpen, handleScan, stopCamera, t]);

  /**
   * The reorder sheet: every short item in the current filtered view with
   * its suggested quantity, printed for the supplier run. Fetches the whole
   * filtered set on demand (like Print), then keeps only low/out rows.
   */
  const handlePrintPurchaseOrder = useCallback(async () => {
    try {
      const [all, consumptionRes] = await Promise.all([
        fetchAllFiltered(),
        api
          .get("/products/consumption", { params: { days: 30 } })
          .catch(() => null),
      ]);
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
  }, [fetchAllFiltered, searchTerm, category, showLowStockOnly, activeTab, t]);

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
      // The whole filtered set, fetched on demand: the screen holds one
      // server page, the document covers everything the filters match.
      const rows = await fetchAllFiltered();
      if (rows.length === 0) {
        toast.error(t("inventory.noResults"));
        return;
      }
      const filterParts = [
        searchTerm.trim(),
        category || t("inventory.categoryAll"),
        showLowStockOnly ? t("inventory.showLowStockOnly") : "",
        activeTab === "archived" ? t("inventory.archivedTab") : "",
      ].filter(Boolean);
      printInventoryDocument({
        rows: rows.map((row) => ({
          name: String(row.name || ""),
          sku: row.sku ?? "",
          category: row.category ?? "",
          quantity: Number(row.quantity || 0),
          unitLabel: getUnitMeta(row.unit ?? "g").shortLabel,
          packs:
            Number(row.weight || 0) > 0
              ? Number(row.quantity || 0) / Number(row.weight || 0)
              : null,
          value: getStockValue(row),
          status: row.is_archived
            ? "archived"
            : Number(row.quantity || 0) <= 0
              ? "out"
              : isLowStock(
                  Number(row.quantity || 0),
                  Number(row.min_quantity_alert || 0),
                )
                ? "low"
                : "stable",
        })),
        filterLabel: filterParts.join(" · "),
        locale: i18n.language,
        direction: document.documentElement.dir === "rtl" ? "rtl" : "ltr",
        labels: {
          title: t("inventory.printTitle"),
          issuedMeta: (date, filter) =>
            t("inventory.printMeta", { date, filter }),
          filterAll: t("inventory.categoryAll"),
          colName: t("inventory.colName"),
          colSku: t("inventory.modal.skuLabel"),
          colCategory: t("inventory.colCategory"),
          colStock: t("inventory.colStock"),
          colPacks: t("inventory.colPacks"),
          colValue: t("inventory.colValue"),
          colStatus: t("inventory.printColStatus"),
          totals: t("inventory.totalItems"),
          totalValue: t("inventory.totalValue"),
          signatureName: t("inventory.printSignatureName"),
          signatureLine: t("inventory.printSignatureLine"),
          statusStable: t("inventory.stable"),
          statusLow: t("inventory.low"),
          statusOut: t("inventory.statusOut"),
          statusArchived: t("inventory.archived"),
        },
      });
    } catch {
      toast.error(t("inventory.printFailed"));
    }
  }, [fetchAllFiltered, searchTerm, category, showLowStockOnly, activeTab, t]);

  /** Strong, actionable header: primary Add CTA plus Export/Refresh/Bundles/Archive. */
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
        <RefreshCw size={15} />
        <span className="hidden md:inline">{t("inventory.refresh")}</span>
      </Button>
      <Button
        variant="outline"
        size="sm"
        className={cn("h-11 gap-2 rounded-2xl px-4 text-sm", FOCUS_RING)}
        onClick={() => navigate("/inventory/bundles")}
        title={t("inventory.bundles")}
        aria-label={t("inventory.bundles")}
      >
        <Gift size={15} />
        <span className="hidden md:inline">{t("inventory.bundles")}</span>
      </Button>
      <Button
        variant="outline"
        size="sm"
        className={cn("h-11 gap-2 rounded-2xl px-4 text-sm", FOCUS_RING)}
        onClick={() => navigate("/inventory/archive")}
        title={t("inventory.archive")}
        aria-label={t("inventory.archive")}
      >
        <History size={15} />
        <span className="hidden md:inline">{t("inventory.archive")}</span>
      </Button>
      <Button
        variant="outline"
        size="sm"
        className={cn("h-11 gap-2 rounded-2xl px-4 text-sm", FOCUS_RING)}
        onClick={() => void handlePrint()}
        title={t("inventory.printTitle")}
        aria-label={t("inventory.printTitle")}
      >
        <Printer size={15} />
        <span className="hidden md:inline">{t("inventory.print")}</span>
      </Button>
      <Button
        variant="outline"
        size="sm"
        className={cn("h-11 gap-2 rounded-2xl px-4 text-sm", FOCUS_RING)}
        onClick={() => handleExport("excel")}
        title={t("inventory.exportProducts")}
        aria-label={t("inventory.exportProducts")}
      >
        <FileDown size={15} />
        <span className="hidden md:inline">{t("inventory.export")}</span>
      </Button>
      <Button
        variant="outline"
        size="sm"
        className={cn("h-11 gap-2 rounded-2xl px-4 text-sm", FOCUS_RING)}
        onClick={() => void handlePrintPurchaseOrder()}
        title={t("inventory.purchaseOrder")}
        aria-label={t("inventory.purchaseOrder")}
      >
        <ShoppingCart size={15} />
        <span className="hidden md:inline">{t("inventory.purchaseOrder")}</span>
      </Button>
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
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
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
        <Tabs
          value={activeTab}
          onValueChange={(value) => {
            setActiveTab(value as "active" | "archived");
            setShowLowStockOnly(false);
            setCategory("");
          }}
          className="w-full lg:w-auto"
        >
          <TabsList className="h-12 w-full rounded-3xl bg-inset p-1 sm:w-auto">
            <TabsTrigger
              value="active"
              className="h-10 flex-1 rounded-2xl px-5 text-sm font-bold tabular-nums data-[state=active]:bg-raised data-[state=active]:shadow-elev1 sm:flex-none"
            >
              {t("inventory.activeTab")} ({formatCount(stats.active, 0)})
            </TabsTrigger>
            <TabsTrigger
              value="archived"
              className="h-10 flex-1 rounded-2xl px-5 text-sm font-bold tabular-nums data-[state=active]:bg-raised data-[state=active]:shadow-elev1 sm:flex-none"
            >
              <Archive size={13} className="me-1.5" aria-hidden />{" "}
              {t("inventory.archivedTab")} ({formatCount(stats.archived, 0)})
            </TabsTrigger>
          </TabsList>
        </Tabs>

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
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="h-11 w-11 shrink-0 rounded-2xl"
            onClick={() => setCameraOpen(true)}
            title={t("inventory.scanCamera")}
            aria-label={t("inventory.scanCamera")}
          >
            <Camera size={16} aria-hidden />
          </Button>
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
          <span className="rounded-pill border border-line bg-inset px-2 py-0.5 text-[9px] font-black uppercase tracking-wide">
            {t("inventory.scopeCurrentResults")}
          </span>
          {needsSupplyCount > 0 && (
            <span className="rounded-pill border border-warning-line bg-warning-bg px-2 py-0.5 text-[9px] font-black text-warning-content">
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
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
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
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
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

      {/* Camera barcode scan (native BarcodeDetector; wedge input stays the fallback) */}
      <Dialog
        open={cameraOpen}
        onOpenChange={(open) => {
          if (!open) setCameraOpen(false);
        }}
      >
        <DialogContent className="max-w-md rounded-3xl">
          <DialogHeader>
            <DialogTitle>{t("inventory.scanCamera")}</DialogTitle>
            <DialogDescription>{t("inventory.scanCameraHint")}</DialogDescription>
          </DialogHeader>
          <video
            ref={videoRef}
            className="aspect-[4/3] w-full rounded-2xl border border-line bg-sunken object-cover"
            playsInline
            muted
          />
        </DialogContent>
      </Dialog>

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
