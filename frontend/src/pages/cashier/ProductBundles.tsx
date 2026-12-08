import { useEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  Gift,
  Plus,
  Trash2,
  Package,
  Tag,
  Sparkles,
  Image as ImageIcon,
  RefreshCw,
  CheckCircle2,
  Search,
  RotateCcw,
  Power,
  PowerOff,
  Globe,
  Eye,
  Archive,
  Copy,
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import { useNavigate } from "react-router-dom";
import { cn, formatCurrency, formatNumber } from "@/lib/core/utils";
import { EmptyState } from "@/components/shared/EmptyState";
import ConfirmDialog from "@/components/shared/ConfirmDialog";
import {
  PageHeader,
  PremiumCard,
  SkeletonCard,
  StatCard,
} from "@/components/shared/PremiumUI";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { staticURL } from "@/services/api";
import { useProductBundles } from "@/features/product-bundles";
import type { OfferRow } from "@/features/product-bundles";
import { currencyLabel } from "@/lib/core/currency";
import { useTranslation } from "react-i18next";

function resolveBundleImage(offer: OfferRow): string {
  if (!offer?.image_url) return "";
  return offer.image_url.startsWith("http") ? offer.image_url : `${staticURL}${offer.image_url}`;
}

export default function ProductBundles() {
  const { t } = useTranslation("owner");
  const navigate = useNavigate();
  const {
    offers,
    products,
    services,
    loading,
    isModalOpen,
    setIsModalOpen,
    saving,
    uploading,
    editingId,
    formData,
    setFormData,
    totalPrice,
    availableProducts,
    togglingId,
    openCreate,
    openEdit,
    openDuplicate,
    handleImageUpload,
    handleAddProductToBundle,
    handleRemoveProduct,
    handleToggleService,
    handleSave,
    handleDeleteOffer,
    handleToggleActive,
  } = useProductBundles();

  // local-filters
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [deleteTarget, setDeleteTarget] = useState<OfferRow | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [pickerSearch, setPickerSearch] = useState("");

  const stats = useMemo(() => {
    const total = offers.length;
    const active = offers.filter((o) => o.is_active).length;
    const inactive = total - active;
    const pub = offers.filter((o) => o.is_public).length;
    const avgDiscount =
      total > 0
        ? Math.round(
            offers.reduce((s: number, o) => s + Number(o.discount_percentage || 0), 0) / total,
          )
        : 0;
    return { total, active, inactive, pub, avgDiscount };
  }, [offers]);

  const filteredOffers = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return offers.filter((o) => {
      const matchesSearch =
        !q ||
        String(o.name_ar || "").toLowerCase().includes(q) ||
        String(o.name || "").toLowerCase().includes(q) ||
        String(o.description_ar || "").toLowerCase().includes(q);
      const matchesStatus =
        statusFilter === "all" ||
        (statusFilter === "active" && !!o.is_active) ||
        (statusFilter === "inactive" && !o.is_active) ||
        (statusFilter === "public" && !!o.is_public);
      return matchesSearch && matchesStatus;
    });
  }, [offers, searchTerm, statusFilter]);

  const hasActiveFilters = searchTerm.trim() !== "" || statusFilter !== "all";

  const pickerProducts = useMemo(() => {
    const query = pickerSearch.trim().toLowerCase();
    if (!query) return availableProducts;
    return availableProducts.filter((p) =>
      String(p.name || "").toLowerCase().includes(query),
    );
  }, [availableProducts, pickerSearch]);

  // The picker holds up to 1,000 products (the limit=1000 fetch), and every
  // row is an animated motion.button — rendering all of them at modal open
  // janked the dialog. Window by grid row instead (same pattern as the POS
  // SessionsQueue). The chunk size follows the same md breakpoint as the
  // grid classes in the render below.
  const pickerScrollRef = useRef<HTMLDivElement | null>(null);
  const [pickerCols, setPickerCols] = useState(2);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 768px)");
    const update = () => setPickerCols(mq.matches ? 3 : 2);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  const pickerRows = useMemo(() => {
    const rows: (typeof pickerProducts)[] = [];
    for (let i = 0; i < pickerProducts.length; i += pickerCols) {
      rows.push(pickerProducts.slice(i, i + pickerCols));
    }
    return rows;
  }, [pickerProducts, pickerCols]);
  const pickerVirtualizer = useVirtualizer({
    count: pickerRows.length,
    getScrollElement: () => pickerScrollRef.current,
    estimateSize: () => 96,
    overscan: 4,
  });
  // A narrowed search while scrolled deep would otherwise leave the window
  // past the end of the new (shorter) list, showing blank space.
  useEffect(() => {
    pickerScrollRef.current?.scrollTo({ top: 0 });
  }, [pickerSearch]);

  const handleResetFilters = () => {
    setSearchTerm("");
    setStatusFilter("all");
  };

  const onConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      setDeleting(true);
      await handleDeleteOffer(deleteTarget.id);
      setDeleteTarget(null);
    } catch {
      // hook already toasts
    } finally {
      setDeleting(false);
    }
  };

  // price validation for form
  const offerPriceNum = Number(formData.offer_price);
  const isPriceInvalid = !!formData.offer_price && totalPrice > 0 && offerPriceNum > totalPrice;
  const isPriceEmpty = !String(formData.offer_price || "").trim();
  const discountPreview =
    formData.offer_price && totalPrice > 0 && !isPriceInvalid
      ? Math.round(((totalPrice - offerPriceNum) / totalPrice) * 100)
      : null;

  // loading skeletons (initial)
  if (loading) {
    return (
      <div className="erp-page space-y-6 pb-10">
        <PageHeader
          title={t("productBundles.title")}
          subtitle={t("productBundles.subtitle")}
          badge={t("productBundles.badge")}
          icon={Gift}
        />
        <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
          <SkeletonCard variant="stats" />
          <SkeletonCard variant="stats" />
          <SkeletonCard variant="stats" />
          <SkeletonCard variant="stats" />
        </div>
        <SkeletonCard variant="content" />
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {Array.from({ length: 6 }).map((_, i) => (
            <SkeletonCard key={i} variant="content" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="erp-page space-y-6 pb-10">
      <PageHeader
        title={t("productBundles.title")}
        subtitle={t("productBundles.subtitle2")}
        badge={t("productBundles.badge2")}
        icon={Gift}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              onClick={() => navigate("/inventory")}
              className="h-11 rounded-xl px-4 font-black border-line bg-raised"
            >
              {t("productBundles.warehouse")}
            </Button>
            <Button
              onClick={openCreate}
              className="h-11 rounded-xl px-5 font-black shadow-lg shadow-accent/20"
            >
              <Gift size={16} className="ms-1.5" /> {t("productBundles.createBundle")}
            </Button>
          </div>
        }
      />

      {/* Stats */}
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <StatCard label={t("productBundles.statTotal")} value={formatNumber(stats.total)} icon={Gift} variant="primary" delay={0} />
        <StatCard label={t("productBundles.statActive")} value={formatNumber(stats.active)} icon={CheckCircle2} variant="success" delay={0.05} />
        <StatCard label={t("productBundles.statPublished")} value={formatNumber(stats.pub)} icon={Globe} variant="info" delay={0.1} />
        <StatCard
          label={t("productBundles.statAvgDiscount")}
          value={`${formatNumber(stats.avgDiscount)}%`}
          icon={Tag}
          variant={stats.avgDiscount >= 30 ? "success" : stats.avgDiscount >= 10 ? "warning" : "secondary"}
          delay={0.15}
        />
      </div>

      {/* Filters */}
      <PremiumCard className="p-4 sm:p-5">
        <div className="flex items-center gap-2 mb-3">
          <Search size={14} className="text-accent" />
          <span className="text-xs font-black text-content-secondary">{t("productBundles.searchFilter")}</span>
          {hasActiveFilters && (
            <Button
              variant="ghost"
              size="sm"
              onClick={handleResetFilters}
              className="me-auto h-8 gap-1 rounded-xl text-xs font-black"
            >
              <RotateCcw size={12} /> {t("productBundles.reset")}
            </Button>
          )}
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1.6fr_1fr_auto]">
          <div className="space-y-1.5">
            <label htmlFor="bundle-search" className="text-[10px] font-black text-content-secondary uppercase">
              {t("productBundles.searchAria")}
            </label>
            <div className="relative">
              <Search className="absolute start-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-content-secondary" />
              <Input
                id="bundle-search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder={t("productBundles.searchPlaceholder")}
                aria-label={t("productBundles.searchAria")}
                className="h-11 ps-10 rounded-xl bg-sunken border-line font-bold"
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="bundle-status" className="text-[10px] font-black text-content-secondary uppercase">
              {t("productBundles.statusFilter")}
            </label>
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger id="bundle-status" className="h-11 w-full rounded-xl bg-sunken border-line font-bold">
                <SelectValue placeholder={t("productBundles.statusShort")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("productBundles.statusAll")}</SelectItem>
                <SelectItem value="active">{t("productBundles.statusActive")}</SelectItem>
                <SelectItem value="inactive">{t("productBundles.statusInactive")}</SelectItem>
                <SelectItem value="public">{t("productBundles.statusPublic")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-end">
            <Badge variant="primary" className="rounded-full h-11 px-5 text-xs font-black tabular-nums">
              {t("productBundles.countLabel", { filtered: formatNumber(filteredOffers.length), total: formatNumber(offers.length) })}
            </Badge>
          </div>
        </div>
      </PremiumCard>

      {/* Grid */}
      {filteredOffers.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredOffers.map((offer) => {
            const img = resolveBundleImage(offer);
            const showImg = !!img && !failedImages[String(offer.id)];
            const discount = Math.round(Number(offer.discount_percentage || 0));
            const isOffActive = !!offer.is_active;
            return (
              <motion.div
                key={offer.id}
                layout
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                className="group relative flex flex-col rounded-[2rem] bg-raised border border-line hover:border-accent/20 transition-all shadow-soft hover:shadow-premium overflow-hidden"
              >
                {/* image */}
                <div className="relative h-52 overflow-hidden bg-sunken">
                  {showImg ? (
                    <img
                      src={img}
                      alt={offer.name_ar || offer.name || "bundle"}
                      className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-105"
                      onError={() =>
                        setFailedImages((p) => ({ ...p, [String(offer.id)]: true }))
                      }
                    />
                  ) : (
                    <div className="h-full w-full flex flex-col items-center justify-center gap-3 text-content-secondary bg-sunken">
                      <div className="h-14 w-14 rounded-2xl bg-raised border border-line flex items-center justify-center shadow-sm">
                        <Gift size={26} className="opacity-60" />
                      </div>
                      <span className="text-[10px] font-black opacity-60">{t("productBundles.noImage")}</span>
                    </div>
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-transparent pointer-events-none" />
                  <div className="absolute top-3 start-3 flex gap-1.5 flex-wrap justify-start max-w-[60%]">
                    <Badge
                      variant={isOffActive ? "success" : "secondary"}
                      size="sm"
                      className="rounded-full border shadow-sm"
                    >
                      {isOffActive ? t("productBundles.active") : t("productBundles.inactive")}
                    </Badge>
                    {offer.is_public && (
                      <Badge variant="primary" size="sm" className="rounded-full border shadow-sm">
                        <Globe size={10} /> {t("productBundles.published")}
                      </Badge>
                    )}
                  </div>
                  <div className="absolute bottom-3 right-4 left-4">
                    <h3 className="text-[17px] font-black text-white leading-tight drop-shadow-md line-clamp-2">
                      {offer.name_ar || offer.name}
                    </h3>
                  </div>
                </div>

                <div className="p-5 sm:p-6 space-y-4 flex-1 flex flex-col">
                  <p className="text-xs font-bold text-content-secondary leading-relaxed min-h-[2.2rem] line-clamp-2">
                    {offer.description_ar || t("productBundles.noDescription")}
                  </p>

                  <div className="space-y-2 flex-1">
                    <div className="text-[10px] font-black text-content-secondary flex items-center gap-1.5">
                      <Package size={12} className="text-accent" /> {t("productBundles.contents")}
                      <span className="me-auto tabular-nums text-[10px] bg-sunken border border-line rounded-full px-2 py-0.5">
                        {offer.offer_products?.length || 0}
                      </span>
                    </div>
                    <div className="space-y-1.5 max-h-[132px] overflow-hidden">
                      {(offer.offer_products || []).slice(0, 4).map((op) => (
                        <div
                          key={op.id}
                          className="flex items-center justify-between text-xs font-black p-2.5 rounded-xl bg-sunken border border-line group-hover:bg-accent/5 transition-colors"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <div className="w-1.5 h-1.5 rounded-full bg-accent/40 group-hover:bg-accent transition-colors shrink-0" />
                            <span className="text-content truncate text-[11px]">{op.product_name}</span>
                          </div>
                          <span className="text-accent tabular-nums shrink-0">×{op.quantity}</span>
                        </div>
                      ))}
                      {(offer.offer_products?.length || 0) > 4 && (
                        <div className="text-[11px] font-bold text-content-secondary text-center">{t("productBundles.moreProducts", { count: (offer.offer_products?.length || 0) - 4 })}</div>
                      )}
                      {(offer.offer_products?.length || 0) === 0 && (
                        <div className="text-[11px] font-bold text-content-secondary text-center py-2">{t("productBundles.noProducts")}</div>
                      )}
                    </div>
                  </div>

                  <div className="pt-4 border-t border-dashed flex items-end justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="text-[9px] font-black text-content-secondary uppercase tracking-[0.18em]">{t("productBundles.offerPrice")}</div>
                      <div className="text-2xl font-black text-success tabular-nums truncate">{formatCurrency(offer.offer_price)}</div>
                    </div>
                    <div className="text-end space-y-1 shrink-0">
                      <div className="text-[10px] font-black text-content-secondary line-through tabular-nums opacity-60">
                        {formatCurrency(offer.original_price)}
                      </div>
                      <Badge
                        variant={discount >= 30 ? "success" : discount >= 10 ? "warning" : "secondary"}
                        className="rounded-full font-black tabular-nums"
                      >
                        {t("productBundles.save", { discount })}
                      </Badge>
                    </div>
                  </div>

                  <div className="pt-3 flex gap-1.5 sm:gap-2">
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => setDeleteTarget(offer)}
                      className="h-10 w-10 rounded-xl text-danger hover:bg-danger-soft hover:text-danger border border-transparent hover:border-danger/20 shrink-0"
                      title={t("productBundles.delete")}
                      aria-label={t("productBundles.deleteAria", { name: offer.name_ar || offer.name })}
                    >
                      <Trash2 size={16} />
                    </Button>
                    <Button
                      variant="outline"
                      size="icon"
                      onClick={() => openDuplicate(offer)}
                      className="h-10 w-10 rounded-xl border-line bg-raised hover:bg-sunken hover:border-accent/20 text-content-secondary hover:text-accent shrink-0"
                      title={t("productBundles.duplicate")}
                      aria-label={t("productBundles.duplicateAria", { name: offer.name_ar || offer.name })}
                    >
                      <Copy size={16} />
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() => handleToggleActive(offer.id)}
                      disabled={togglingId === offer.id}
                      className={cn(
                        "h-10 px-2.5 sm:px-3 rounded-xl font-black text-xs border shrink-0",
                        isOffActive
                          ? "text-content-secondary hover:text-danger hover:bg-danger-soft hover:border-danger/20"
                          : "text-success hover:bg-success-soft border-success/20",
                      )}
                      title={isOffActive ? t("productBundles.toggleDisable") : t("productBundles.toggleEnable")}
                    >
                      {togglingId === offer.id ? (
                        <RefreshCw size={14} className="animate-spin" />
                      ) : isOffActive ? (
                        <PowerOff size={14} className="ms-1" />
                      ) : (
                        <Power size={14} className="ms-1" />
                      )}
                      <span className="hidden xs:inline">{isOffActive ? t("productBundles.toggleDisable") : t("productBundles.toggleEnable")}</span>
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() => openEdit(offer)}
                      className="flex-1 h-10 rounded-xl font-black text-xs hover:bg-accent hover:text-white hover:border-accent transition-colors min-w-0"
                    >
                      {t("productBundles.edit")}
                    </Button>
                  </div>
                </div>
              </motion.div>
            );
          })}
        </div>
      ) : (
        <PremiumCard noPadding className="overflow-hidden">
          <div className="p-4 sm:p-6">
            {offers.length === 0 ? (
              <EmptyState
                title={t("productBundles.noOffers")}
                message={t("productBundles.noOffersHint")}
                icon={Gift}
                action={
                  <Button onClick={openCreate} className="h-11 rounded-xl px-6 font-black">
                    {t("productBundles.createBundle")}
                  </Button>
                }
              />
            ) : (
              <EmptyState
                title={t("productBundles.noResults")}
                message={t("productBundles.noResultsHint")}
                icon={Search}
                action={
                  <Button variant="outline" onClick={handleResetFilters} className="h-10 rounded-xl font-black">
                    <RotateCcw size={14} className="ms-1.5" /> {t("productBundles.clearFilter")}
                  </Button>
                }
              />
            )}
          </div>
        </PremiumCard>
      )}

      {/* Delete confirm */}
      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(v) => !v && setDeleteTarget(null)}
        title={t("productBundles.deleteTitle")}
        description={deleteTarget ? t("productBundles.deleteDesc", { name: String(deleteTarget.name_ar || deleteTarget.name) }) : undefined}
        confirmText={t("productBundles.deleteConfirm")}
        cancelText={t("productBundles.deleteCancel")}
        variant="danger"
        loading={deleting}
        onConfirm={onConfirmDelete}
      />

      {/* Create/Edit Modal */}
      <Dialog open={isModalOpen} onOpenChange={setIsModalOpen}>
        <DialogContent className="max-w-5xl max-h-[95vh] overflow-hidden flex flex-col p-0 rounded-[2rem] border-line bg-raised shadow-2xl">
          <DialogHeader className="p-6 sm:p-8 border-b border-line bg-sunken/40 relative overflow-hidden shrink-0">
            <div className="absolute top-0 right-0 p-16 bg-accent/10 rounded-full -mr-12 -mt-12 blur-2xl pointer-events-none" />
            <DialogTitle className="text-xl sm:text-2xl font-black flex items-center gap-3 relative z-10 text-content">
              <div className="h-11 w-11 rounded-2xl bg-accent text-white flex items-center justify-center shadow-md shrink-0">
                <Sparkles size={22} />
              </div>
              <span className="truncate">{editingId ? t("productBundles.editBundle") : t("productBundles.newBundle")}</span>
            </DialogTitle>
            <DialogDescription className="text-content-secondary font-bold mt-2 me-[52px] text-xs sm:text-sm">
              {t("productBundles.newBundleDesc")}
            </DialogDescription>
          </DialogHeader>

          <div className="flex-1 overflow-y-auto p-6 sm:p-8 grid grid-cols-1 lg:grid-cols-12 gap-8 custom-scrollbar">
            {/* Right form */}
            <div className="lg:col-span-5 space-y-6">
              <div className="space-y-3">
                <span className="text-[10px] font-black text-content-secondary">{t("productBundles.visualIdentity")}</span>
                <div className="relative group aspect-[16/10] rounded-[1.6rem] border-2 border-dashed border-line bg-sunken/50 flex flex-col items-center justify-center transition-all hover:border-accent/30 overflow-hidden">
                  {formData.image_url ? (
                    <>
                      <img
                        src={formData.image_url.startsWith("http") ? formData.image_url : `${staticURL}${formData.image_url}`}
                        className="h-full w-full object-cover"
                        alt="Preview"
                        onError={(e) => {
                          (e.currentTarget as HTMLImageElement).style.display = "none";
                        }}
                      />
                      <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => (document.getElementById("bundle-img") as HTMLInputElement | null)?.click()}
                          className="rounded-xl font-black h-9"
                        >
                          {t("productBundles.changeImage")}
                        </Button>
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={() => setFormData((p) => ({ ...p, image_url: null }))}
                          className="rounded-xl font-black h-9"
                        >
                          {t("productBundles.deleteImage")}
                        </Button>
                      </div>
                    </>
                  ) : (
                     <div
                       role="button"
                       tabIndex={0}
                       className="flex flex-col items-center gap-3 text-content-secondary group-hover:text-accent transition-colors cursor-pointer p-6 text-center"
                       onClick={() => (document.getElementById("bundle-img") as HTMLInputElement | null)?.click()}
                       onKeyDown={(event) => {
                         if (event.key === "Enter" || event.key === " ") {
                           event.preventDefault();
                           (document.getElementById("bundle-img") as HTMLInputElement | null)?.click();
                         }
                       }}
                     >

                      {uploading ? <RefreshCw className="h-9 w-9 animate-spin" /> : <ImageIcon className="h-9 w-9" />}
                      <span className="text-xs font-black">{t("productBundles.dropImage")}</span>
                      <span className="text-[10px] font-bold opacity-60">{t("productBundles.imageFormat")}</span>
                    </div>
                  )}
                  <input id="bundle-img" type="file" className="hidden" accept="image/*" onChange={handleImageUpload} />
                </div>
              </div>

              <div className="space-y-4">
                <label className="block space-y-1.5">
                  <span className="text-xs font-black text-content">{t("productBundles.bundleName")}</span>
                  <Input
                    value={formData.name_ar}
                    onChange={(e) => setFormData((p) => ({ ...p, name_ar: e.target.value }))}
                    placeholder={t("productBundles.bundleNamePlaceholder")}
                    className="h-12 rounded-xl font-bold border-line bg-raised"
                  />
                </label>
                <label className="block space-y-1.5">
                  <span className="text-xs font-black text-content">{t("productBundles.bundleDesc")}</span>
                  <textarea
                    value={formData.description_ar}
                    onChange={(e) => setFormData((p) => ({ ...p, description_ar: e.target.value }))}
                    className="w-full min-h-28 p-4 rounded-xl border border-line bg-raised font-bold text-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent/10 transition-all"
                    placeholder={t("productBundles.bundleDescPlaceholder")}
                  />
                </label>
              </div>

              {/*
                The validity window. The catalog's offer form owned these and this
                page did not, so an offer created here kept whatever dates the
                other page happened to leave — usually none.
              */}
              <div className="space-y-3">
                <span className="text-[10px] font-black text-content-secondary">{t("productBundles.validityPeriod")}</span>
                <div className="grid grid-cols-2 gap-3">
                  <label className="block space-y-1.5">
                    <span className="text-xs font-black text-content">{t("productBundles.fromDate")}</span>
                    <Input
                      type="date"
                      value={formData.startDate}
                      onChange={(e) => setFormData((p) => ({ ...p, startDate: e.target.value }))}
                      className="h-12 rounded-xl font-bold border-line bg-raised"
                    />
                  </label>
                  <label className="block space-y-1.5">
                    <span className="text-xs font-black text-content">{t("productBundles.toDate")}</span>
                    <Input
                      type="date"
                      value={formData.endDate}
                      onChange={(e) => setFormData((p) => ({ ...p, endDate: e.target.value }))}
                      className="h-12 rounded-xl font-bold border-line bg-raised"
                    />
                  </label>
                </div>
                {formData.startDate && formData.endDate && formData.endDate < formData.startDate && (
                  <p className="text-[11px] font-bold text-danger">{t("productBundles.invalidDateRange")}</p>
                )}
              </div>

              <div className="p-5 sm:p-6 rounded-[1.6rem] bg-success-soft/50 border border-success/15 space-y-4">
                <h4 className="font-black text-success flex items-center gap-2 text-sm">
                  <Tag size={16} /> {t("productBundles.pricing")}
                </h4>
                <div className="flex items-center justify-between bg-raised p-3.5 rounded-xl border border-line">
                  <span className="text-xs font-black text-content-secondary">{t("productBundles.totalPrice")}</span>
                  <span className="text-base font-black text-content tabular-nums">{formatCurrency(totalPrice)}</span>
                </div>
                <label className="block space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black text-content">{t("productBundles.proposedPrice")}</span>
                    {discountPreview !== null && (
                      <Badge variant="success" className="rounded-full font-black text-[10px]">{t("productBundles.discount", { discount: discountPreview })}</Badge>
                    )}
                    {isPriceInvalid && <Badge variant="danger" className="rounded-full text-[10px]">{t("productBundles.priceExceeds")}</Badge>}
                  </div>
                  <div className="relative">
                    <Input
                      type="number"
                      min={1}
                      value={formData.offer_price}
                      onChange={(e) => setFormData((p) => ({ ...p, offer_price: e.target.value }))}
                      className={cn(
                        "h-14 rounded-xl font-black text-xl tabular-nums ps-4 pe-14 bg-raised",
                        isPriceInvalid ? "border-danger focus:border-danger text-danger" : "border-line focus:border-accent",
                      )}
                      placeholder="0.00"
                    />
                    <div className={cn("absolute end-4 top-1/2 -translate-y-1/2 font-black text-sm", isPriceInvalid ? "text-danger" : "text-content-secondary")}>{currencyLabel()}</div>
                  </div>
                  {isPriceInvalid && <p className="text-[11px] font-bold text-danger">{t("productBundles.priceExceedsMsg", { total: formatCurrency(totalPrice) })}</p>}
                  {!isPriceInvalid && !isPriceEmpty && totalPrice === 0 && (
                    <p className="text-[11px] font-bold text-content-secondary">{t("productBundles.noProductsHint")}</p>
                  )}
                </label>
              </div>

              {/* quick stats inside modal */}
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl bg-sunken border border-line p-3 flex items-center gap-2.5">
                  <div className="h-8 w-8 rounded-lg bg-raised border border-line flex items-center justify-center text-content-secondary">
                    <Package size={14} />
                  </div>
                  <div>
                    <div className="text-[10px] font-black text-content-secondary uppercase">{t("productBundles.products")}</div>
                    <div className="text-sm font-black text-content tabular-nums">{formatNumber(formData.products.length)}</div>
                  </div>
                </div>
                <div className="rounded-xl bg-sunken border border-line p-3 flex items-center gap-2.5">
                  <div className="h-8 w-8 rounded-lg bg-raised border border-line flex items-center justify-center text-accent">
                    <Tag size={14} />
                  </div>
                  <div>
                    <div className="text-[10px] font-black text-content-secondary uppercase">{t("productBundles.value")}</div>
                    <div className="text-sm font-black text-content tabular-nums">{formatCurrency(totalPrice)}</div>
                  </div>
                </div>
              </div>
            </div>

            {/* Left: selected + available */}
            <div className="lg:col-span-7 flex flex-col gap-6 min-h-[380px]">
              <div className="flex-1 border border-line rounded-[1.6rem] bg-sunken/40 overflow-hidden flex flex-col">
                <div className="p-4 bg-raised border-b border-line flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <div className="h-8 w-8 rounded-xl bg-accent-soft text-accent flex items-center justify-center font-black text-xs border border-accent/10">
                      {formData.products.length}
                    </div>
                    <span className="font-black text-content text-sm">{t("productBundles.selectedProducts")}</span>
                  </div>
                  {totalPrice > 0 && (
                    <span className="hidden sm:inline text-[10px] font-black text-content-secondary bg-sunken px-3 py-1.5 rounded-full border border-line tabular-nums">
                      {t("productBundles.actualPrice", { price: formatCurrency(totalPrice) })}
                    </span>
                  )}
                </div>

                <div className="flex-1 overflow-y-auto p-4 space-y-3 custom-scrollbar min-h-[160px] max-h-[320px]">
                  {formData.products.length > 0 ? (
                    <AnimatePresence>
                      {formData.products.map((p) => (
                        <motion.div
                          layout
                          initial={{ opacity: 0, x: -12 }}
                          animate={{ opacity: 1, x: 0 }}
                          exit={{ opacity: 0, scale: 0.96 }}
                          key={p.product_id}
                          className="bg-raised p-3.5 rounded-2xl border border-line flex items-center justify-between gap-3 shadow-sm"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="h-9 w-9 rounded-xl bg-sunken border border-line flex items-center justify-center text-content-secondary shrink-0">
                              <Package size={16} />
                            </div>
                            <div className="min-w-0">
                              <div className="text-sm font-black text-content truncate">{p.name}</div>
                              <div className="text-[10px] font-bold text-content-secondary tabular-nums">{t("productBundles.unitPrice", { price: formatCurrency(p.price) })}</div>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <div className="flex items-center gap-1 bg-sunken p-1 rounded-xl border border-line">
                              <Button
                                size="icon"
                                variant="ghost"
                                onClick={() => {
                                  const newQty = Math.max(1, Number(p.quantity) - 1);
                                  setFormData((prev) => ({
                                    ...prev,
                                    products: prev.products.map((x) => (x.product_id === p.product_id ? { ...x, quantity: newQty } : x)),
                                  }));
                                }}
                                className="h-7 w-7 rounded-lg"
                              >
                                -
                              </Button>
                              <Input
                                type="number"
                                value={p.quantity}
                                min={1}
                                onChange={(e) => {
                                  const val = Math.max(1, Number(e.target.value) || 1);
                                  setFormData((prev) => ({
                                    ...prev,
                                    products: prev.products.map((x) => (x.product_id === p.product_id ? { ...x, quantity: val } : x)),
                                  }));
                                }}
                                className="w-12 h-7 p-0 border-none bg-transparent text-center font-black text-xs"
                              />
                              <Button
                                size="icon"
                                variant="ghost"
                                onClick={() => {
                                  const newQty = Number(p.quantity) + 1;
                                  setFormData((prev) => ({
                                    ...prev,
                                    products: prev.products.map((x) => (x.product_id === p.product_id ? { ...x, quantity: newQty } : x)),
                                  }));
                                }}
                                className="h-7 w-7 rounded-lg"
                              >
                                +
                              </Button>
                            </div>
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => handleRemoveProduct(p.product_id)}
                              className="h-9 w-9 text-danger hover:bg-danger-soft hover:text-danger rounded-xl"
                            >
                              <Trash2 size={16} />
                            </Button>
                          </div>
                        </motion.div>
                      ))}
                    </AnimatePresence>
                  ) : (
                    <div className="h-full flex flex-col items-center justify-center text-content-secondary gap-3 py-8 opacity-60">
                      <div className="p-5 rounded-full bg-raised border border-line">
                        <Archive size={32} strokeWidth={1.4} />
                      </div>
                      <span className="text-xs font-black text-center max-w-[22ch]">{t("productBundles.selectProduct")}</span>
                    </div>
                  )}
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-black text-content-secondary">{t("productBundles.availableProducts")}</span>
                  <span className="text-[10px] font-bold text-content-secondary tabular-nums">{t("productBundles.availableCount", { count: availableProducts.length })}</span>
                </div>
                <div className="relative">
                  <Search className="absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-content-tertiary" aria-hidden />
                  <Input
                    value={pickerSearch}
                    onChange={(e) => setPickerSearch(e.target.value)}
                    placeholder={t("productBundles.pickerSearchPlaceholder")}
                    aria-label={t("productBundles.pickerSearchPlaceholder")}
                    className="h-10 rounded-xl border-line bg-raised ps-9 text-xs font-bold"
                  />
                </div>
                <div
                  ref={pickerScrollRef}
                  className="max-h-56 overflow-y-auto custom-scrollbar p-1"
                  style={{ contain: "layout paint" }}
                >
                  {pickerProducts.length > 0 ? (
                    <div
                      style={{
                        height: `${pickerVirtualizer.getTotalSize()}px`,
                        width: "100%",
                        position: "relative",
                      }}
                    >
                      {pickerVirtualizer.getVirtualItems().map((virtualRow) => (
                        // Positioning + measurement live on this plain wrapper:
                        // framer-motion owns `transform` on the buttons inside,
                        // which would overwrite the virtualizer's translateY.
                        <div
                          key={virtualRow.index}
                          data-index={virtualRow.index}
                          ref={pickerVirtualizer.measureElement}
                          style={{
                            position: "absolute",
                            top: 0,
                            left: 0,
                            right: 0,
                            transform: `translateY(${virtualRow.start}px)`,
                          }}
                        >
                          <div className="grid grid-cols-2 md:grid-cols-3 gap-2.5 pb-2.5">
                            {(pickerRows[virtualRow.index] ?? []).map((p) => {
                      const qty = Number(p.quantity || 0);
                      const threshold = Number(p.min_quantity_alert || 0);
                      const sell = Number(p.sell_price || 0);
                      const cost = Number(p.cost_price || 0);
                      const margin =
                        sell > 0 && cost > 0 && cost < sell
                          ? Math.round(((sell - cost) / sell) * 100)
                          : null;
                      return (
                        <motion.button
                          whileHover={{ scale: 1.01 }}
                          whileTap={{ scale: 0.98 }}
                          key={p.id}
                          onClick={() => handleAddProductToBundle(p)}
                          className="p-3.5 text-start rounded-2xl border border-line bg-raised hover:bg-sunken hover:border-accent/20 transition-all shadow-sm hover:shadow-md group flex flex-col gap-2 min-h-[84px]"
                        >
                          <div className="text-[11px] font-black text-content line-clamp-2 leading-tight group-hover:text-accent transition-colors min-h-[28px]">
                            {p.name}
                          </div>
                          <div className="flex items-center justify-between mt-auto gap-2">
                            <span className="text-[10px] font-black text-success tabular-nums truncate">{formatCurrency(p.sell_price)}</span>
                            <span className="h-6 w-6 rounded-lg bg-sunken border border-line text-content-secondary flex items-center justify-center group-hover:bg-accent group-hover:text-white group-hover:border-accent transition-all shrink-0">
                              <Plus size={12} strokeWidth={3} />
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {qty <= 0 ? (
                              <span className="rounded-full border border-danger-line bg-danger-bg px-1.5 py-0.5 text-[9px] font-black text-danger">
                                {t("productBundles.stockOut")}
                              </span>
                            ) : threshold > 0 && qty <= threshold ? (
                              <span className="rounded-full border border-warning-line bg-warning-bg px-1.5 py-0.5 text-[9px] font-black text-warning-content">
                                {t("productBundles.stockLow")}
                              </span>
                            ) : null}
                            {margin !== null && (
                              <span className="rounded-full border border-line bg-sunken px-1.5 py-0.5 text-[9px] font-black tabular-nums text-content-secondary">
                                {t("productBundles.marginPct", { pct: margin })}
                              </span>
                            )}
                          </div>
                        </motion.button>
                      );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="py-8 flex flex-col items-center gap-2 text-content-secondary">
                      {availableProducts.length > 0 ? <Search size={20} /> : <CheckCircle2 size={20} />}
                      <span className="text-xs font-bold">
                        {availableProducts.length > 0
                          ? t("productBundles.noResults")
                          : t("productBundles.allAdded")}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/*
                The services this offer covers. The catalog's offer form owned
                these and this page did not, so an offer created here lost its
                services to the other page. One page now owns the whole offer.
              */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-black text-content-secondary">{t("productBundles.serviceIncluded")}</span>
                  <span className="text-[10px] font-bold text-content-secondary tabular-nums">
                    {t("productBundles.selectedCount", { count: formData.serviceIds.length })}
                  </span>
                </div>
                {services.length > 0 ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-44 overflow-y-auto custom-scrollbar p-1 border border-line rounded-2xl">
                    {services.map((s) => {
                      const selected = formData.serviceIds.includes(s.id);
                      return (
                        <label
                          key={s.id}
                          className={cn(
                            "flex items-center justify-between gap-3 p-3 rounded-xl border cursor-pointer transition-colors",
                            selected
                              ? "bg-accent-soft border-accent/30"
                              : "bg-raised border-line hover:border-accent/20",
                          )}
                        >
                          <span className="min-w-0">
                            <span className="block text-xs font-black truncate">{s.name_ar || s.name}</span>
                            {s.duration_minutes ? (
                              <span className="block text-[10px] font-bold opacity-70">{t("productBundles.duration", { duration: s.duration_minutes })}</span>
                            ) : null}
                          </span>
                          <input
                            type="checkbox"
                            className="h-4 w-4 accent-primary shrink-0"
                            checked={selected}
                            onChange={() => handleToggleService(s.id)}
                          />
                        </label>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-xs font-bold text-content-secondary">{t("productBundles.noServices")}</p>
                )}
                <p className="text-[10px] font-bold leading-relaxed text-content-secondary">
                  {t("productBundles.validationError")}
                </p>
              </div>
            </div>
          </div>

          <DialogFooter className="p-6 sm:p-8 border-t border-line bg-sunken/30 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4 shrink-0">
            <div className="flex flex-col sm:flex-row gap-3 sm:items-center">
              <label className="flex items-center gap-2.5 cursor-pointer group">
                <div
                  className={cn(
                    "h-5 w-5 rounded-md border-2 flex items-center justify-center transition-all shrink-0",
                    formData.is_public ? "bg-accent border-accent" : "bg-raised border-line",
                  )}
                >
                  {formData.is_public && <CheckCircle2 size={12} className="text-white" />}
                </div>
                <input
                  type="checkbox"
                  className="hidden"
                  checked={!!formData.is_public}
                  onChange={(e) => setFormData((p) => ({ ...p, is_public: e.target.checked }))}
                />
                <span className="text-xs font-black text-content group-hover:text-accent transition-colors flex items-center gap-1">
                  <Globe size={12} /> {t("productBundles.publishInWebsite")}
                </span>
              </label>
              <label className="flex items-center gap-2.5 cursor-pointer group">
                <div
                  className={cn(
                    "h-5 w-5 rounded-md border-2 flex items-center justify-center transition-all shrink-0",
                    formData.is_active ? "bg-success border-success" : "bg-raised border-line",
                  )}
                >
                  {formData.is_active && <CheckCircle2 size={12} className="text-white" />}
                </div>
                <input
                  type="checkbox"
                  className="hidden"
                  checked={!!formData.is_active}
                  onChange={(e) => setFormData((p) => ({ ...p, is_active: e.target.checked }))}
                />
                <span className="text-xs font-black text-content group-hover:text-success transition-colors flex items-center gap-1">
                  {formData.is_active ? <Eye size={12} /> : <Archive size={12} />} {formData.is_active ? t("productBundles.active") : t("productBundles.inactive")}
                </span>
              </label>
            </div>

            <div className="flex gap-2.5 sm:justify-end">
              <Button
                variant="ghost"
                onClick={() => setIsModalOpen(false)}
                className="flex-1 sm:flex-none h-11 px-6 rounded-xl font-black border border-transparent hover:border-line bg-raised"
              >
                {t("productBundles.cancel")}
              </Button>
              <Button
                loading={saving}
                onClick={handleSave}
                disabled={isPriceInvalid || isPriceEmpty}
                className="flex-1 sm:flex-none h-11 px-8 rounded-xl font-black disabled:opacity-50"
              >
                {editingId ? t("productBundles.updateBundle") : t("productBundles.saveBundle")}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
