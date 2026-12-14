import { Activity, Clock, Globe, Sparkles, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { StatStrip } from "@/components/shared/StatStrip";
import { useBookings } from "@/features/bookings/state/BookingsContext";

export default function BookingsStatsGrid() {
  // Plain KPI mirrors: the tab bar owns filtering, so these no longer act as
  // a second (and contradictory) filter system. When the server aggregate is
  // available it wins over the client-derived counts.
  const { stats, summary } = useBookings();
  const { t } = useTranslation("bookings");
  const value = (client: number, server?: number) =>
    summary && typeof server === "number" ? server : client;
  return (
    <StatStrip
      items={[
        { label: t("stats.total"), value: value(stats.total, summary?.total), icon: Activity, tone: "default" },
        { label: t("stats.online"), value: value(stats.online, summary?.online), icon: Globe, tone: "info" },
        { label: t("stats.waiting"), value: value(stats.waiting, summary?.waiting), icon: Clock, tone: "warning" },
        { label: t("stats.reception"), value: value(stats.reception, summary?.at_reception), icon: Sparkles, tone: "success" },
        { label: t("stats.cancelled"), value: value(stats.cancelled, summary?.cancelled), icon: X, tone: "danger" },
      ]}
    />
  );
}
