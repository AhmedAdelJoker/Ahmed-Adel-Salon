import { useEffect, useRef, useState } from "react";
import {
  Archive,
  CheckCircle2,
  Eye,
  Globe,
  Image as ImageIcon,
  Package,
  RefreshCw,
  Search,
  Sparkles,
  Tag,
  Trash2,
} from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn, formatCurrency, formatNumber } from "@/lib/core/utils";
import { staticURL } from "@/services/api";
import { currencyLabel } from "@/lib/core/currency";
import { BundleProductPicker } from "@/features/product-bundles/components/BundleProductPicker";
import type {
  BundleFormData,
  CatalogProduct,
  CatalogService,
} from "@/features/product-bundles/hooks/useProductBundles";

export interface BundleFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingId: number | string | null;
  formData: BundleFormData;
  setFormData: React.Dispatch<React.SetStateAction<BundleFormData>>;
  totalPrice: number;
  availableProducts: CatalogProduct[];
  services: CatalogService[];
  saving: boolean;
  uploading: boolean;
  onImageUpload: (event: React.ChangeEvent<HTMLInputElement>) => void;
  onAddProduct: (product: CatalogProduct) => void;
  onPickerSearch?: (query: string) => void;
  onServiceSearch?: (query: string) => void;
  onRemoveProduct: (id: number | string) => void;
  onToggleService: (id: number | string) => void;
  onSave: () => void;
}

/** Create/edit an offer: image, copy, validity, price, contents and visibility. */
export function BundleFormDialog({
  open,
  onOpenChange,
  editingId,
  formData,
  setFormData,
  totalPrice,
  availableProducts,
  services,
  saving,
  uploading,
  onImageUpload,
  onAddProduct,
  onPickerSearch,
  onServiceSearch,
  onRemoveProduct,
  onToggleService,
  onSave,
}: BundleFormDialogProps) {
  const { t } = useTranslation("owner");
  const imageInputRef = useRef<HTMLInputElement>(null);
  const [serviceSearch, setServiceSearch] = useState("");
  const serviceSearchMountedRef = useRef(false);

  useEffect(() => {
    if (!onServiceSearch) return;
    if (!serviceSearchMountedRef.current) {
      serviceSearchMountedRef.current = true;
      return;
    }
    onServiceSearch(serviceSearch);
  }, [onServiceSearch, serviceSearch]);

  const offerPriceNum = Number(formData.offer_price);
  const isPriceInvalid = !!formData.offer_price && totalPrice > 0 && offerPriceNum > totalPrice;
  const isPriceEmpty = !String(formData.offer_price || "").trim();
  const discountPreview =
    formData.offer_price && totalPrice > 0 && !isPriceInvalid
      ? Math.round(((totalPrice - offerPriceNum) / totalPrice) * 100)
      : null;

  const pickImage = () => imageInputRef.current?.click();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-5xl max-h-[95vh] overflow-hidden flex flex-col p-0 rounded-3xl border-line bg-raised shadow-2xl">
        <DialogHeader className="p-6 sm:p-8 border-b border-line bg-sunken/40 relative overflow-hidden shrink-0">
          <div className="absolute top-0 start-0 p-16 bg-accent/10 rounded-full -ms-12 -mt-12 blur-2xl pointer-events-none" />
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
              <span className="text-xs font-black text-content-secondary">{t("productBundles.visualIdentity")}</span>
              <div className="relative group aspect-[16/10] rounded-3xl border-2 border-dashed border-line bg-sunken/50 flex flex-col items-center justify-center transition-all hover:border-accent/30 overflow-hidden">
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
                        onClick={pickImage}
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
                  <button
                    type="button"
                    className="flex w-full flex-col items-center gap-3 text-content-secondary group-hover:text-accent transition-colors cursor-pointer p-6 text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
                    onClick={pickImage}
                  >
                    {uploading ? <RefreshCw className="h-9 w-9 animate-spin" /> : <ImageIcon className="h-9 w-9" />}
                    <span className="text-xs font-black">{t("productBundles.dropImage")}</span>
                    <span className="text-xs font-bold opacity-60">{t("productBundles.imageFormat")}</span>
                  </button>
                )}
                <input ref={imageInputRef} type="file" className="hidden" accept="image/*" onChange={onImageUpload} />
              </div>
            </div>

            <div className="space-y-4">
              <label className="block space-y-1.5">
                <span className="text-xs font-black text-content">{t("productBundles.bundleName")}</span>
                <Input
                  id="bundle-name"
                  data-testid="bundle-name"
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
              <span className="text-xs font-black text-content-secondary">{t("productBundles.validityPeriod")}</span>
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
                <p className="text-xs font-bold text-danger">{t("productBundles.invalidDateRange")}</p>
              )}
            </div>

            <div className="p-5 sm:p-6 rounded-3xl bg-success-soft/50 border border-success/15 space-y-4">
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
                    <Badge variant="success" className="rounded-full font-black text-xs">{t("productBundles.discount", { discount: discountPreview })}</Badge>
                  )}
                  {isPriceInvalid && <Badge variant="danger" className="rounded-full text-xs">{t("productBundles.priceExceeds")}</Badge>}
                </div>
                <div className="relative">
                  <Input
                    type="number"
                    min={1}
                    data-testid="bundle-offer-price"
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
                {isPriceInvalid && <p className="text-xs font-bold text-danger">{t("productBundles.priceExceedsMsg", { total: formatCurrency(totalPrice) })}</p>}
                {!isPriceInvalid && !isPriceEmpty && totalPrice === 0 && (
                  <p className="text-xs font-bold text-content-secondary">{t("productBundles.noProductsHint")}</p>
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
                  <div className="text-xs font-black text-content-secondary">{t("productBundles.products")}</div>
                  <div className="text-sm font-black text-content tabular-nums">{formatNumber(formData.products.length)}</div>
                </div>
              </div>
              <div className="rounded-xl bg-sunken border border-line p-3 flex items-center gap-2.5">
                <div className="h-8 w-8 rounded-lg bg-raised border border-line flex items-center justify-center text-accent">
                  <Tag size={14} />
                </div>
                <div>
                  <div className="text-xs font-black text-content-secondary">{t("productBundles.value")}</div>
                  <div className="text-sm font-black text-content tabular-nums">{formatCurrency(totalPrice)}</div>
                </div>
              </div>
            </div>
          </div>

          {/* Left: selected + available */}
          <div className="lg:col-span-7 flex flex-col gap-6 min-h-[380px]">
            <div className="flex-1 border border-line rounded-3xl bg-sunken/40 overflow-hidden flex flex-col">
              <div className="p-4 bg-raised border-b border-line flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="h-8 w-8 rounded-xl bg-accent-soft text-accent flex items-center justify-center font-black text-xs border border-accent/10">
                    {formData.products.length}
                  </div>
                  <span className="font-black text-content text-sm">{t("productBundles.selectedProducts")}</span>
                </div>
                {totalPrice > 0 && (
                  <span className="hidden sm:inline text-xs font-black text-content-secondary bg-sunken px-3 py-1.5 rounded-full border border-line tabular-nums">
                    {t("productBundles.actualPrice", { price: formatCurrency(totalPrice) })}
                  </span>
                )}
              </div>

              <div className="flex-1 overflow-y-auto p-4 space-y-3 custom-scrollbar min-h-[160px] max-h-[320px]">
                {formData.products.length > 0 ? (
                  <AnimatePresence>
                    {formData.products.map((p) => (
                      <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        key={p.product_id}
                        className="bg-raised p-3.5 rounded-2xl border border-line flex items-center justify-between gap-3 shadow-sm"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="h-9 w-9 rounded-xl bg-sunken border border-line flex items-center justify-center text-content-secondary shrink-0">
                            <Package size={16} />
                          </div>
                          <div className="min-w-0">
                            <div className="text-sm font-black text-content truncate">{p.name}</div>
                            <div className="text-xs font-bold text-content-secondary tabular-nums">{t("productBundles.unitPrice", { price: formatCurrency(p.price) })}</div>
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
                            onClick={() => onRemoveProduct(p.product_id)}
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

            <BundleProductPicker
              availableProducts={availableProducts}
              onAdd={onAddProduct}
              onSearchChange={onPickerSearch}
            />

            {/*
              The services this offer covers. The catalog's offer form owned
              these and this page did not, so an offer created here lost its
              services to the other page. One page now owns the whole offer.
            */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-black text-content-secondary">{t("productBundles.serviceIncluded")}</span>
                <span className="text-xs font-bold text-content-secondary tabular-nums">
                  {t("productBundles.selectedCount", { count: formData.serviceIds.length })}
                </span>
              </div>
              <div className="relative">
                <Search
                  className="absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-content-tertiary"
                  aria-hidden
                />
                <Input
                  value={serviceSearch}
                  onChange={(e) => setServiceSearch(e.target.value)}
                  placeholder={t("productBundles.pickerSearchPlaceholder")}
                  aria-label={t("productBundles.pickerSearchPlaceholder")}
                  className="h-10 rounded-xl border-line bg-raised ps-9 text-xs font-bold"
                />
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
                            <span className="block text-xs font-bold opacity-70">{t("productBundles.duration", { duration: s.duration_minutes })}</span>
                          ) : null}
                        </span>
                        <input
                          type="checkbox"
                          className="h-4 w-4 accent-primary shrink-0"
                          checked={selected}
                          onChange={() => onToggleService(s.id)}
                        />
                      </label>
                    );
                  })}
                </div>
              ) : (
                <p className="text-xs font-bold text-content-secondary">{t("productBundles.noServices")}</p>
              )}
              <p className="text-xs font-bold leading-relaxed text-content-secondary">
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
              onClick={() => onOpenChange(false)}
              className="flex-1 sm:flex-none h-11 px-6 rounded-xl font-black border border-transparent hover:border-line bg-raised"
            >
              {t("productBundles.cancel")}
            </Button>
            <Button
              loading={saving}
              onClick={onSave}
              data-testid="bundle-save"
              disabled={isPriceInvalid || isPriceEmpty}
              className="flex-1 sm:flex-none h-11 px-8 rounded-xl font-black disabled:opacity-50"
            >
              {editingId ? t("productBundles.updateBundle") : t("productBundles.saveBundle")}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default BundleFormDialog;
