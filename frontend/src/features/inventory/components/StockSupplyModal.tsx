import { motion, AnimatePresence } from "framer-motion";
import { Plus, Database, AlertTriangle } from "lucide-react";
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
import { Switch } from "@/components/ui/switch";
import { currencyLabel } from "@/lib/core/currency";
import {
  FormField,
  formatCount,
  formatQuantity,
  getAvailablePacks,
} from "@/features/inventory";
import type {
  InventoryProduct,
  StockFormData,
} from "@/features/inventory";

export interface StockSupplyModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingProduct: InventoryProduct | null;
  stockUnitValue: string;
  stockUnitShortLabel: string;
  stockFormData: StockFormData;
  setStockFormData: React.Dispatch<React.SetStateAction<StockFormData>>;
  showPriceAlert: boolean;
  newSellPrice: string;
  setNewSellPrice: React.Dispatch<React.SetStateAction<string>>;
  saving: boolean;
  onConfirmSupply: () => void;
  onUpdateSellPrice: () => void;
  isManagement: boolean;
}

export function StockSupplyModal({
  open,
  onOpenChange,
  editingProduct,
  stockUnitValue,
  stockUnitShortLabel,
  stockFormData,
  setStockFormData,
  showPriceAlert,
  newSellPrice,
  setNewSellPrice,
  saving,
  onConfirmSupply,
  onUpdateSellPrice,
  isManagement,
}: StockSupplyModalProps) {
  const { t } = useTranslation("owner");
  const inputClass =
    "h-11 rounded-2xl border-line bg-sunken font-bold text-content transition-colors placeholder:text-content-disabled focus-visible:border-line-accent focus-visible:ring-2 focus-visible:ring-accent/30 sm:h-12";
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg rounded-3xl border-line bg-raised p-0 shadow-elev4">
        <DialogHeader className="border-b border-line p-4 pb-3 sm:p-5">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-success/10 sm:h-11 sm:w-11">
              <Plus size={18} className="text-success" aria-hidden />
            </div>
            <div className="min-w-0">
              <DialogTitle className="font-display text-base font-bold text-content sm:text-lg">
                {t("inventory.modal.supplyTitle")}
              </DialogTitle>
              <DialogDescription className="truncate text-label-sm font-medium text-content-tertiary">
                {editingProduct?.name}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>
        <div className="max-h-[65vh] space-y-4 overflow-y-auto p-4 sm:space-y-5 sm:p-5">
          <AnimatePresence mode="wait" initial={false}>
            {!showPriceAlert ? (
              <motion.div key="supply-form" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }} className="space-y-4">
                <div className="rounded-2xl border border-line bg-inset p-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <p className="text-[8px] font-bold text-content-tertiary">{t("inventory.modal.currentBalance")}</p>
                      <p className="text-xs font-black tabular-nums text-content">
                        {editingProduct?.weight
                          ? `${formatCount(getAvailablePacks(editingProduct))} ${t("inventory.modal.pack")}`
                          : formatQuantity(editingProduct?.quantity || 0, stockUnitValue)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[8px] font-bold text-content-tertiary">{t("inventory.modal.packSize")}</p>
                      <p className="text-xs font-black tabular-nums text-content">
                        {editingProduct?.weight ? `${formatCount(editingProduct.weight)} ${stockUnitShortLabel}` : "---"}
                      </p>
                    </div>
                  </div>
                </div>
                {/* Different supplier pack → register a new line, don't merge */}
                <div className="space-y-2 rounded-2xl border border-line bg-sunken/60 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-label-sm font-black text-content">{t("inventory.modal.newPackTitle")}</p>
                      <p className="text-[8px] font-bold leading-snug text-content-tertiary">{t("inventory.modal.newPackHint")}</p>
                    </div>
                    <Switch checked={stockFormData.newPack} onCheckedChange={(v) => setStockFormData((p) => ({ ...p, newPack: v }))} className="data-[state=checked]:bg-accent focus-visible:ring-2 focus-visible:ring-accent/50" aria-label={t("inventory.modal.newPackTitle")} />
                  </div>
                  {stockFormData.newPack && (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <FormField label={t("inventory.modal.newPackWeight", { unit: stockUnitShortLabel })}>
                        <Input type="number" value={stockFormData.newPackWeight} onChange={(e) => setStockFormData((p) => ({ ...p, newPackWeight: e.target.value }))} placeholder="500" className={`${inputClass} bg-raised sm:h-11`} />
                      </FormField>
                      <FormField label={t("inventory.modal.newPackName")}>
                        <Input value={stockFormData.newPackName} onChange={(e) => setStockFormData((p) => ({ ...p, newPackName: e.target.value }))} placeholder={t("inventory.modal.newPackNamePlaceholder", { name: editingProduct?.name || "" })} className={`${inputClass} bg-raised sm:h-11`} />
                      </FormField>
                    </div>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <FormField label={t("inventory.modal.qtyPacks")}>
                    <div className="relative">
                      <Input type="number" data-testid="stock-amount" value={stockFormData.amount} onChange={(e) => setStockFormData((p) => ({ ...p, amount: e.target.value }))} className={`${inputClass} ps-10 font-black tabular-nums sm:ps-12`} />
                      <span aria-hidden className="absolute start-3 top-1/2 -translate-y-1/2 text-[8px] font-black text-content-tertiary sm:start-4">{t("inventory.modal.pack")}</span>
                    </div>
                  </FormField>
                  <FormField label={t("inventory.modal.supplier")}>
                    <Input value={stockFormData.note} onChange={(e) => setStockFormData((p) => ({ ...p, note: e.target.value }))} placeholder={t("inventory.modal.supplierPlaceholder")} className={inputClass} />
                  </FormField>
                </div>
                <div className="flex items-center justify-between gap-2 rounded-2xl border border-line bg-inset p-3">
                  <div className="flex min-w-0 items-center gap-2">
                    <Database size={16} className="shrink-0 text-success" aria-hidden />
                    <div className="min-w-0">
                      <div className="text-label-sm font-black text-content">{t("inventory.modal.recordExpense")}</div>
                      <div className="text-[8px] font-bold text-content-tertiary">{t("inventory.modal.recordExpenseHint")}</div>
                    </div>
                  </div>
                  {isManagement ? (
                    <Switch checked={stockFormData.create_expense} onCheckedChange={(v) => setStockFormData((p) => ({ ...p, create_expense: v }))} className="data-[state=checked]:bg-success focus-visible:ring-2 focus-visible:ring-accent/50" aria-label={t("inventory.modal.recordExpense")} />
                  ) : (
                    <span className="max-w-[150px] shrink-0 rounded-lg bg-sunken px-2 py-1.5 text-center text-label-sm font-black leading-tight text-content-tertiary" title={t("inventory.modal.recordExpenseManagementOnly")}>
                      {t("inventory.modal.recordExpenseManagementOnly")}
                    </span>
                  )}
                </div>
                <FormField label={t("inventory.modal.purchasePrice")}>
                  <div className="relative">
                    <Input type="number" value={stockFormData.purchase_price} onChange={(e) => setStockFormData((p) => ({ ...p, purchase_price: e.target.value }))} placeholder={String(editingProduct?.cost_price || "0.00")} className={`${inputClass} ps-10 font-black tabular-nums text-success-content sm:ps-12`} />
                    <span aria-hidden className="absolute start-3 top-1/2 -translate-y-1/2 text-[8px] font-black text-content-tertiary sm:start-4">{currencyLabel()}</span>
                  </div>
                </FormField>
              </motion.div>
            ) : (
              <motion.div key="price-alert" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }} className="space-y-4">
                <div className="rounded-2xl border border-warning-line bg-warning-bg p-5 text-center">
                  <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-warning/15"><AlertTriangle size={24} className="text-warning-content" aria-hidden /></div>
                  <h3 className="font-display text-base font-bold text-warning-content sm:text-lg">{t("inventory.modal.costChanged")}</h3>
                  <p className="mt-2 text-xs font-bold text-content-secondary">{t("inventory.modal.costChangedDesc")}</p>
                </div>
                <FormField label={t("inventory.modal.newSellPrice")}>
                  <div className="relative">
                    <Input type="number" value={newSellPrice} onChange={(e) => setNewSellPrice(e.target.value)} className={`${inputClass} border-line-accent/50 bg-accent/5 ps-10 font-black tabular-nums text-content-accent sm:ps-12`} autoFocus />
                    <span aria-hidden className="absolute start-3 top-1/2 -translate-y-1/2 text-[8px] font-black text-content-tertiary sm:start-4">{currencyLabel()}</span>
                  </div>
                </FormField>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
        <DialogFooter className="gap-2 border-t border-line bg-inset p-4 sm:p-5">
          {!showPriceAlert ? (
            <>
              <Button variant="secondary" onClick={() => onOpenChange(false)} className="h-11 rounded-2xl px-5 text-sm focus-visible:ring-2 focus-visible:ring-accent/50">{t("inventory.modal.cancel")}</Button>
              <Button loading={saving} onClick={onConfirmSupply} data-testid="stock-confirm" className="h-11 rounded-2xl px-6 text-sm focus-visible:ring-2 focus-visible:ring-accent/50">{t("inventory.modal.confirmSupply")}</Button>
            </>
          ) : (
            <>
              <Button variant="secondary" onClick={() => onOpenChange(false)} className="h-11 rounded-2xl px-5 text-sm focus-visible:ring-2 focus-visible:ring-accent/50">{t("inventory.modal.skip")}</Button>
              <Button loading={saving} onClick={onUpdateSellPrice} className="h-11 rounded-2xl bg-warning px-6 text-sm text-zinc-950 hover:bg-warning/90 focus-visible:ring-2 focus-visible:ring-warning/50">{t("inventory.modal.updatePrice")}</Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default StockSupplyModal;
