import { useMemo } from "react";
import { CheckCircle2, Gift, Globe, Tag } from "lucide-react";
import { useTranslation } from "react-i18next";
import { StatCard } from "@/components/shared/PremiumUI";
import { formatNumber } from "@/lib/core/utils";
import type { OfferRow, OfferSummary } from "@/features/product-bundles/hooks/useProductBundles";

export interface BundleStatsProps {
  offers: OfferRow[];
  /** Server aggregate; preferred when present so stats cover the catalogue. */
  summary?: OfferSummary | null;
}

/** The four headline numbers: how many bundles, how many live, discount size. */
export function BundleStats({ offers, summary }: BundleStatsProps) {
  const { t } = useTranslation("owner");

  const stats = useMemo(() => {
    if (summary) {
      return {
        total: summary.total,
        active: summary.active,
        published: summary.published,
        avgDiscount: Math.round(summary.avg_discount || 0),
      };
    }
    const visible = offers.filter((offer) => !offer.is_archived);
    const total = visible.length;
    return {
      total,
      active: visible.filter((offer) => offer.is_active).length,
      published: visible.filter((offer) => offer.is_public).length,
      avgDiscount:
        total > 0
          ? Math.round(
              visible.reduce(
                (sum, offer) => sum + Number(offer.discount_percentage || 0),
                0,
              ) / total,
            )
          : 0,
    };
  }, [offers, summary]);

  return (
    <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
      <StatCard label={t("productBundles.statTotal")} value={formatNumber(stats.total)} icon={Gift} variant="primary" delay={0} />
      <StatCard label={t("productBundles.statActive")} value={formatNumber(stats.active)} icon={CheckCircle2} variant="success" delay={0.05} />
      <StatCard label={t("productBundles.statPublished")} value={formatNumber(stats.published)} icon={Globe} variant="info" delay={0.1} />
      <StatCard
        label={t("productBundles.statAvgDiscount")}
        value={`${formatNumber(stats.avgDiscount)}%`}
        icon={Tag}
        variant={stats.avgDiscount >= 30 ? "success" : stats.avgDiscount >= 10 ? "warning" : "secondary"}
        delay={0.15}
      />
    </div>
  );
}

export default BundleStats;
