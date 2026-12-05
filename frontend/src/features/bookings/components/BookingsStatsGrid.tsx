import { Activity, Clock, Globe, Sparkles, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { StatStrip } from "@/components/shared/StatStrip";

interface StatsShape {
  total: number;
  online: number;
  waiting: number;
  reception: number;
  cancelled: number;
}

export default function BookingsStatsGrid({
  stats,
  setActiveTab,
  setQuickFilter,
}: {
  stats: StatsShape;
  setActiveTab: (v: string) => void;
  setQuickFilter: (v: string) => void;
}) {
  const { t } = useTranslation("bookings");
  const go = (tab: string) => () => {
    setActiveTab(tab);
    setQuickFilter("all");
  };
  return (
    <StatStrip
      items={[
        { label: t("stats.total"), value: stats.total, icon: Activity, tone: "default", onClick: go("الكل") },
        { label: t("stats.online"), value: stats.online, icon: Globe, tone: "info", onClick: go("أونلاين") },
        { label: t("stats.waiting"), value: stats.waiting, icon: Clock, tone: "warning", onClick: go("بانتظار الخدمة") },
        { label: t("stats.reception"), value: stats.reception, icon: Sparkles, tone: "success", onClick: go("عند الاستقبال") },
        { label: t("stats.cancelled"), value: stats.cancelled, icon: X, tone: "danger", onClick: go("الملغاة") },
      ]}
    />
  );
}
