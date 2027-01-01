import React, { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { SkeletonCard } from "@/components/shared/PremiumUI";
import InlineNotice from "@/components/shared/InlineNotice";


import {
  useCatalogData,
  useCatalogForms,
  CatalogHeader,
  ServicesPanel,
  CategoriesPanel,
  OffersPanel,
  ServiceFormModal,
  CategoryFormModal,
  OfferFormModal,
} from "@/features/catalog";

const ServicesManagement = ({ hideHeader = false, onDirtyChange }: { hideHeader?: boolean; onDirtyChange?: (dirty: boolean) => void }) => {
  const navigate = useNavigate();
  const { t } = useTranslation("owner");
  const [activeTab, setActiveTab] = useState("services");
  const [searchTerm, setSearchTerm] = useState("");

  /*
    `?tab=offers` used to open the second offer editor. Offers now live on
    /inventory/bundles, which owns the whole row, so send anyone holding the old
    URL there rather than leaving them on a page whose tab no longer exists.
  */
  useEffect(() => {
    if (activeTab === "offers") {
      navigate("/inventory/bundles", { replace: true });
    }
  }, [activeTab, navigate]);
  const {
    services,
    categories,
    products,
    servicesLoading,
    categoriesLoading,
    offersLoading,
    refreshing,
    refreshAllData,
    filteredServiceRows,
    filteredCategoryRows,
    filteredOfferRows,
    serviceSummary,
    pricing,
    loadError,
  } = useCatalogData(searchTerm);
  const {
    formData,
    setFormData,
    editingService,
    isModalOpen,
    setIsModalOpen,
    catForm,
    setCatForm,
    editingCat,
    isCatModalOpen,
    setIsCatModalOpen,
    offerForm,
    setOfferForm,
    editingOffer,
    isOfferModalOpen,
    setIsOfferModalOpen,
    deleteTarget,
    setDeleteTarget,
    isActionLoading,
    openCreateDialog,
    handleSubmit,
    startEdit,
    addIngredient,
    removeIngredient,
    updateIngredient,
    handleCatSubmit,
    startCatEdit,
    handleOfferSubmit,
    startOfferEdit,
    toggleOfferService,
    confirmDelete,
    duplicateService,
    bulkToggle,
  } = useCatalogForms(activeTab, refreshAllData);

  const serviceBaselineRef = useRef(JSON.stringify(formData));
  const categoryBaselineRef = useRef(JSON.stringify(catForm));
  const offerBaselineRef = useRef(JSON.stringify(offerForm));
  useEffect(() => {
    if (!isModalOpen) serviceBaselineRef.current = JSON.stringify(formData);
  }, [formData, isModalOpen]);
  useEffect(() => {
    if (!isCatModalOpen) categoryBaselineRef.current = JSON.stringify(catForm);
  }, [catForm, isCatModalOpen]);
  useEffect(() => {
    if (!isOfferModalOpen) offerBaselineRef.current = JSON.stringify(offerForm);
  }, [offerForm, isOfferModalOpen]);

  const formsDirty =
    JSON.stringify(formData) !== serviceBaselineRef.current ||
    JSON.stringify(catForm) !== categoryBaselineRef.current ||
    JSON.stringify(offerForm) !== offerBaselineRef.current;
  useEffect(() => {
    onDirtyChange?.(formsDirty || Boolean(isModalOpen || isCatModalOpen || isOfferModalOpen || deleteTarget));
  }, [formsDirty, isModalOpen, isCatModalOpen, isOfferModalOpen, deleteTarget, onDirtyChange]);

  const isInitialLoading = servicesLoading && categoriesLoading && offersLoading;
  const isTabLoading =
    (activeTab === "services" && servicesLoading) ||
    (activeTab === "categories" && categoriesLoading) ||
    (activeTab === "offers" && offersLoading);

  if (isInitialLoading)
    return (
      <div className={hideHeader ? "space-y-6" : "erp-page space-y-8 pb-12"}>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <SkeletonCard variant="stats" />
          <SkeletonCard variant="stats" />
          <SkeletonCard variant="stats" />
          <SkeletonCard variant="stats" />
        </div>
        <SkeletonCard variant="content" height={320} />
      </div>
    );

  return (
    <div className={hideHeader ? "space-y-6" : "erp-page space-y-8 pb-12"}>
      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title={t(
          deleteTarget?.type === "service"
            ? "catalog.confirm.title"
            : deleteTarget?.type === "category"
              ? "catalog.confirm.category"
              : "catalog.confirm.offer",
        )}
        description={t(
          deleteTarget?.type === "offer"
            ? "catalog.confirm.offerArchiveDescription"
            : "catalog.confirm.description",
        )}
        onConfirm={confirmDelete}
        loading={isActionLoading}
      />

      <CatalogHeader
        hideHeader={hideHeader}
        activeTab={activeTab}
        onTabChange={setActiveTab}
        searchTerm={searchTerm}
        onSearchChange={setSearchTerm}
        refreshing={refreshing}
        onRefresh={() => refreshAllData()}
        onCreate={openCreateDialog}
      />

      {/* Categories and offers used to fail silently, so an empty tab looked
          identical to "nothing configured yet". */}
      {loadError && (
        <InlineNotice tone="warning">
          {loadError || t("catalog.errors.load")}
        </InlineNotice>
      )}

      {isTabLoading ? (
        <SkeletonCard variant="content" height={320} />
      ) : (
        <>
          {/* ====== TAB: SERVICES ====== */}
          {activeTab === "services" && (
            <div id="catalog-panel-services" role="tabpanel" aria-labelledby="catalog-tab-services">
              <ServicesPanel
                summary={serviceSummary}
                rows={filteredServiceRows}
                onEdit={startEdit}
                onDelete={(id, version) =>
                  setDeleteTarget({ id, type: "service", version: version ?? null })
                }
                onDuplicate={duplicateService}
                onBulkToggle={bulkToggle}
                isBulkLoading={isActionLoading}
                pricing={pricing}
              />
            </div>
          )}

      {/* ====== TAB: CATEGORIES ====== */}
        {activeTab === "categories" && (
          <div id="catalog-panel-categories" role="tabpanel" aria-labelledby="catalog-tab-categories">
            <CategoriesPanel
              rows={filteredCategoryRows}
              onEdit={startCatEdit}
              onDelete={(id, version) =>
                setDeleteTarget({ id, type: "category", version: version ?? null })
              }
            />
          </div>
        )}

        {/* ====== TAB: OFFERS ====== */}
          {activeTab === "offers" && (
            <OffersPanel
              rows={filteredOfferRows}
              onEdit={startOfferEdit}
              onDelete={(id, version) =>
                setDeleteTarget({ id, type: "offer", version: version ?? null })
              }
            />
          )}
        </>
      )}

      <ServiceFormModal
        open={isModalOpen}
        onOpenChange={setIsModalOpen}
        editing={editingService}
        formData={formData}
        setFormData={setFormData}
        categories={categories}
        products={products}
        isActionLoading={isActionLoading}
        onSubmit={handleSubmit}
        onAddIngredient={addIngredient}
        onRemoveIngredient={removeIngredient}
        onUpdateIngredient={updateIngredient}
      />

      <CategoryFormModal
        open={isCatModalOpen}
        onOpenChange={setIsCatModalOpen}
        editing={editingCat}
        form={catForm}
        setForm={setCatForm}
        isActionLoading={isActionLoading}
        onSubmit={handleCatSubmit}
      />

      <OfferFormModal
        open={isOfferModalOpen}
        onOpenChange={setIsOfferModalOpen}
        editing={editingOffer}
        form={offerForm}
        setForm={setOfferForm}
        services={services}
        isActionLoading={isActionLoading}
        onSubmit={handleOfferSubmit}
        onToggleService={toggleOfferService}
      />
    </div>
  );
};

export default ServicesManagement;
