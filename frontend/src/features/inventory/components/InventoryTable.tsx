import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  Eye,
  History,
  Plus,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { TableCard } from "@/components/shared/TableCard";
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

export interface InventoryTableProps {
  products: InventoryProduct[];
  selection: ReadonlySet<number>;
  onToggleOne: (id: number) => void;
  onToggleAll: (checked: boolean) => void;
  sort: string;
  onSortChange: (sort: string) => void;
  onView: (product: InventoryProduct) => void;
  onSupply: (product: InventoryProduct) => void;
  onEdit: (product: InventoryProduct) => void;
  onHistory: (product: InventoryProduct) => void;
}

/**
 * The shelf as a spreadsheet: the same rows the cards show, with the numbers
 * lined up beside each other so mis-set thresholds and overstocked lines
 * surface on the scan.
 *
 * Sorting lives on the two columns the backend can order for real
 * (`name`, `quantity`); value and margin are derived per row and stay put.
 */
export function InventoryTable({
  products,
  selection,
  onToggleOne,
  onToggleAll,
  sort,
  onSortChange,
  onView,
  onSupply,
  onHistory,
}: InventoryTableProps) {
  const { t } = useTranslation("owner");
  const allSelected =
    products.length > 0 && products.every((product) => selection.has(Number(product.id)));
  const someSelected = products.some((product) => selection.has(Number(product.id)));

  const toggleSort = (field: string) => {
    if (sort === field) onSortChange(`-${field}`);
    else if (sort === `-${field}`) onSortChange(field);
    else onSortChange(field === "quantity" ? "-quantity" : "name");
  };

  const sortIcon = (field: string) => {
    if (sort === field) return <ArrowUp size={11} strokeWidth={3} aria-hidden />;
    if (sort === `-${field}`) return <ArrowDown size={11} strokeWidth={3} aria-hidden />;
    return <ArrowUpDown size={11} strokeWidth={2.5} aria-hidden className="opacity-50" />;
  };

  const sortHeader = (field: string, label: string) => (
    <button
      type="button"
      onClick={() => toggleSort(field)}
      className="inline-flex items-center gap-1 rounded-md text-start font-black text-content-tertiary transition-colors hover:text-content focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
    >
      {label}
      {sortIcon(field)}
    </button>
  );

  const th =
    "px-3 py-2.5 text-start text-label-sm font-black text-content-tertiary";

  return (
    // `sticky` only binds inside a container that scrolls on the vertical axis:
    // with `overflow-x-auto` alone the header scrolled away with the page.
    <TableCard
      title={t("inventory.inventoryTable", { defaultValue: t("inventory.title") })}
      count={products.length}
      bodyClassName="max-h-[70vh] overflow-auto"
    >
      <table className="w-full min-w-[820px] border-collapse text-start">
        <thead className="sticky top-0 z-10">
          <tr className="border-b border-line bg-inset text-label-sm">
            <th scope="col" className="w-12 px-3 py-2.5">
              <label className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md border border-line bg-raised text-transparent transition-colors hover:border-line-accent has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent/50">
                <input
                  type="checkbox"
                  className="sr-only"
                  checked={allSelected}
                  ref={(input) => {
                    if (input) input.indeterminate = !allSelected && someSelected;
                  }}
                  onChange={(event) => onToggleAll(event.target.checked)}
                  aria-label={t("inventory.selectAllOnPage")}
                />
                <Check
                  size={14}
                  strokeWidth={3.5}
                  aria-hidden
                  className={cn(
                    allSelected || someSelected ? "text-accent" : "text-transparent",
                  )}
                />
              </label>
            </th>
            <th
              scope="col"
              className="px-3 py-2.5"
              aria-sort={sort === "name" ? "ascending" : sort === "-name" ? "descending" : "none"}
            >
              {sortHeader("name", t("inventory.colName"))}
            </th>
            <th scope="col" className={th}>
              {t("inventory.colCategory")}
            </th>
            <th
              scope="col"
              className="px-3 py-2.5"
              aria-sort={
                sort === "quantity"
                  ? "ascending"
                  : sort === "-quantity"
                    ? "descending"
                    : "none"
              }
            >
              {sortHeader("quantity", t("inventory.colStock"))}
            </th>
            <th scope="col" className={th}>
              {t("inventory.colPacks")}
            </th>
            <th scope="col" className={th}>
              {t("inventory.colValue")}
            </th>
            <th scope="col" className={th}>
              {t("inventory.colSuggestion")}
            </th>
            <th scope="col" className={cn(th, "w-32")}>
              <span className="sr-only">{t("inventory.colActions")}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {products.map((product) => {
            const qty = Number(product.quantity || 0);
            const minQty = Number(product.min_quantity_alert || 0);
            const isLow = isLowStock(qty, minQty);
            const hasPack = Number(product.weight || 0) > 0;
            const packs = hasPack ? getAvailablePacks(product) : null;
            const unit = getUnitMeta(product.unit);
            // Same money convention as the details panel and the backend:
            // quantity (base units) x unit price -- never quantity x pack price.
            const value = getStockValue(product);
            const suggestion = computeReorderSuggestion(qty, minQty);
            const archived = !!product.is_archived;
            const id = Number(product.id);
            const checked = selection.has(id);

            return (
              <tr
                key={product.id}
                onClick={() => onView(product)}
                className={cn(
                  "cursor-pointer border-b border-line align-middle text-xs transition-colors duration-fast last:border-0 odd:bg-sunken/40 hover:bg-accent/5",
                  checked && "bg-accent/10 hover:bg-accent/15",
                )}
              >
                <td className="px-3 py-2.5" onClick={(event) => event.stopPropagation()}>
                  <label className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md border border-line bg-raised text-transparent transition-all duration-fast has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent/50">
                    <input
                      type="checkbox"
                      className="sr-only"
                      checked={checked}
                      onChange={() => onToggleOne(id)}
                      aria-label={t("inventory.selectItem", { name: product.name })}
                    />
                    <Check size={14} strokeWidth={3.5} aria-hidden />
                  </label>
                </td>
                <td className="max-w-[15rem] px-3 py-2.5">
                  <div className="flex items-center gap-2">
                    <ProductThumb product={product} className="h-9 w-9" />
                    <div className="min-w-0">
                      <p className="truncate font-bold text-content" title={product.name}>
                        {product.name}
                      </p>
                      <p className="truncate text-label-sm font-medium tabular-nums text-content-tertiary">
                        {product.sku ? `${product.sku}` : "—"}
                        {archived ? ` · ${t("inventory.archived")}` : ""}
                      </p>
                    </div>
                  </div>
                </td>
                <td className="max-w-[10rem] px-3 py-2.5">
                  {/* The card's pill, in the table -- one visual language. */}
                  <CategoryChip category={product.category} />
                </td>
                <td className="px-3 py-2.5">
                  <div className="w-32">
                    <p
                      className={cn(
                        "font-black tabular-nums text-content",
                        isLow && !archived && "text-danger-content",
                      )}
                    >
                      {formatQuantity(qty, product.unit)}
                    </p>
                    <StockBar
                      quantity={qty}
                      threshold={minQty}
                      archived={archived}
                      unit={product.unit}
                      className="mt-1"
                    />
                  </div>
                </td>
                <td className="px-3 py-2.5 tabular-nums text-content-secondary">
                  {packs === null ? "—" : formatCount(packs)}
                </td>
                <td
                  className="px-3 py-2.5 font-black tabular-nums text-content"
                  dir="ltr"
                >
                  {formatCurrency(value)}
                </td>
                <td className="px-3 py-2.5">
                  {suggestion > 0 && !archived ? (
                    <span className="inline-flex items-center rounded-pill border border-warning-line bg-warning-bg px-2 py-0.5 text-label-sm font-black tabular-nums text-warning-content">
                      +{formatCount(suggestion, 0)} {unit.shortLabel}
                    </span>
                  ) : (
                    <span className="text-label-sm font-bold text-content-tertiary">—</span>
                  )}
                </td>
                <td className="px-3 py-2.5">
                  <div
                    className="flex items-center gap-1"
                    onClick={(event) => event.stopPropagation()}
                    onKeyDown={(event) => event.stopPropagation()}
                  >
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-8 w-8 rounded-lg p-0 text-content-tertiary hover:text-content focus-visible:ring-2 focus-visible:ring-accent/50"
                      onClick={() => onView(product)}
                      title={t("inventory.viewDetails")}
                      aria-label={t("inventory.viewDetails")}
                    >
                      <Eye size={14} aria-hidden />
                    </Button>
                    {!archived && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-8 w-8 rounded-lg p-0 text-content-accent hover:text-content-accent focus-visible:ring-2 focus-visible:ring-accent/50"
                        onClick={() => onSupply(product)}
                        title={t("inventory.supply")}
                        aria-label={t("inventory.supply")}
                      >
                        <Plus size={14} aria-hidden />
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-8 w-8 rounded-lg p-0 text-content-tertiary hover:text-content focus-visible:ring-2 focus-visible:ring-accent/50"
                      onClick={() => onHistory(product)}
                      title={t("inventory.movementTitle")}
                      aria-label={t("inventory.movementTitle")}
                    >
                      <History size={14} aria-hidden />
                    </Button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </TableCard>
  );
}

export default InventoryTable;
