/** Customers CustomerKpis — system-wide figures from GET /customers/stats. */
import { useTranslation } from "react-i18next";
import { TrendingUp, UserCheck, UserPlus, Users, Repeat } from "lucide-react";
import { formatCurrency } from "@/lib/core/utils";
import { StatStrip } from "@/components/shared/StatStrip";
import type { CustomerStats } from "@/features/customers/hooks/useCustomersList";

export default function CustomerKpis({
  stats,
}: {
  stats: CustomerStats;
}) {
  const { t } = useTranslation("customers");
  return (
    <StatStrip
      items={[
        // A zero is information ("none yet"), not an absent value: coercing it
        // to "" rendered the whole KPI as blank.
        { label: t("stats.total"), value: stats.total, icon: Users, tone: "default" },
        // Visit-based KPI (`stats.vip` is the legacy key), not a loyalty tier.
        { label: t("stats.vip"), value: stats.vip_count, icon: Repeat, tone: "warning" },
        { label: t("stats.regular"), value: stats.regular_count, icon: UserCheck, tone: "info" },
        { label: t("stats.new"), value: stats.new_count, icon: UserPlus, tone: "success" },
        {
          label: t("stats.avgSpend"),
          value: formatCurrency(stats.avg_spend),
          icon: TrendingUp,
          tone: "danger",
        },
      ]}
    />
  );
}
