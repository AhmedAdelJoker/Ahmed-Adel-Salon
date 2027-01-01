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
import type {
  BoardStageKey,
  ReceptionKpis as ReceptionKpisData,
} from "@/features/reception/types";

export default function ReceptionKpis({
  kpis,
  onSelectStage,
}: {
  kpis: ReceptionKpisData;
  /** Clicking a stage KPI jumps the board to that column (or Done panel). */
  onSelectStage?: (stage: BoardStageKey) => void;
}) {
  const { t } = useTranslation("reception");
  const jump = onSelectStage
    ? (stage: BoardStageKey) => () => onSelectStage(stage)
    : undefined;
  return (
    <StatStrip
      items={[
        {
          label: t("board.kpi_total"),
          value: kpis.total,
          icon: CalendarDays,
          tone: "default",
        },
        {
          label: t("board.kpi_waiting"),
          value: kpis.waiting,
          icon: Clock,
          tone: "warning",
          onClick: jump?.("waiting"),
        },
        {
          label: t("board.kpi_in_service"),
          value: kpis.inService,
          icon: Scissors,
          tone: "info",
          onClick: jump?.("in_service"),
        },
        {
          label: t("board.kpi_cashier"),
          value: kpis.cashier,
          icon: Wallet,
          tone: "info",
          onClick: jump?.("cashier"),
        },
        {
          label: t("board.kpi_done"),
          value: kpis.done,
          icon: CheckCheck,
          tone: "success",
          onClick: jump?.("done"),
        },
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
