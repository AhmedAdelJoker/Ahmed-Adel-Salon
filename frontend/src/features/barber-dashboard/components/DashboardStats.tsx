import { CalendarDays, Scissors, TrendingUp, Users, Wallet } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";

import { KpiStrip, type KpiStripItem } from "@/components/shared/DashboardKit";
import { formatCurrency } from "@/lib/core/utils";

interface DashboardStatsValue {
  todayCommission: number;
  weeklyTotal: number;
  customersCount: number;
  servicesToday: number;
  /** Not yet earned this month, on top of what has been paid. */
  pendingCommission?: number;
  /** Advances already taken against this month's earnings. */
  receivedAdvances?: number;
}

interface DashboardStatsProps {
  stats: DashboardStatsValue;
}

/**
 * The barber's headline numbers as one cockpit strip.
 *
 * `pendingCommission` and `receivedAdvances` are included because the API
 * computes both and the monthly figure is unexplainable without them: unpaid
 * commission minus an advance already taken is the whole difference between
 * production and net pay.
 */
export const DashboardStats = ({ stats }: DashboardStatsProps) => {
  const { t } = useTranslation("dashboards");
  const navigate = useNavigate();
  const hasPending =
    typeof stats.pendingCommission === "number" || stats.receivedAdvances !== undefined;

  const items: KpiStripItem[] = [
    {
      key: "todayCommission",
      label: t("barber.stats.todayCommission"),
      value: formatCurrency(stats.todayCommission),
      icon: Wallet,
      tone: "success" as const,
      onClick: () => navigate("/barber/earnings"),
    },
    {
      key: "weekly",
      label: t("barber.stats.weeklyProduction"),
      value: formatCurrency(stats.weeklyTotal),
      icon: TrendingUp,
      tone: "accent" as const,
    },
    {
      key: "customers",
      label: t("barber.stats.todayCustomers"),
      value: stats.customersCount ?? "—",
      icon: Users,
      tone: "info" as const,
      onClick: () => navigate("/barber/clients"),
    },
    {
      key: "services",
      label: t("barber.stats.todayServices"),
      value: stats.servicesToday ?? "—",
      icon: Scissors,
      tone: "warning" as const,
      onClick: () => navigate("/barber/bookings"),
    },
  ];

  if (hasPending) {
    items.push({
      key: "pending",
      label: t("barber.stats.pendingCommission"),
      value:
        stats.pendingCommission == null ? "—" : formatCurrency(stats.pendingCommission),
      icon: CalendarDays,
      tone: "default" as const,
      hint:
        typeof stats.receivedAdvances === "number" && stats.receivedAdvances > 0
          ? t("barber.stats.advancesHint", {
              amount: formatCurrency(stats.receivedAdvances),
            })
          : undefined,
    });
  }

  return (
    <KpiStrip
      items={items}
      gridClassName={
        hasPending ? "grid-cols-2 lg:grid-cols-5" : "grid-cols-2 lg:grid-cols-4"
      }
    />
  );
};
