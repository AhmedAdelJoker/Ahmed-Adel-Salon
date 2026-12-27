import { Activity, AlertTriangle, Target, TrendingUp, Users } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { ContentPanel } from "@/components/shared/PremiumUI";
import { formatCurrency } from "@/lib/core/utils";
import { getIntlLocale } from "@/lib/format/locale";
import { InsightCard } from "@/features/reports-dashboard";
import type { CancellationStats, DailyPoint } from "@/features/reports-dashboard";

export interface SmartInsightsProps {
  newCustomersThisWeek: number | null | undefined;
  onNavigate: (to: string) => void;
  cancellations?: CancellationStats | null;
  daily?: DailyPoint[] | null;
}

/** "2026-11-26" -> a localized day label, without timezone shifting. */
function formatDayLabel(isoDate: string, locale: string): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  if (!year || !month || !day) return isoDate;
  return new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

export function SmartInsights({
  newCustomersThisWeek,
  onNavigate,
  cancellations,
  daily,
}: SmartInsightsProps) {
  const { t, i18n } = useTranslation("owner");
  const locale = getIntlLocale(i18n.language);
  const bestDay =
    daily && daily.length > 0
      ? daily.reduce((top, d) => (d.revenue > top.revenue ? d : top), daily[0])
      : null;

  return (
    <ContentPanel className="border-line shadow-none rounded-xl" title={undefined} subtitle={undefined} actions={undefined}>
      <div className="flex items-center justify-between mb-4">
        <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-accent-soft text-accent">
          <Target size={20} />
        </div>
        <Badge variant="primary" className="text-[11px] font-black px-2 py-0.5">
          <Activity size={13} className="ms-1 animate-pulse" /> {t("smartInsights.badge")}
        </Badge>
      </div>
      <div className="space-y-4">
        <InsightCard
          icon={AlertTriangle}
          iconColor="warning"
          title={t("smartInsights.cancellationRateTitle")}
          description={
            cancellations
              ? cancellations.rate != null
                ? t("smartInsights.cancellationRateValue", {
                    count: cancellations.count,
                    total: cancellations.total,
                    rate: cancellations.rate,
                  })
                : t("smartInsights.cancellationRateNoData")
              : t("smartInsights.cancellationRateFailed")
          }
          actionLabel={t("smartInsights.reviewCancelled")}
          onAction={() => onNavigate("/appointments?quickFilter=cancelled")}
        />
        <InsightCard
          icon={TrendingUp}
          iconColor="success"
          title={t("smartInsights.bestDayTitle")}
          description={
            bestDay && bestDay.revenue > 0
              ? bestDay.appointments > 0
                ? t("smartInsights.bestDayValue", {
                    date: formatDayLabel(bestDay.date, locale),
                    revenue: formatCurrency(bestDay.revenue),
                    appointments: bestDay.appointments,
                  })
                : t("smartInsights.bestDayValueNoAppointments", {
                    date: formatDayLabel(bestDay.date, locale),
                    revenue: formatCurrency(bestDay.revenue),
                  })
              : t("smartInsights.bestDayNoData")
          }
          actionLabel={t("smartInsights.viewOperationalReports")}
          onAction={() => onNavigate("/owner/reports")}
        />
        <InsightCard
          icon={Users}
          iconColor="info"
          title={t("smartInsights.newCustomersTitle")}
          description={
            newCustomersThisWeek == null
              ? t("reports.couldNotCalculate")
              : t("smartInsights.newCustomersBody", { count: newCustomersThisWeek })
          }
          actionLabel={t("smartInsights.viewCustomers")}
          onAction={() => onNavigate("/customers")}
        />
      </div>
    </ContentPanel>
  );
}
