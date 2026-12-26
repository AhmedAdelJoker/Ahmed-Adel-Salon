import { useEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { CheckCircle2, Plus, Search } from "lucide-react";
import { motion } from "framer-motion";
import { useTranslation } from "react-i18next";
import { Input } from "@/components/ui/input";
import { formatCurrency } from "@/lib/core/utils";
import type { CatalogProduct } from "@/features/product-bundles/hooks/useProductBundles";

export interface BundleProductPickerProps {
  availableProducts: CatalogProduct[];
  onAdd: (product: CatalogProduct) => void;
  /** Server search hook; when present the parent owns filtering. */
  onSearchChange?: (query: string) => void;
}

/**
 * The searchable product pool for a bundle.
 *
 * Search normally runs on the server (``onSearchChange`` debounces in the
 * hook); without it the picker falls back to filtering the loaded page.
 * Rows are windowed by grid row because every tile is interactive —
 * rendering hundreds at modal open janked the dialog.
 */
export function BundleProductPicker({
  availableProducts,
  onAdd,
  onSearchChange,
}: BundleProductPickerProps) {
  const { t } = useTranslation("owner");
  const [pickerSearch, setPickerSearch] = useState("");
  const searchMountedRef = useRef(false);

  useEffect(() => {
    if (!onSearchChange) return;
    if (!searchMountedRef.current) {
      searchMountedRef.current = true;
      return;
    }
    onSearchChange(pickerSearch);
  }, [onSearchChange, pickerSearch]);

  const pickerProducts = useMemo(() => {
    if (onSearchChange) return availableProducts;
    const query = pickerSearch.trim().toLowerCase();
    if (!query) return availableProducts;
    return availableProducts.filter((p) =>
      String(p.name || "").toLowerCase().includes(query),
    );
  }, [availableProducts, onSearchChange, pickerSearch]);

  const pickerScrollRef = useRef<HTMLDivElement | null>(null);
  const [pickerCols, setPickerCols] = useState(2);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 768px)");
    const update = () => setPickerCols(mq.matches ? 3 : 2);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  const pickerRows = useMemo(() => {
    const rows: (typeof pickerProducts)[] = [];
    for (let i = 0; i < pickerProducts.length; i += pickerCols) {
      rows.push(pickerProducts.slice(i, i + pickerCols));
    }
    return rows;
  }, [pickerProducts, pickerCols]);
  const pickerVirtualizer = useVirtualizer({
    count: pickerRows.length,
    getScrollElement: () => pickerScrollRef.current,
    estimateSize: () => 96,
    overscan: 4,
  });
  // A narrowed search while scrolled deep would otherwise leave the window
  // past the end of the new (shorter) list, showing blank space.
  useEffect(() => {
    pickerScrollRef.current?.scrollTo({ top: 0 });
  }, [pickerSearch]);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-xs font-black text-content-secondary">{t("productBundles.availableProducts")}</span>
        <span className="text-xs font-bold text-content-secondary tabular-nums">{t("productBundles.availableCount", { count: availableProducts.length })}</span>
      </div>
      <div className="relative">
        <Search className="absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-content-tertiary" aria-hidden />
        <Input
          value={pickerSearch}
          onChange={(e) => setPickerSearch(e.target.value)}
          placeholder={t("productBundles.pickerSearchPlaceholder")}
          aria-label={t("productBundles.pickerSearchPlaceholder")}
          className="h-10 rounded-xl border-line bg-raised ps-9 text-xs font-bold"
        />
      </div>
      <div
        ref={pickerScrollRef}
        className="max-h-56 overflow-y-auto custom-scrollbar p-1"
        style={{ contain: "layout paint" }}
      >
        {pickerProducts.length > 0 ? (
          <div
            style={{
              height: `${pickerVirtualizer.getTotalSize()}px`,
              width: "100%",
              position: "relative",
            }}
          >
            {pickerVirtualizer.getVirtualItems().map((virtualRow) => (
              // Positioning + measurement live on this plain wrapper:
              // framer-motion owns `transform` on the buttons inside,
              // which would overwrite the virtualizer's translateY.
              <div
                key={virtualRow.index}
                data-index={virtualRow.index}
                ref={pickerVirtualizer.measureElement}
                style={{
                  position: "absolute",
                  top: 0,
                  left: 0,
                  right: 0,
                  transform: `translateY(${virtualRow.start}px)`,
                }}
              >
                <div className="grid grid-cols-2 md:grid-cols-3 gap-2.5 pb-2.5">
                  {(pickerRows[virtualRow.index] ?? []).map((p) => {
                    const qty = Number(p.quantity || 0);
                    const threshold = Number(p.min_quantity_alert || 0);
                    const sell = Number(p.sell_price || 0);
                    const cost = Number(p.cost_price || 0);
                    const margin =
                      sell > 0 && cost > 0 && cost < sell
                        ? Math.round(((sell - cost) / sell) * 100)
                        : null;
                    return (
                      <motion.button
                        whileHover={{ scale: 1.01 }}
                        whileTap={{ scale: 0.98 }}
                        key={p.id}
                        data-testid="bundle-picker-item"
                        onClick={() => onAdd(p)}
                        className="p-3.5 text-start rounded-2xl border border-line bg-raised hover:bg-sunken hover:border-accent/20 transition-all shadow-sm hover:shadow-md group flex flex-col gap-2 min-h-[84px]"
                      >
                        <div className="text-xs font-black text-content line-clamp-2 leading-tight group-hover:text-accent transition-colors min-h-[28px]">
                          {p.name}
                        </div>
                        <div className="flex items-center justify-between mt-auto gap-2">
                          <span className="text-xs font-black text-success tabular-nums truncate">{formatCurrency(p.sell_price)}</span>
                          <span className="h-6 w-6 rounded-lg bg-sunken border border-line text-content-secondary flex items-center justify-center group-hover:bg-accent group-hover:text-white group-hover:border-accent transition-all shrink-0">
                            <Plus size={12} strokeWidth={3} />
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {qty <= 0 ? (
                            <span className="rounded-full border border-danger-line bg-danger-bg px-1.5 py-0.5 text-xs font-black text-danger">
                              {t("productBundles.stockOut")}
                            </span>
                          ) : threshold > 0 && qty <= threshold ? (
                            <span className="rounded-full border border-warning-line bg-warning-bg px-1.5 py-0.5 text-xs font-black text-warning-content">
                              {t("productBundles.stockLow")}
                            </span>
                          ) : null}
                          {margin !== null && (
                            <span className="rounded-full border border-line bg-sunken px-1.5 py-0.5 text-xs font-black tabular-nums text-content-secondary">
                              {t("productBundles.marginPct", { pct: margin })}
                            </span>
                          )}
                        </div>
                      </motion.button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="py-8 flex flex-col items-center gap-2 text-content-secondary">
            {availableProducts.length > 0 ? <Search size={20} /> : <CheckCircle2 size={20} />}
            <span className="text-xs font-bold">
              {availableProducts.length > 0
                ? t("productBundles.noResults")
                : t("productBundles.allAdded")}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

export default BundleProductPicker;
