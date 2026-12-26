import { motion } from "framer-motion";
import { ShieldCheck } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { PremiumCard } from "@/components/shared/PremiumUI";
import { formatCurrency } from "@/lib/core/utils";

interface ProjectedSalaryMetrics {
  attendance_percent?: number | string | null;
  [key: string]: unknown;
}

interface ProjectedSalary {
  net_salary?: number | string | null;
  metrics?: ProjectedSalaryMetrics | null;
  [key: string]: unknown;
}

interface SalaryHighlightProps {
  projectedSalary: ProjectedSalary | null | undefined;
}

export const SalaryHighlight = ({ projectedSalary }: SalaryHighlightProps) => {
  const { t } = useTranslation("dashboards");
  if (!projectedSalary) return null;

  const attendancePercent = projectedSalary.metrics?.attendance_percent;
  const hasAttendance =
    attendancePercent != null && attendancePercent !== "";

  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
      <PremiumCard className="border-line bg-raised overflow-hidden relative">
        <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3 sm:gap-4">
            <div className="flex h-12 w-12 sm:h-14 sm:w-14 shrink-0 items-center justify-center rounded-2xl bg-accent-soft">
              <ShieldCheck size={26} className="text-accent" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base sm:text-lg font-black text-content">
                {t("barber.salary.title")}
              </h3>
              <p className="text-[11px] sm:text-xs font-bold text-content-secondary">
                {t("barber.salary.subtitle")}
              </p>
            </div>
          </div>
          <div className="sm:text-end">
            <div className="text-3xl sm:text-4xl font-black text-content tabular-nums">
              {formatCurrency(projectedSalary.net_salary)}
            </div>
            {hasAttendance && (
              <div className="mt-2">
                <Badge
                  variant="outline"
                  className="text-[11px] font-black text-success border-success-line"
                >
                  {t("barber.salary.attendance", { percent: attendancePercent })}
                </Badge>
              </div>
            )}
          </div>
        </div>
      </PremiumCard>
    </motion.div>
  );
};
