import { Activity, Clock, Globe, Sparkles, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { StatStrip } from "@/components/shared/StatStrip";
import { useBookings } from "@/features/bookings/state/BookingsContext";

export default function BookingsStatsGrid() {
  const { stats, activeTab, setActiveTab, setQuickFilter } = useBookings();
  const { t } = useTranslation("bookings");
  const go = (tab: string) => () => {
    setActiveTab(tab);
    setQuickFilter("all");
  };
  return (
    <StatStrip
      items={[
        { label: t("stats.total"), value: stats.total, icon: Activity, tone: "default", onClick: go("all"), ariaPressed: activeTab === "all" },
        { label: t("stats.online"), value: stats.online, icon: Globe, tone: "info", onClick: go("online"), ariaPressed: activeTab === "online" },
        { label: t("stats.waiting"), value: stats.waiting, icon: Clock, tone: "warning", onClick: go("waiting"), ariaPressed: activeTab === "waiting" },
        { label: t("stats.reception"), value: stats.reception, icon: Sparkles, tone: "success", onClick: go("at_reception"), ariaPressed: activeTab === "at_reception" },
        { label: t("stats.cancelled"), value: stats.cancelled, icon: X, tone: "danger", onClick: go("cancelled"), ariaPressed: activeTab === "cancelled" },
      ]}
    />
  );
}
