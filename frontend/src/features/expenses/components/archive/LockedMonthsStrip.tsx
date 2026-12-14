import { LockKeyhole } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { useTranslation } from "react-i18next";
import { useLockedMonths } from "@/features/expenses/hooks/useLockedMonths";

/** Closed (approved) months pinned under the archive filters. */
export function LockedMonthsStrip() {
  const { t } = useTranslation("owner");
  const months = useLockedMonths();

  if (!months.length) return null;

  return (
    <section
      className="flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-raised px-4 py-3 shadow-soft"
      aria-label={t("expensesArch.lockedMonths")}
    >
      <span className="inline-flex items-center gap-1.5 text-[11px] font-black text-content-tertiary">
        <LockKeyhole size={12} aria-hidden="true" />{" "}
        {t("expensesArch.lockedMonths")}
      </span>
      {months.map((month) => (
        <Badge
          key={month.key}
          variant="outline"
          className="rounded-full border-warning-line bg-warning-soft text-[11px] font-black text-warning-content"
        >
          <LockKeyhole size={13} className="me-1" aria-hidden="true" />{" "}
          {month.key}
        </Badge>
      ))}
    </section>
  );
}
