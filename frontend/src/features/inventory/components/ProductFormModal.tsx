import { Box, Save, Camera, X, Lock } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/core/utils";
import {
  FormField,
  NATIVE_SELECT_CLASS,
  TEXTAREA_CLASS,
  UNIT_OPTIONS,
  getUnitMeta,
  normalizeUnit,
} from "@/features/inventory";
import { currencyLabel } from "@/lib/core/currency";
import type {
  InventoryProductAny,
  ProductFormData,
} from "@/features/inventory";

export interface ProductFormModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingProduct: InventoryProductAny | null;
  formData: ProductFormData;
  setFormData: React.Dispatch<React.SetStateAction<ProductFormData>>;
  uniqueCategories: string[];
  imagePreview: string | null;
  staticBaseUrl: string;
  onClearImage: () => void;
  fileInputRef: React.RefObject<HTMLInputElement>;
  onImageFile: (file: File | null | undefined) => void;
  uploading: boolean;
  selectedUnitLabel: string;
  saving: boolean;
  onSave: () => void;
  isManagement: boolean;
}

/**
 * Consistent modal chrome: branded icon tile + title + description, stacked
 * form fields with the shared FormField rhythm, and a footer whose secondary
 * (Cancel) precedes the primary action.
 */
export function ProductFormModal({
  open,
  onOpenChange,
  editingProduct,
  formData,
  setFormData,
  uniqueCategories,
  imagePreview,
  staticBaseUrl,
  onClearImage,
  fileInputRef,
  onImageFile,
  uploading,
  selectedUnitLabel,
  saving,
  onSave,
  isManagement,
}: ProductFormModalProps) {
  const { t } = useTranslation("owner");
  const isEditing = !!editingProduct;
  const hasStock = Number(editingProduct?.quantity || 0) > 0;
  // Pack capacity is locked the moment the product holds real stock —
  // changing it would silently rewrite every pack count, reorder point and
  // re-order suggestion derived from it.
  const weightLocked = isEditing && hasStock;
  const inputClass =
    "h-11 rounded-2xl border-line bg-sunken font-bold text-content transition-colors placeholder:text-content-disabled focus-visible:border-line-accent focus-visible:ring-2 focus-visible:ring-accent/30 sm:h-12";
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl rounded-3xl border-line bg-raised p-0 shadow-elev4 sm:max-w-3xl">
        <DialogHeader className="border-b border-line p-4 pb-3 sm:p-5">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent/10 sm:h-11 sm:w-11">
              <Box size={18} className="text-accent" aria-hidden />
            </div>
            <div className="min-w-0">
              <DialogTitle className="font-display text-base font-bold text-content sm:text-lg">
                {isEditing ? t("inventory.modal.editProduct") : t("inventory.modal.newProduct")}
              </DialogTitle>
              <DialogDescription className="text-[10px] font-medium text-content-tertiary">
                {t("inventory.modal.productInfo")}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>
        <div className="max-h-[65vh] space-y-4 overflow-y-auto p-4 sm:space-y-5 sm:p-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField label={`${t("inventory.modal.name")}${editingProduct?.id && !isManagement ? ` ${t("inventory.modal.nameOwnerOnly")}` : ""}`}>
              <Input value={formData.name} onChange={(e) => setFormData((p) => ({ ...p, name: e.target.value }))} className={inputClass} placeholder={t("inventory.modal.namePlaceholder")} disabled={!!editingProduct?.id && !isManagement} />
            </FormField>
            <FormField label={t("inventory.modal.sku")}>
              <Input value={formData.sku} onChange={(e) => setFormData((p) => ({ ...p, sku: e.target.value }))} className={inputClass} placeholder={t("inventory.modal.skuPlaceholder")} />
            </FormField>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField label={t("inventory.modal.company")}>
              <Input value={formData.company_name} onChange={(e) => setFormData((p) => ({ ...p, company_name: e.target.value }))} className={inputClass} />
            </FormField>
            <FormField label={t("inventory.modal.category")}>
              <Input value={formData.category} onChange={(e) => setFormData((p) => ({ ...p, category: e.target.value }))} list="category-list" className={inputClass} />
              <datalist id="category-list">{uniqueCategories.map((c) => <option key={c} value={c} />)}</datalist>
            </FormField>
          </div>
          <FormField label={t("inventory.modal.images")}>
            <div className="flex items-center gap-3">
              {imagePreview ? (
                <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-2xl border border-line sm:h-20 sm:w-20">
                  <img src={imagePreview.startsWith("http") ? imagePreview : `${staticBaseUrl}${imagePreview}`} alt="" className="h-full w-full object-cover" onError={(e) => { e.currentTarget.style.display = "none"; }} />
                  <button type="button" onClick={onClearImage} className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 transition-opacity hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none motion-reduce:transition-none" aria-label={t("common.delete")}>
                    <X size={16} className="text-white" aria-hidden />
                  </button>
                </div>
              ) : (
                <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl border-2 border-dashed border-line bg-sunken sm:h-20 sm:w-20"><Camera size={20} className="text-content-tertiary" aria-hidden /></div>
              )}
              <div className="flex-1">
                <input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={(e) => { const file = e.target.files?.[0]; if (file) onImageFile(file); }} />
                <Button type="button" variant="outline" size="sm" className="h-9 rounded-xl text-[10px] font-black focus-visible:ring-2 focus-visible:ring-accent/50" onClick={() => fileInputRef.current?.click()} disabled={uploading}>
                  {uploading ? t("inventory.modal.uploading") : imagePreview ? t("inventory.modal.changeImage") : t("inventory.modal.uploadImage")}
                </Button>
                <p className="mt-1 text-[8px] font-bold text-content-tertiary">{t("inventory.modal.imageHint")}</p>
              </div>
            </div>
          </FormField>
          <FormField label={t("inventory.modal.description")}>
            <textarea className={cn(TEXTAREA_CLASS)} value={formData.description} onChange={(e) => setFormData((p) => ({ ...p, description: e.target.value }))} />
          </FormField>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <FormField label={t("inventory.modal.unit")}>
              <select value={normalizeUnit(formData.unit)} onChange={(e) => setFormData((p) => ({ ...p, unit: e.target.value }))} className={cn(NATIVE_SELECT_CLASS, "focus-visible:ring-2 focus-visible:ring-accent/50")}>
                {UNIT_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {getUnitMeta(o.value).label}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label={t("inventory.modal.sellPrice")}>
              <div className="relative">
                <Input type="number" value={formData.sell_price} onChange={(e) => setFormData((p) => ({ ...p, sell_price: e.target.value }))} className={cn(inputClass, "ps-10 font-black text-success-content tabular-nums sm:ps-12")} />
                <span aria-hidden className="absolute start-3 top-1/2 -translate-y-1/2 text-[8px] font-black text-content-tertiary sm:start-4">{currencyLabel()}</span>
              </div>
            </FormField>
            <FormField label={t("inventory.modal.packCost")}>
              <div className="relative">
                <Input type="number" value={formData.cost_price} onChange={(e) => setFormData((p) => ({ ...p, cost_price: e.target.value }))} className={cn(inputClass, "ps-10 tabular-nums sm:ps-12")} />
                <span aria-hidden className="absolute start-3 top-1/2 -translate-y-1/2 text-[8px] font-black text-content-tertiary sm:start-4">{currencyLabel()}</span>
              </div>
            </FormField>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField label={t("inventory.modal.packCapacity", { unit: selectedUnitLabel })}>
              <div className="relative">
                <Input type="number" value={formData.weight} onChange={(e) => setFormData((p) => ({ ...p, weight: e.target.value }))} className={cn(inputClass, "tabular-nums")} disabled={weightLocked} aria-disabled={weightLocked} />
                {weightLocked && (
                  <p className="mt-1 flex items-center gap-1 text-[8px] font-bold text-warning-content">
                    <Lock size={9} strokeWidth={2.5} aria-hidden /> {t("inventory.modal.packLockedHint")}
                  </p>
                )}
              </div>
            </FormField>
            <FormField label={t("inventory.modal.minAlert")}>
              <Input type="number" value={formData.min_quantity_alert} onChange={(e) => setFormData((p) => ({ ...p, min_quantity_alert: Number(e.target.value) }))} className={cn(inputClass, "border-danger/30 font-bold tabular-nums text-danger-content")} />
            </FormField>
          </div>
        </div>
        <DialogFooter className="gap-2 border-t border-line bg-inset p-4 sm:p-5">
          <Button variant="secondary" onClick={() => onOpenChange(false)} className="h-11 rounded-2xl px-5 text-sm focus-visible:ring-2 focus-visible:ring-accent/50">{t("inventory.modal.cancel")}</Button>
          <Button loading={saving} onClick={onSave} className="h-11 rounded-2xl px-6 text-sm focus-visible:ring-2 focus-visible:ring-accent/50"><Save size={14} className="me-1.5" aria-hidden /> {isEditing ? t("inventory.modal.save") : t("inventory.modal.add")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default ProductFormModal;
