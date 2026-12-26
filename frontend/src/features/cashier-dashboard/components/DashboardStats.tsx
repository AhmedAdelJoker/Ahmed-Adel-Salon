import {
  CalendarDays,
  Clock,
  Coins,
  Receipt,
  TrendingUp,
  UserCheck,
  X,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { KpiStrip } from "@/components/shared/DashboardKit";
import { formatCurrency } from "@/lib/core/utils";
import type { CashierSummary } from "@/features/cashier-dashboard/types";

export interface DashboardStatsProps {
  summary: CashierSummary | null | undefined;
}

export function DashboardStats({ summary }: DashboardStatsProps) {
  const { t } = useTranslation("dashboards");
  const navigate = useNavigate();
  return (
    <div className="space-y-3">
      <KpiStrip
        items={[
          {
            key: "todaySales",
            label: t("cashier.stats.todaySales"),
            value: formatCurrency(summary?.today_sales || 0),
            icon: TrendingUp,
            tone: "success",
            onClick: () => navigate("/invoices"),
          },
          {
            key: "todayExpenses",
            label: t("cashier.stats.todayExpenses"),
            value: formatCurrency(summary?.today_expenses || 0),
            icon: Coins,
            tone: "danger",
          },
          {
            key: "present",
            label: t("cashier.stats.presentEmployees"),
            value: summary?.present_employees_count || 0,
            icon: UserCheck,
            tone: "accent",
          },
          {
            key: "waiting",
            label: t("cashier.stats.waitingService"),
            value: summary?.waiting_customers || 0,
            icon: Clock,
            tone: "warning",
          },
        ]}
      />
      <KpiStrip
        items={[
          {
            key: "bookings",
            label: t("cashier.stats.bookings"),
            value: summary?.today_appointments || 0,
            icon: CalendarDays,
            tone: "info",
            onClick: () => navigate("/appointments"),
          },
          {
            key: "invoices",
            label: t("cashier.invoices"),
            value: summary?.invoices_count || 0,
            icon: Receipt,
            tone: "default",
            onClick: () => navigate("/invoices"),
          },
          {
            key: "cancellations",
            label: t("cashier.stats.cancellationsToday"),
            value: summary?.todayCancellationsCount || 0,
            icon: X,
            tone: "danger",
            onClick: () => navigate("/appointments?quickFilter=cancelled"),
          },
          {
            key: "cancellationRate",
            label: t("cashier.stats.cancellationRate"),
            value: `${summary?.cancellationRate || 0}%`,
            icon: TrendingUp,
            tone: "warning",
          },
        ]}
      />
    </div>
  );
}
