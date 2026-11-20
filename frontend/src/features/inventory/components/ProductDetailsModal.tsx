import { Package, History, FileText, PencilLine, TrendingUp, Coins, Gavel, Scale, AlertCircle } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { cn, formatCurrency, formatNumber } from "@/lib/core/utils";
import {
  getUnitMeta,
  getAvailablePacks,
  getEstimatedUnitCost,
  getEstimatedUnitPrice,
} from "@/features/inventory/design-tokens";
import type { InventoryProductAny } from "@/features/inventory/hooks/useInventoryForm";

export interface ProductDetailsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  product: InventoryProductAny | null;
  staticBaseUrl: string;
  onOpenHistory: (product: InventoryProductAny) => void;
  /** Optional: jump straight into edit mode (wires the details panel to the form). */
  onEdit?: (product: InventoryProductAny) => void;
}

/** Full read-only breakdown of a product — value, margin, alert status —
 *  plus a shortcut into edit mode. Subscriptions: image, identity, economics,
 *  alert health, stock vs alert, description, pack capacity, actions. */
export function ProductDetailsModal({
  open,
  onOpenChange,
  product,
  staticBaseUrl,
  onOpenHistory,
  onEdit,
}: ProductDetailsModalProps) {
  const { t } = useTranslation("owner");
  const viewProduct = product;
  const unit = getUnitMeta(viewProduct?.unit);
  const quantity = Number(viewProduct?.quantity || 0);
  const cost = Number(viewProduct?.cost_price || 0);
  const sell = Number(viewProduct?.sell_price || 0);
  const unitCost = getEstimatedUnitCost(viewProduct);
  const unitPrice = getEstimatedUnitPrice(viewProduct);
  const margin = sell > 0 ? ((sell - cost) / sell) * 100 : unitPrice > 0 ? ((unitPrice - unitCost) / unitPrice) * 100 : 0;
  const stockValue = quantity * cost;
  const projected = quantity * sell;
  const alert = Number(viewProduct?.min_quantity_alert || 0);
  const isLow = alert > 0 && quantity <= alert;
  const alertRatio = alert > 0 ? Math.min(100, (quantity / alert) * 100) : 100;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg overflow-hidden rounded-3xl border border-line-accent/30 bg-raised p-0 shadow-elev4">
        {/* ─── Branded hero — identity + status ───────────────────── */}
        <div className="relative overflow-hidden bg-gradient-to-bl from-accent-800 via-accent-600 to-accent-800 p-5 text-white">
          <div aria-hidden="true" className="pointer-events-none absolute -top-24 start-[-15%] h-64 w-64 rounded-full bg-white/10 blur-3xl" />
          <div aria-hidden="true" className="pointer-events-none absolute -bottom-28 end-[-12%] h-72 w-72 rounded-full bg-black/20 blur-3xl" />
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 opacity-[0.07]" style={{ backgroundImage: "radial-gradient(circle at 1px 1px, rgba(255,255,255,0.5) 1px, transparent 0)", backgroundSize: "22px 22px" }} />

          <div className="relative flex items-start justify-between gap-4 pe-10">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-white/15 bg-white/15 backdrop-blur-sm">
                {viewProduct?.image_url ? (
                  <img
                    src={viewProduct.image_url.startsWith("http") ? viewProduct.image_url : `${staticBaseUrl}${viewProduct.image_url}`}
                    alt={viewProduct.name || ""}
                    className="h-full w-full object-cover"
                    onError={(e) => { e.currentTarget.style.display = "none"; }}
                  />
                ) : (
                  <Package size={24} className="text-white" aria-hidden />
                )}
              </div>
              <div className="min-w-0">
                <DialogTitle className="truncate font-display text-lg font-bold leading-tight text-white">{viewProduct?.name || "---"}</DialogTitle>
                <DialogDescription className="mt-0.5 text-[11px] font-bold text-white/75">
                  {t("inventory.modal.detailsTitle")} — {t("inventory.modal.readOnly")}
                </DialogDescription>
                <p className="mt-1 text-[9px] font-black uppercase tracking-[0.18em] text-white/60">
                  #{viewProduct?.id} {viewProduct?.sku ? `· ${viewProduct.sku}` : ""}
                </p>
              </div>
            </div>
            <Badge className={cn(
              "shrink-0 rounded-pill border px-3 py-1.5 text-[10px] font-black text-white backdrop-blur-sm",
              viewProduct?.is_archived ? "border-white/15 bg-black/40" : "border-white/25 bg-white/15",
            )}>
              {viewProduct?.is_archived ? t("inventory.archived") : t("inventory.activeTab")}
            </Badge>
          </div>
        </div>

        {viewProduct ? (
          <div className="custom-scrollbar max-h-[62vh] space-y-4 overflow-y-auto p-5">
            {/* ─── Pricing economics ────────────────────────────────── */}
            <section className="grid grid-cols-4 gap-2">
              {[
                { icon: Coins, label: t("inventory.modal.sellPrice"), value: formatCurrency(sell), tone: "text-success-content" },
                { icon: Gavel, label: t("inventory.modal.cost"), value: formatCurrency(cost), tone: "text-content" },
                { icon: Scale, label: t("inventory.modal.margin"), value: `${margin.toFixed(0)}%`, tone: margin >= 0 ? "text-success-content" : "text-danger-content" },
                { icon: TrendingUp, label: t("inventory.modal.balance"), value: `${formatNumber(quantity)} ${unit.shortLabel}`, tone: "text-content-accent" },
              ].map((tile, i) => (
                <div key={i} className="rounded-2xl border border-line bg-sunken/50 p-2.5 text-center">
                  <tile.icon size={13} className="mx-auto mb-1 text-content-tertiary" aria-hidden />
                  <div className={cn("text-[11px] font-black tabular-nums sm:text-xs", tile.tone)}>{tile.value}</div>
                  <div className="mt-0.5 text-[8px] font-black uppercase tracking-widest text-content-tertiary">{tile.label}</div>
                </div>
              ))}
            </section>

            {/* ─── Unit economics + projected returns ────────────────── */}
            <section className="grid grid-cols-2 gap-2">
              <div className="rounded-2xl border border-success-line bg-success-bg p-3">
                <div className="text-[9px] font-black uppercase tracking-widest text-success-content">{t("inventory.modal.sellValue")}</div>
                <div className="mt-1 text-base font-black tabular-nums text-success-content">{formatCurrency(projected)}</div>
                <p className="mt-0.5 text-[9px] font-bold text-success-content/80">{t("inventory.modal.sellValueHint")}</p>
              </div>
              <div className="rounded-2xl border border-line bg-inset p-3">
                <div className="text-[9px] font-black uppercase tracking-widest text-content-tertiary">{t("inventory.modal.stockValue")}</div>
                <div className="mt-1 text-base font-black tabular-nums text-content">{formatCurrency(stockValue)}</div>
                <p className="mt-0.5 text-[9px] font-bold text-content-tertiary">{t("inventory.modal.stockValueHint")}</p>
              </div>
            </section>

            {/* ─── Identity grid ───────────────────────────────────── */}
            <div className="grid grid-cols-2 gap-2">
              {[
                [t("inventory.modal.skuLabel"), viewProduct.sku || "—"],
                [t("inventory.modal.category"), viewProduct.category || "—"],
                [t("inventory.modal.company"), viewProduct.company_name || "—"],
                [t("inventory.modal.unitLabel"), `${unit.label} (${unit.shortLabel})`],
              ].map(([label, value]) => (
                <div key={String(label)} className="rounded-2xl border border-line-subtle bg-sunken/50 p-3">
                  <div className="mb-1 text-[8px] font-black uppercase tracking-widest text-content-tertiary">{label}</div>
                  <div className="line-clamp-2 break-words text-xs font-black leading-snug text-content">{value}</div>
                </div>
              ))}
            </div>

            {/* ─── Alert health ────────────────────────────────────── */}
            <div className="rounded-2xl border border-line bg-raised p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-content-tertiary">
                  <AlertCircle size={12} aria-hidden /> {t("inventory.modal.alertLimit")}
                </span>
                <span className={cn(
                  "rounded-pill border px-2 py-0.5 text-[9px] font-black",
                  isLow
                    ? "border-danger-line bg-danger-bg text-danger-content"
                    : "border-success-line bg-success-bg text-success-content",
                )}>
                  {isLow ? t("inventory.modal.lowNeedsSupply") : t("inventory.stable")}
                </span>
              </div>
              <div className="mt-2 flex items-center gap-3">
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-surface-glass">
                  <div
                    className={cn("h-full rounded-full transition-all duration-500", isLow ? "bg-danger" : "bg-success")}
                    style={{ width: `${Math.min(100, Math.max(2, alertRatio))}%` }}
                  />
                </div>
                <span className="text-[11px] font-black tabular-nums text-content">{formatNumber(alert)} {unit.shortLabel}</span>
              </div>
              {viewProduct.weight ? (
                <p className="mt-2 text-[10px] font-bold tabular-nums text-content-secondary">
                  {formatNumber(getAvailablePacks(viewProduct))} {t("inventory.modal.pack")} · {t("inventory.modal.packCapacityLabel")}: {formatNumber(viewProduct.weight)} {unit.shortLabel}
                </p>
              ) : null}
            </div>

            {/* ─── Description ─────────────────────────────────────── */}
            <div className="space-y-1.5">
              <div className="flex items-center gap-1 text-[10px] font-black uppercase tracking-widest text-content-tertiary"><FileText size={12} aria-hidden /> {t("inventory.modal.description")}</div>
              <div className="rounded-2xl border border-line bg-sunken/50 p-3">
                <p className="whitespace-pre-wrap text-xs font-bold leading-relaxed text-content">{viewProduct.description || t("inventory.modal.noDescription")}</p>
              </div>
            </div>

            {/* ─── Actions ─────────────────────────────────────────── */}
            <div className="flex gap-2 pt-1">
              <Button onClick={() => onOpenChange(false)} variant="outline" className="h-11 flex-1 rounded-xl font-black">{t("inventory.modal.close")}</Button>
              <Button
                type="button"
                onClick={() => { onOpenChange(false); onOpenHistory(viewProduct); }}
                variant="outline"
                className="h-11 rounded-xl border-line-accent/40 bg-primary/5 font-black text-content-accent hover:bg-primary/10"
                title={t("inventory.modal.movementLog")}
              >
                <History size={15} aria-hidden /> <span className="ms-1.5 hidden sm:inline">{t("inventory.modal.movementLog")}</span>
              </Button>
              {onEdit ? (
                <Button
                  type="button"
                  onClick={() => { onOpenChange(false); onEdit(viewProduct); }}
                  className="h-11 rounded-xl font-black"
                >
                  <PencilLine size={15} aria-hidden /> <span className="ms-1.5 hidden sm:inline">{t("inventory.modal.editProduct")}</span>
                </Button>
              ) : null}
            </div>
          </div>
        ) : (
          <div className="p-10 text-center font-bold text-content-tertiary">{t("inventory.modal.loading")}</div>
        )}
      </DialogContent>
    </Dialog>
  );
}

export default ProductDetailsModal;
