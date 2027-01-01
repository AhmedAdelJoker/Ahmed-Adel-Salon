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
import { cn, formatCurrency } from "@/lib/core/utils";
import {
  formatCount,
  formatQuantity,
  getAvailablePacks,
  getEstimatedUnitCost,
  getEstimatedUnitPrice,
  getUnitMeta,
} from "@/features/inventory";
import type { InventoryProduct } from "@/features/inventory";

/** The dot grid painted over the gradient, built from the brand token. */
const DOT_GRID_IMAGE =
  "radial-gradient(circle at 1px 1px, color-mix(in srgb, var(--primary-foreground) 50%, transparent) 1px, transparent 0)";

export interface ProductDetailsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  product: InventoryProduct | null;
  staticBaseUrl: string;
  onOpenHistory: (product: InventoryProduct) => void;
  /** Optional: jump straight into edit mode (wires the details panel to the form). */
  onEdit?: (product: InventoryProduct) => void;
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
  // The dialog can be mounted before a product is picked. Rendering nothing beats
  // a panel full of zeroes — and it keeps `viewProduct` non-nullable below.
  if (!viewProduct) return null;
  const unit = getUnitMeta(viewProduct?.unit);
  const quantity = Number(viewProduct?.quantity || 0);
  const cost = Number(viewProduct?.cost_price || 0);
  const sell = Number(viewProduct?.sell_price || 0);
  const unitCost = getEstimatedUnitCost(viewProduct);
  const unitPrice = getEstimatedUnitPrice(viewProduct);
  const margin = sell > 0 ? ((sell - cost) / sell) * 100 : unitPrice > 0 ? ((unitPrice - unitCost) / unitPrice) * 100 : 0;
  /**
   * Money on the shelf.
   *
   * Convention: the row's `quantity` is in BASE units (grams / millilitres /
   * pieces) while `cost_price` and `sell_price` are the price of a PACK, so
   * the money is `quantity x unit price` -- the unit price is the pack price
   * divided by the pack size. Multiplying the base quantity by the pack price
   * (the old `quantity * cost`) overstated a 250g pack by 250x.
   */
  const stockValue = quantity * unitCost;
  const projected = quantity * unitPrice;
  const alert = Number(viewProduct?.min_quantity_alert || 0);
  const isLow = alert > 0 && quantity <= alert;
  const alertRatio = alert > 0 ? Math.min(100, (quantity / alert) * 100) : 100;

  const metricTile = (
    Icon: typeof Coins,
    label: string,
    value: string,
    tone: "content" | "success" | "danger" | "warning" | "accent",
  ) => {
    const valueClass =
      tone === "success"
        ? "text-success-content"
        : tone === "danger"
          ? "text-danger-content"
          : tone === "warning"
            ? "text-warning-content"
            : tone === "accent"
              ? "text-content-accent"
              : "text-content";
    return (
      <div className="rounded-2xl border border-line bg-sunken/50 p-2.5 text-center">
        <Icon size={13} className="mx-auto mb-1 text-content-tertiary" aria-hidden />
        <div className={cn("text-[11px] font-black tabular-nums sm:text-xs", valueClass)} dir="ltr">
          {value}
        </div>
        <div className="mt-0.5 text-[8px] font-black text-content-tertiary">{label}</div>
      </div>
    );
  };

  const alertTile = (
    <div className="rounded-2xl border border-line bg-raised p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-label-sm font-black text-content-tertiary">
          <AlertCircle size={12} aria-hidden /> {t("inventory.modal.alertLimit")}
        </span>
        <span className={cn(
          "rounded-pill border px-2 py-0.5 text-label-sm font-black",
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
        <span className="text-[11px] font-black tabular-nums text-content">{formatQuantity(alert, unit.value)}</span>
      </div>
      {viewProduct.weight ? (
        <p className="mt-2 text-label-sm font-bold tabular-nums text-content-secondary">
          {formatCount(getAvailablePacks(viewProduct))} {t("inventory.modal.pack")} · {t("inventory.modal.packCapacityLabel")}: {formatCount(viewProduct.weight)} {unit.shortLabel}
        </p>
      ) : null}
    </div>
  );

  const identityTile = ([label, value]: [string, string]) => (
    <div key={String(label)} className="rounded-2xl border border-line bg-sunken/50 p-3">
      <div className="mb-1 text-[8px] font-black text-content-tertiary">{label}</div>
      <div className="line-clamp-2 break-words text-xs font-black leading-snug text-content">{value}</div>
    </div>
  );

  const identityFacts: [string, string][] = [
    [t("inventory.modal.skuLabel"), viewProduct.sku || "—"],
    [t("inventory.modal.category"), viewProduct.category || "—"],
    [t("inventory.modal.company"), viewProduct.company_name || "—"],
    [t("inventory.modal.unitLabel"), `${unit.label} (${unit.shortLabel})`],
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg overflow-hidden rounded-3xl border-line-accent/30 bg-raised p-0 shadow-elev4">
        {/* ─── Branded hero — identity + status ───────────────────── */}
        <div className="relative overflow-hidden bg-gradient-to-bl from-accent-800 via-accent-600 to-accent-700 p-5 text-white">
          <div aria-hidden="true" className="pointer-events-none absolute -top-24 start-[-15%] h-64 w-64 rounded-full bg-white/10 blur-3xl" />
          <div aria-hidden="true" className="pointer-events-none absolute -bottom-28 end-[-12%] h-72 w-72 rounded-full bg-black/20 blur-3xl" />
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 opacity-[0.07]" style={{ backgroundImage: DOT_GRID_IMAGE, backgroundSize: "22px 22px" }} />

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
                <p className="mt-1 text-label-sm font-black uppercase tracking-[0.18em] text-white/60">
                  #{viewProduct?.id} {viewProduct?.sku ? `· ${viewProduct.sku}` : ""}
                </p>
              </div>
            </div>
            <Badge className={cn(
              "shrink-0 rounded-pill border px-3 py-1.5 text-label-sm font-black text-white backdrop-blur-sm",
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
                { icon: Coins, label: t("inventory.modal.sellPrice"), value: formatCurrency(sell), tone: "success" as const },
                { icon: Gavel, label: t("inventory.modal.cost"), value: formatCurrency(cost), tone: "content" as const },
                { icon: Scale, label: t("inventory.modal.margin"), value: `${margin.toFixed(0)}%`, tone: margin >= 0 ? ("success" as const) : ("danger" as const) },
                { icon: TrendingUp, label: t("inventory.modal.balance"), value: formatQuantity(quantity, unit.value), tone: "accent" as const },
              ].map((tile, i) => metricTile(tile.icon, tile.label, tile.value, tile.tone))}
            </section>

            {/* ─── Unit economics + projected returns ────────────────── */}
            <section className="grid grid-cols-2 gap-2">
              <div className="rounded-2xl border border-success-line bg-success-bg p-3">
                <div className="text-label-sm font-black text-success-content">{t("inventory.modal.sellValue")}</div>
                <div className="mt-1 text-base font-black tabular-nums text-success-content" dir="ltr">
                  {formatCurrency(projected)}
                </div>
                <p className="mt-0.5 text-label-sm font-bold text-success-content/80">{t("inventory.modal.sellValueHint")}</p>
              </div>
              <div className="rounded-2xl border border-line bg-inset p-3">
                <div className="text-label-sm font-black text-content-tertiary">{t("inventory.modal.stockValue")}</div>
                <div className="mt-1 text-base font-black tabular-nums text-content" dir="ltr">
                  {formatCurrency(stockValue)}
                </div>
                <p className="mt-0.5 text-label-sm font-bold text-content-tertiary">{t("inventory.modal.stockValueHint")}</p>
              </div>
            </section>

            {/* ─── Identity grid ───────────────────────────────────── */}
            <div className="grid grid-cols-2 gap-2">
              {identityFacts.map(identityTile)}
            </div>

            {/* ─── Alert health ────────────────────────────────────── */}
            {alertTile}

            {/* ─── Description ─────────────────────────────────────── */}
            <div className="space-y-1.5">
              <div className="flex items-center gap-1 text-label-sm font-black text-content-tertiary"><FileText size={12} aria-hidden /> {t("inventory.modal.description")}</div>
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
                className="h-11 rounded-xl border-line-accent/40 bg-accent/5 font-black text-content-accent hover:bg-accent/10"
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
