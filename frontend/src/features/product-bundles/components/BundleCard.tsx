import { useState } from "react";
import {
  Archive,
  Copy,
  Gift,
  Globe,
  Package,
  Power,
  PowerOff,
  RefreshCw,
  RotateCcw,
} from "lucide-react";
import { motion } from "framer-motion";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatCurrency, cn } from "@/lib/core/utils";
import { staticURL } from "@/services/api";
import type { OfferRow } from "@/features/product-bundles/hooks/useProductBundles";

export interface BundleCardProps {
  offer: OfferRow;
  toggling: boolean;
  restoring?: boolean;
  onEdit: (offer: OfferRow) => void;
  onDuplicate: (offer: OfferRow) => void;
  /** Archive action (the backend delete endpoint archives; see offers.py). */
  onDelete: (offer: OfferRow) => void;
  onRestore?: (id: number) => void;
  onToggleActive: (id: number) => void;
}

function resolveBundleImage(offer: OfferRow): string {
  if (!offer?.image_url) return "";
  return offer.image_url.startsWith("http") ? offer.image_url : `${staticURL}${offer.image_url}`;
}

/** One offer as a card: contents, prices and the row actions. */
export function BundleCard({
  offer,
  toggling,
  restoring = false,
  onEdit,
  onDuplicate,
  onDelete,
  onRestore,
  onToggleActive,
}: BundleCardProps) {
  const { t } = useTranslation("owner");
  const [imageFailed, setImageFailed] = useState(false);

  const img = resolveBundleImage(offer);
  const showImg = !!img && !imageFailed;
  const discount = Math.round(Number(offer.discount_percentage || 0));
  const isActive = !!offer.is_active;
  const isArchived = !!offer.is_archived;

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className="group relative flex flex-col rounded-3xl bg-raised border border-line hover:border-accent/20 transition-colors shadow-soft hover:shadow-premium overflow-hidden"
    >
      {/* image */}
      <div className="relative h-52 overflow-hidden bg-sunken">
        {showImg ? (
          <img
            src={img}
            alt={offer.name_ar || offer.name || "bundle"}
            loading="lazy"
            decoding="async"
            className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
            onError={() => setImageFailed(true)}
          />
        ) : (
          <div className="h-full w-full flex flex-col items-center justify-center gap-3 text-content-secondary bg-sunken">
            <div className="h-14 w-14 rounded-2xl bg-raised border border-line flex items-center justify-center shadow-sm">
              <Gift size={26} className="opacity-60" />
            </div>
            <span className="text-xs font-bold opacity-60">{t("productBundles.noImage")}</span>
          </div>
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-transparent pointer-events-none" />
        <div className="absolute top-3 start-3 flex gap-1.5 flex-wrap justify-start max-w-[60%]">
          <Badge
            variant={isArchived ? "secondary" : isActive ? "success" : "secondary"}
            size="sm"
            className="rounded-full border shadow-sm"
          >
            {isArchived
              ? t("productBundles.archived")
              : isActive
                ? t("productBundles.active")
                : t("productBundles.inactive")}
          </Badge>
          {!isArchived && offer.is_public && (
            <Badge variant="primary" size="sm" className="rounded-full border shadow-sm">
              <Globe size={10} /> {t("productBundles.published")}
            </Badge>
          )}
        </div>
        <div className="absolute inset-x-4 bottom-3">
          <h3 className="text-[17px] font-black text-white leading-tight drop-shadow-md line-clamp-2">
            {offer.name_ar || offer.name}
          </h3>
        </div>
      </div>

      <div className="p-5 sm:p-6 space-y-4 flex-1 flex flex-col">
        <p className="text-xs font-bold text-content-secondary leading-relaxed min-h-[2.2rem] line-clamp-2">
          {offer.description_ar || t("productBundles.noDescription")}
        </p>

        <div className="space-y-2 flex-1">
          <div className="text-xs font-bold text-content-secondary flex items-center gap-1.5">
            <Package size={12} className="text-accent" /> {t("productBundles.contents")}
            <span className="me-auto tabular-nums text-xs bg-sunken border border-line rounded-full px-2 py-0.5">
              {offer.offer_products?.length || 0}
            </span>
          </div>
          <div className="space-y-1.5 max-h-[132px] overflow-hidden">
            {(offer.offer_products || []).slice(0, 4).map((op) => (
              <div
                key={op.id}
                className="flex items-center justify-between text-xs font-bold p-2.5 rounded-xl bg-sunken border border-line group-hover:bg-accent/5 transition-colors"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-1.5 h-1.5 rounded-full bg-accent/40 group-hover:bg-accent transition-colors shrink-0" />
                  <span className="text-content truncate text-xs">{op.product_name}</span>
                </div>
                <span className="text-accent tabular-nums shrink-0">×{op.quantity}</span>
              </div>
            ))}
            {(offer.offer_products?.length || 0) > 4 && (
              <div className="text-xs font-bold text-content-secondary text-center">{t("productBundles.moreProducts", { count: (offer.offer_products?.length || 0) - 4 })}</div>
            )}
            {(offer.offer_products?.length || 0) === 0 && (
              <div className="text-xs font-bold text-content-secondary text-center py-2">{t("productBundles.noProducts")}</div>
            )}
          </div>
        </div>

        <div className="pt-4 border-t border-dashed flex items-end justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="text-xs font-bold text-content-secondary">{t("productBundles.offerPrice")}</div>
            <div className="text-2xl font-black text-success tabular-nums truncate">{formatCurrency(offer.offer_price)}</div>
          </div>
          <div className="text-end space-y-1 shrink-0">
            <div className="text-xs font-bold text-content-secondary line-through tabular-nums opacity-60">
              {formatCurrency(offer.original_price)}
            </div>
            <Badge
              variant={discount >= 30 ? "success" : discount >= 10 ? "warning" : "secondary"}
              className="rounded-full font-black tabular-nums"
            >
              {t("productBundles.save", { discount })}
            </Badge>
          </div>
        </div>

        <div className="pt-3 flex gap-1.5 sm:gap-2">
          {isArchived ? (
            <Button
              variant="outline"
              onClick={() => onRestore?.(offer.id)}
              disabled={restoring || !onRestore}
              className="flex-1 h-11 rounded-xl font-bold text-xs border-line bg-raised hover:bg-sunken"
              aria-label={t("productBundles.restoreAria", { name: offer.name_ar || offer.name })}
            >
              {restoring ? (
                <RefreshCw size={15} className="me-1.5 animate-spin" aria-hidden />
              ) : (
                <RotateCcw size={15} className="me-1.5" aria-hidden />
              )}
              {t("productBundles.restore")}
            </Button>
          ) : (
            <>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => onDelete(offer)}
                className="h-11 w-11 rounded-xl text-content-secondary hover:text-danger hover:bg-danger-soft border border-transparent hover:border-danger/20 shrink-0"
                title={t("productBundles.archive")}
                aria-label={t("productBundles.archiveAria", { name: offer.name_ar || offer.name })}
              >
                <Archive size={16} />
              </Button>
              <Button
                variant="outline"
                size="icon"
                onClick={() => onDuplicate(offer)}
                className="h-11 w-11 rounded-xl border-line bg-raised hover:bg-sunken hover:border-accent/20 text-content-secondary hover:text-accent shrink-0"
                title={t("productBundles.duplicate")}
                aria-label={t("productBundles.duplicateAria", { name: offer.name_ar || offer.name })}
              >
                <Copy size={16} />
              </Button>
              <Button
                variant="outline"
                onClick={() => onToggleActive(offer.id)}
                disabled={toggling}
                className={cn(
                  "h-11 px-2.5 sm:px-3 rounded-xl font-bold text-xs border shrink-0",
                  isActive
                    ? "text-content-secondary hover:text-danger hover:bg-danger-soft hover:border-danger/20"
                    : "text-success hover:bg-success-soft border-success/20",
                )}
                title={isActive ? t("productBundles.toggleDisable") : t("productBundles.toggleEnable")}
              >
                {toggling ? (
                  <RefreshCw size={14} className="animate-spin" />
                ) : isActive ? (
                  <PowerOff size={14} className="ms-1" />
                ) : (
                  <Power size={14} className="ms-1" />
                )}
                <span className="hidden xs:inline">{isActive ? t("productBundles.toggleDisable") : t("productBundles.toggleEnable")}</span>
              </Button>
              <Button
                variant="outline"
                onClick={() => onEdit(offer)}
                className="flex-1 h-11 rounded-xl font-bold text-xs hover:bg-accent hover:text-white hover:border-accent transition-colors min-w-0"
              >
                {t("productBundles.edit")}
              </Button>
            </>
          )}
        </div>
      </div>
    </motion.div>
  );
}

export default BundleCard;
