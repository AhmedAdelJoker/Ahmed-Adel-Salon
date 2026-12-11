import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, PackageCheck, X } from "lucide-react";
import { toast } from "react-hot-toast";
import { useTranslation } from "react-i18next";
import api from "@/services/api";
import { normalizeListResponse } from "@/services/apiAdapter";
import { formatNumber, cn } from "@/lib/core/utils";
import { getUnitMeta } from "@/features/inventory";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export interface StockAdjustDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called after a successful adjustment so the page can refetch. */
  onAdjusted: () => void;
}

interface ProductRow {
  id: number;
  name: string;
  quantity: number | string;
  unit?: string;
  weight?: number | string | null;
  version?: number | null;
}

/**
 * Record a physical-count correction straight from the audit log.
 *
 * The backend keeps `adjust-stock` as an absolute set (the counted quantity
 * becomes the new balance, the delta is logged as an `adjust` movement).
 * Zero is a legitimate count -- an empty shelf is archived by the same rule
 * that supply and issue follow -- so it is accepted, not coerced to 1.
 */
export function StockAdjustDialog({
  open,
  onOpenChange,
  onAdjusted,
}: StockAdjustDialogProps) {
  const { t } = useTranslation("owner");
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(false);
  const [productId, setProductId] = useState<number | "">("");
  const [quantity, setQuantity] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setProductId("");
    setQuantity("");
    setNote("");
    setLoadingProducts(true);
    api
      .get("/products", {
        params: { is_archived: false, page_size: 1000, sort: "name" },
      })
      .then((res) => {
        const { items } = normalizeListResponse(res);
        const rows = (Array.isArray(items) ? items : [])
          .map((p: ProductRow) => ({
            id: Number(p.id),
            name: String(p.name ?? ""),
            quantity: p.quantity,
            unit: p.unit,
            weight: p.weight,
          }))
          .filter((p) => p.id > 0);
        setProducts(rows);
      })
      .catch(() => {
        toast.error(t("inventoryArchive.adjustFailed"));
        setProducts([]);
      })
      .finally(() => setLoadingProducts(false));
     
  }, [open]);

  const selected = useMemo(
    () => products.find((p) => p.id === productId),
    [products, productId],
  );
  const unit = getUnitMeta(selected?.unit ?? "g");
  const currentQty = Number(selected?.quantity ?? 0);
  const newQty = Number(quantity);
  const hasSelection = selected !== undefined;
  const isValid =
    hasSelection &&
    quantity.trim() !== "" &&
    Number.isFinite(newQty) &&
    newQty >= 0;
  const isNoop = isValid && newQty === currentQty;

  const handleSave = useCallback(async () => {
    if (!selected || !isValid || saving) return;
    if (isNoop) {
      toast.error(t("inventoryArchive.adjustNoop"));
      return;
    }
    try {
      setSaving(true);
      await api.post(`/products/${selected.id}/adjust-stock`, {
        amount: newQty,
        note: note.trim() || undefined,
        version: selected.version ?? undefined,
      });
      toast.success(t("inventoryArchive.adjustSuccess"));
      onOpenChange(false);
      onAdjusted();
    } catch (err) {
      const detail = (err as { response?: { data?: { detail?: unknown } } })
        ?.response?.data?.detail;
      toast.error(
        typeof detail === "string" && detail
          ? detail
          : t("inventoryArchive.adjustFailed"),
      );
    } finally {
      setSaving(false);
    }
  }, [selected, isValid, isNoop, newQty, note, onAdjusted, onOpenChange, saving, t]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md overflow-hidden rounded-2xl border-line bg-raised p-0 shadow-premium">
        <DialogHeader className="relative border-b border-line/40 bg-gradient-to-br from-accent to-accent-strong p-5 text-white">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/15 bg-white/10">
              <PackageCheck size={20} />
            </span>
            <div>
              <DialogTitle className="text-base font-black text-white sm:text-lg">
                {t("inventoryArchive.adjustTitle")}
              </DialogTitle>
              <DialogDescription className="text-label-sm font-bold text-white/75">
                {t("inventoryArchive.adjustDesc")}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-4 p-5">
          <div className="space-y-1.5">
            <Label htmlFor="adjust-product">{t("inventoryArchive.adjustProduct")}</Label>
            <select
              id="adjust-product"
              value={productId}
              onChange={(e) => {
                const id = Number(e.target.value);
                setProductId(Number.isFinite(id) && id > 0 ? id : "");
                setQuantity("");
              }}
              disabled={loadingProducts}
              className={cn(
                "h-11 w-full rounded-xl border border-line bg-sunken px-3 text-sm font-bold text-content outline-none transition-colors",
                "focus:border-accent focus:ring-0",
                "disabled:cursor-wait disabled:opacity-70",
              )}
            >
              <option value="">
                {loadingProducts
                  ? t("inventory.loading")
                  : t("inventoryArchive.adjustSelectProduct")}
              </option>
              {products.map((product) => (
                <option key={product.id} value={product.id}>
                  {product.name}
                </option>
              ))}
            </select>
          </div>

          {selected && (
            <div className="flex items-center justify-between rounded-xl border border-line bg-sunken/50 px-4 py-3">
              <div>
                <p className="text-label-sm font-black uppercase tracking-[0.16em] text-content-secondary">
                  {t("inventoryArchive.adjustCurrentQty")}
                </p>
                <p className="mt-0.5 text-lg font-black tabular-nums text-content">
                  {formatNumber(currentQty)}{" "}
                  <span className="text-xs font-bold text-content-secondary">{unit.shortLabel}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setProductId("");
                  setQuantity("");
                }}
                className="rounded-lg p-1.5 text-content-secondary transition-colors hover:bg-sunken hover:text-content"
                aria-label={t("inventory.clearSearch")}
              >
                <X size={16} />
              </button>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="adjust-qty">{t("inventoryArchive.adjustNewQty")}</Label>
            <Input
              id="adjust-qty"
              type="number"
              min={0}
              step="any"
              inputMode="decimal"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              placeholder="0"
              className="h-12 rounded-xl border-line bg-sunken text-lg font-black tabular-nums"
              disabled={!hasSelection}
              autoFocus
            />
            {isNoop && (
              <p className="text-label-sm font-bold text-warning">
                {t("inventoryArchive.adjustNoop")}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="adjust-note">{t("inventoryArchive.adjustNote")}</Label>
            <Input
              id="adjust-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t("inventoryArchive.adjustNotePlaceholder")}
              className="h-11 rounded-xl border-line bg-sunken text-sm font-medium"
            />
          </div>
        </div>

        <DialogFooter className="gap-2 border-t border-line/40 p-4">
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={saving}
            className="h-11 rounded-xl px-5 font-bold"
          >
            {t("inventoryArchive.close")}
          </Button>
          <Button
            onClick={() => void handleSave()}
            data-testid="adjust-submit"
            disabled={!isValid || isNoop || saving}
            className="h-11 rounded-xl px-5 font-black"
          >
            {saving && <Loader2 size={14} className="me-1.5 animate-spin" />}
            {t("inventoryArchive.adjustSubmit")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default StockAdjustDialog;
