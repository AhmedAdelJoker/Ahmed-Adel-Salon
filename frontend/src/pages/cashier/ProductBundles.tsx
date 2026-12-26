import { useEffect, useRef, useState } from "react";
import { Gift, RotateCcw, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useSearchParams } from "react-router-dom";
import { EmptyState } from "@/components/shared/EmptyState";
import ConfirmDialog from "@/components/shared/ConfirmDialog";
import { PageShell } from "@/components/shared/PageShell";
import { InventorySubNav } from "@/features/inventory";
import { PageHeader, PremiumCard, SkeletonCard } from "@/components/shared/PremiumUI";
import { Pagination, createPaginationState } from "@/components/shared/Pagination";
import {
  BundleCard,
  BundleFilters,
  BundleFormDialog,
  BundleStats,
} from "@/features/product-bundles/components";
import { useProductBundles } from "@/features/product-bundles/hooks/useProductBundles";
import type { OfferRow } from "@/features/product-bundles/hooks/useProductBundles";
import { useTranslation } from "react-i18next";

const BUNDLE_STATUSES = ["all", "active", "inactive", "public", "archived"] as const;
const PAGE_SIZE = 12;

export default function ProductBundles() {
  const { t, i18n } = useTranslation("owner");
  const [searchParams, setSearchParams] = useSearchParams();
  const [searchTerm, setSearchTerm] = useState(() => searchParams.get("q") ?? "");
  const [statusFilter, setStatusFilter] = useState<string>(() => {
    const status = searchParams.get("status") ?? "all";
    return (BUNDLE_STATUSES as readonly string[]).includes(status) ? status : "all";
  });
  const [page, setPage] = useState(() => {
    const parsed = Number(searchParams.get("page") ?? 1);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : 1;
  });
  const {
    offers,
    offerSummary,
    total,
    totalPages,
    services,
    loading,
    refreshing,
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
    restoringId,
    openCreate,
    openEdit,
    openDuplicate,
    handleImageUpload,
    handleAddProductToBundle,
    handleRemoveProduct,
    handleToggleService,
    handleSave,
    handleDeleteOffer,
    handleRestoreOffer,
    handleToggleActive,
    handlePickerSearch,
    handleServiceSearch,
  } = useProductBundles({ searchTerm, statusFilter, page, pageSize: PAGE_SIZE });

  // Keep search/status shareable and restorable via Back, like /inventory.
  useEffect(() => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (searchTerm.trim()) next.set("q", searchTerm.trim());
        else next.delete("q");
        if (statusFilter !== "all") next.set("status", statusFilter);
        else next.delete("status");
        if (page > 1) next.set("page", String(page));
        else next.delete("page");
        return next;
      },
      { replace: true },
    );
  }, [searchTerm, statusFilter, page, setSearchParams]);

  // A new search/status starts again at page 1 (skip the mount pass so a
  // deep-linked ?page=3 is honoured).
  const filtersMountedRef = useRef(false);
  useEffect(() => {
    if (!filtersMountedRef.current) {
      filtersMountedRef.current = true;
      return;
    }
    setPage(1);
  }, [searchTerm, statusFilter]);

  // Archiving/restoring can shrink the result set under the current page.
  useEffect(() => {
    if (!loading && page > totalPages) setPage(totalPages);
  }, [loading, page, totalPages]);

  const [deleteTarget, setDeleteTarget] = useState<OfferRow | null>(null);
  const [deleting, setDeleting] = useState(false);

  // `total` is the server count for the active filter; the summary gives
  // the unfiltered catalogue total for the count pill's denominator.
  const totalForFilter =
    statusFilter === "archived"
      ? (offerSummary?.archived ?? total)
      : (offerSummary?.total ?? total);

  const hasActiveFilters = searchTerm.trim() !== "" || statusFilter !== "all";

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

  // loading skeletons (initial)
  if (loading) {
    return (
      <PageShell>
        <PageHeader
          title={t("productBundles.title")}
          subtitle={t("productBundles.subtitle")}
          badge={t("productBundles.badge")}
          icon={Gift}
        />
        <InventorySubNav />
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
      </PageShell>
    );
  }

  return (
    <PageShell>
      <PageHeader
        title={t("productBundles.title")}
        subtitle={t("productBundles.subtitle2")}
        badge={t("productBundles.badge2")}
        icon={Gift}
        actions={
          <Button
            onClick={openCreate}
            data-testid="bundle-create"
            className="h-11 rounded-xl px-5 font-bold shadow-lg shadow-accent/20"
          >
            <Gift size={16} className="ms-1.5" /> {t("productBundles.createBundle")}
          </Button>
        }
      />
      <InventorySubNav />

      <BundleStats offers={offers} summary={offerSummary} />

      <BundleFilters
        searchTerm={searchTerm}
        onSearchChange={setSearchTerm}
        statusFilter={statusFilter}
        onStatusChange={setStatusFilter}
        filteredCount={total}
        totalCount={totalForFilter}
        hasActiveFilters={hasActiveFilters}
        onReset={handleResetFilters}
      />

      {/* Grid: one server page for the current search/status. */}
      {offers.length > 0 ? (
        <div
          aria-busy={refreshing}
          className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6"
        >
          {offers.map((offer) => (
            <BundleCard
              key={offer.id}
              offer={offer}
              toggling={togglingId === offer.id}
              restoring={restoringId === offer.id}
              onEdit={openEdit}
              onDuplicate={openDuplicate}
              onDelete={setDeleteTarget}
              onRestore={handleRestoreOffer}
              onToggleActive={handleToggleActive}
            />
          ))}
        </div>
      ) : (
        <PremiumCard noPadding className="overflow-hidden">
          <div className="p-4 sm:p-6">
            {total === 0 && !hasActiveFilters ? (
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

      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(v) => !v && setDeleteTarget(null)}
        title={t("productBundles.archiveTitle")}
        description={deleteTarget ? t("productBundles.archiveDesc", { name: String(deleteTarget.name_ar || deleteTarget.name) }) : undefined}
        confirmText={t("productBundles.archiveConfirm")}
        cancelText={t("productBundles.deleteCancel")}
        variant="danger"
        loading={deleting}
        onConfirm={onConfirmDelete}
      />

      <BundleFormDialog
        open={isModalOpen}
        onOpenChange={setIsModalOpen}
        editingId={editingId}
        formData={formData}
        setFormData={setFormData}
        totalPrice={totalPrice}
        availableProducts={availableProducts}
        services={services}
        saving={saving}
        uploading={uploading}
        onImageUpload={handleImageUpload}
        onAddProduct={handleAddProductToBundle}
        onPickerSearch={handlePickerSearch}
        onServiceSearch={handleServiceSearch}
        onRemoveProduct={handleRemoveProduct}
        onToggleService={handleToggleService}
        onSave={handleSave}
      />
    </PageShell>
  );
}
