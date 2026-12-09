import {
  Eye,
  History,
  Plus,
  Check,
  Coins,
  Layers,
  Boxes,
  Package,
  Tag,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn, formatCurrency } from "@/lib/core/utils";
import {
  CategoryChip,
  ProductThumb,
  StockBar,
  computeReorderSuggestion,
  formatCount,
  formatQuantity,
  getAvailablePacks,
  getStockValue,
  getUnitMeta,
  isLowStock,
} from "@/features/inventory";
import type { InventoryProduct } from "@/features/inventory";
import type { ReactNode } from "react";

export interface InventoryCardProps {
  product: InventoryProduct;
  /** Whether the row is in the current bulk-selection set. */
  selected: boolean;
  onToggleSelected: (id: number) => void;
  onView: (product: InventoryProduct) => void;
  onSupply: (product: InventoryProduct) => void;
  onEdit: (product: InventoryProduct) => void;
  onHistory: (product: InventoryProduct) => void;
}

function VitalStat({
  icon,
  label,
  value,
  tone,
  ltr = false,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  tone?: "content" | "success" | "danger" | "warning";
  /** Money runs left-to-right, even on an RTL page. */
  ltr?: boolean;
}) {
  const toneClass =
    tone === "success"
      ? "text-success-content"
      : tone === "danger"
        ? "text-danger-content"
        : tone === "warning"
          ? "text-warning-content"
          : "text-content";
  return (
    <div className="flex flex-col gap-0.5">
      <div className="flex items-center gap-1.5 text-label-sm font-black text-content-tertiary">
        {icon}
        {label}
      </div>
      <p className={cn("text-xs font-black tabular-nums", toneClass)} dir={ltr ? "ltr" : undefined}>
        {value}
      </p>
    </div>
  );
}

/**
 * One shelf line, card form.
 *
 * The checkbox is what turns eight cards into a bulk operation: it is a real
 * control with an accessible name, not a hover-only affordance, so it works
 * the same on a touch counter screen.
 */
export function InventoryCard({
  product,
  selected,
  onToggleSelected,
  onView,
  onSupply,
  onEdit,
  onHistory,
}: InventoryCardProps) {
  const { t } = useTranslation("owner");
  const qty = Number(product.quantity || 0);
  const minQty = Number(product.min_quantity_alert || 0);
  const isLow = isLowStock(qty, minQty);
  const isOut = qty <= 0;
  const hasPack = Number(product.weight || 0) > 0;
  const packs = hasPack ? getAvailablePacks(product) : null;
  const unit = getUnitMeta(product.unit);
  const suggestion = computeReorderSuggestion(qty, minQty);
  const archived = !!product.is_archived;
  const productId = Number(product.id);

  return (
    <article
      data-testid="inventory-card"
      className={cn(
        "group flex flex-col rounded-2xl border bg-raised p-4 shadow-elev1 transition-all duration-base ease-smooth motion-reduce:transition-none",
        selected
          ? "border-line-accent ring-2 ring-accent/25 shadow-elev2"
          : "border-line hover:border-line-accent/60 hover:shadow-elev2",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2.5">
          {/*
           * The checkbox is part of the header row, never absolutely placed —
           * it used to float above the thumbnail and the product name in RTL,
           * which is the "data overlapping the card" problem the owner saw.
           */}
          <label
            className={cn(
              "mt-0.5 flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md border transition-all duration-fast ease-smooth",
              "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent/50 motion-reduce:transition-none",
              selected
                ? "border-line-accent bg-accent text-primary-foreground"
                : "border-line bg-raised text-transparent hover:border-line-accent",
            )}
            title={t("inventory.selectItem", { name: product.name })}
          >
            <input
              type="checkbox"
              className="sr-only"
              checked={selected}
              onChange={() => onToggleSelected(productId)}
              aria-label={t("inventory.selectItem", { name: product.name })}
            />
            <Check size={14} strokeWidth={3.5} aria-hidden />
          </label>
          <ProductThumb product={product} className="h-14 w-14 shrink-0" />
          <div className="min-w-0">
            <h3 className="font-display text-base font-bold leading-snug text-content line-clamp-2">
              {product.name}
            </h3>
            <div className="mt-0.5 flex flex-wrap items-center gap-1 truncate text-label-sm font-medium leading-tight text-content-tertiary">
              {/* The same pill the table shows -- one visual language. */}
              <CategoryChip category={product.category} />
              {product.sku ? `· ${product.sku}` : ""}
            </div>
            {product.company_name ? (
              <div className="mt-0.5 truncate text-[11px] font-medium text-content-tertiary">
                {product.company_name}
              </div>
            ) : null}
          </div>
        </div>
        <Badge
          variant={archived ? "secondary" : isOut ? "danger" : isLow ? "warning" : "success"}
          size="sm"
          className="shrink-0 rounded-pill px-2 uppercase tracking-wide"
        >
          {archived
            ? t("inventory.archived")
            : isOut
              ? t("inventory.statusOut")
              : isLow
                ? t("inventory.low")
                : t("inventory.stable")}
        </Badge>
      </div>

      <StockBar
        quantity={qty}
        threshold={minQty}
        archived={archived}
        unit={product.unit}
        className="mt-3 h-2"
      />

      <div className="mt-4 grid grid-cols-2 gap-3 rounded-xl border border-line bg-inset p-3 xl:grid-cols-4">
        <VitalStat
          icon={<Layers size={13} strokeWidth={2} aria-hidden />}
          label={t("inventory.stock")}
          value={
            minQty > 0
              ? `${formatQuantity(qty, product.unit)} / ${formatQuantity(minQty, product.unit)}`
              : formatQuantity(qty, product.unit)
          }
          tone={isLow && !archived ? "danger" : "content"}
        />
        <VitalStat
          icon={<Boxes size={13} strokeWidth={2} aria-hidden />}
          label={t("inventory.packs")}
          value={packs === null ? "—" : formatCount(packs)}
        />
        <VitalStat
          icon={<Coins size={13} strokeWidth={2} aria-hidden />}
          label={t("inventory.colValue")}
          value={formatCurrency(getStockValue(product))}
          tone="success"
          ltr
        />
        <VitalStat
          icon={<Tag size={13} strokeWidth={2} aria-hidden />}
          label={t("inventory.modal.sellPrice")}
          value={product.sell_price != null ? formatCurrency(product.sell_price) : "—"}
          ltr
        />
      </div>

      {suggestion > 0 && !archived && (
        <div className="mb-2 mt-3 flex items-center gap-1.5 rounded-xl border border-warning-line bg-warning-bg px-2.5 py-1.5 text-[11px] font-bold text-warning-content">
          <Package size={11} strokeWidth={2.5} aria-hidden />
          {t("inventory.suggestReorder", {
            qty: formatCount(suggestion, 0),
            unit: unit.shortLabel,
          })}
        </div>
      )}

      <div className="mt-auto flex flex-wrap items-center gap-1.5 border-t border-line pt-3">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-10 w-10 rounded-lg p-0 focus-visible:ring-2 focus-visible:ring-accent/50"
          onClick={() => onView(product)}
          title={t("inventory.viewDetails")}
          aria-label={t("inventory.viewDetails")}
        >
          <Eye size={14} aria-hidden />
        </Button>
        {!archived && (
          <Button
            type="button"
            variant="primary"
            size="sm"
            data-testid="inventory-supply"
            className="h-10 rounded-lg px-3 text-[11px] focus-visible:ring-2 focus-visible:ring-accent/50"
            onClick={() => onSupply(product)}
          >
            <Plus size={12} className="me-1" aria-hidden />
            {t("inventory.supply")}
          </Button>
        )}
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="h-10 rounded-lg px-3 text-[11px] focus-visible:ring-2 focus-visible:ring-accent/50"
          onClick={() => onEdit(product)}
        >
          {t("inventory.edit")}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-10 w-10 rounded-lg p-0 focus-visible:ring-2 focus-visible:ring-accent/50"
          onClick={() => onHistory(product)}
          title={t("inventory.movementTitle")}
          aria-label={t("inventory.movementTitle")}
        >
          <History size={14} aria-hidden />
        </Button>
      </div>
    </article>
  );
}

export default InventoryCard;
