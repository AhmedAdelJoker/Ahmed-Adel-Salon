import { History } from "lucide-react";
import { PageHeader } from "@/components/shared/PremiumUI";
import MonthlyRegister from "@/features/attendance/components/MonthlyRegister";
import type { TranslateFn } from "@/features/attendance/utils/attendance";

export default function ArchiveView({
  t,
  locale,
  language,
  searchTerm,
}: {
  t: TranslateFn;
  locale: string;
  language?: string;
  /** Command-bar employee search: narrows the expanded day detail rows. */
  searchTerm?: string;
}) {
  return (
    <div
      className="space-y-5"
      id="attendance-panel-archive"
      role="tabpanel"
      aria-labelledby="attendance-tab-archive"
    >
      <PageHeader
        title={t("attendance.archiveHero")}
        subtitle={t("attendance.archiveHeroSub")}
        icon={History}
        badge={t("attendance.archiveBadge")}
        actions={
          <p className="max-w-[280px] text-xs font-semibold leading-relaxed text-content-secondary">
            {t("attendance.archiveMonthlyNote")}
          </p>
        }
      />

      <MonthlyRegister t={t} locale={locale} language={language} searchTerm={searchTerm} />
    </div>
  );
}
