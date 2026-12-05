/** Reception KPI strip (moved from ReceptionBoard page). */
import {
  CalendarDays,
  CheckCheck,
  Clock,
  Scissors,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { formatCurrency } from "@/lib/core/utils";
import { StatStrip } from "@/components/shared/StatStrip";
import { useTranslation } from "react-i18next";

export default function ReceptionKpis({ kpis }: { kpis: any }) {
  const { t } = useTranslation("reception");
  return (
    <StatStrip
      items={[
        { label: t("board.kpi_total"), value: kpis.total, icon: CalendarDays, tone: "default" },
        { label: t("board.kpi_waiting"), value: kpis.waiting, icon: Clock, tone: "warning" },
        { label: t("board.kpi_in_service"), value: kpis.inService, icon: Scissors, tone: "info" },
        { label: t("board.kpi_cashier"), value: kpis.cashier, icon: Wallet, tone: "info" },
        { label: t("board.kpi_done"), value: kpis.done, icon: CheckCheck, tone: "success" },
        {
          label: t("board.kpi_revenue"),
          value: formatCurrency(kpis.revenue),
          icon: TrendingUp,
          tone: "success",
        },
      ]}
    />
  );
}
