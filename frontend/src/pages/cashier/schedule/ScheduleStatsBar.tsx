import { memo } from "react";
import { useTranslation } from "react-i18next";
import { StatStrip } from "@/components/shared/StatStrip";
import {
  CalendarDays,
  Clock3,
  Scissors,
  Sparkles,
  Users,
  Ban,
} from "lucide-react";

const ScheduleStatsBar = memo(({ stats }: any) => {
  const { t } = useTranslation("schedule");
  return (
    <StatStrip
      items={[
        { label: t("stats.today"), value: stats.total, icon: CalendarDays, tone: "default" },
        { label: t("stats.waiting"), value: stats.confirmed, icon: Clock3, tone: "warning" },
        { label: t("stats.inProgress"), value: stats.inProgress, icon: Scissors, tone: "info" },
        { label: t("stats.reception"), value: stats.reception, icon: Sparkles, tone: "success" },
        { label: t("stats.done"), value: stats.done, icon: Users },
        { label: t("stats.cancelled"), value: stats.cancelled, icon: Ban, tone: "danger" },
      ]}
    />
  );
});

ScheduleStatsBar.displayName = "ScheduleStatsBar";

export default ScheduleStatsBar;
