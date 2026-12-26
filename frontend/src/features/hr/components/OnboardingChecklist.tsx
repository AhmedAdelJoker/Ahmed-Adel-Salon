import { useTranslation } from "react-i18next";
import { ClipboardList } from "lucide-react";
import { cn } from "@/lib/core/utils";
import { formatEmployeeDate } from "@/features/hr/utils/helpers";
import { getIntlLocale } from "@/lib/format/locale";
import type { OnboardingStepRecord } from "@/features/hr/types";

/**
 * The hire's onboarding checklist: post-creation follow-ups (signed contract
 * copy, health certificate, first shadow shift...) with a completion stamp
 * per step. Presentational on purpose — the profile page owns fetching and
 * the optimistic toggle, this renders progress + rows.
 */
export default function OnboardingChecklist({
  steps,
  onToggleStatus,
}: {
  steps: OnboardingStepRecord[];
  onToggleStatus: (
    step: OnboardingStepRecord,
    next: "done" | "pending",
  ) => void;
}) {
  const { t, i18n } = useTranslation("owner");
  const language = i18n.resolvedLanguage || i18n.language || "ar";
  const locale = getIntlLocale(language);
  const isEn = language.startsWith("en");

  if (steps.length === 0) return null;

  const doneCount = steps.filter((s) => s.status === "done").length;
  const percent = Math.round((doneCount / steps.length) * 100);

  return (
    <div className="rounded-2xl border border-line bg-raised p-5">
      <h2 className="flex items-center gap-2 text-sm font-black text-content">
        <ClipboardList size={15} className="text-accent" aria-hidden="true" />
        {t("hr.onboardingTitle")}
        <span className="ms-auto text-xs font-bold tabular-nums text-content-secondary">
          {t("hr.onboardingProgress", { done: doneCount, total: steps.length })}
        </span>
      </h2>
      <div
        className="mt-3 h-2 overflow-hidden rounded-full bg-sunken"
        role="progressbar"
        aria-valuenow={doneCount}
        aria-valuemax={steps.length}
        aria-label={t("hr.onboardingTitle")}
      >
        <div
          className="h-full rounded-full bg-success transition-all duration-300"
          style={{ width: `${percent}%` }}
        />
      </div>
      <ol className="mt-3 space-y-1">
        {steps.map((step) => {
          const done = step.status === "done";
          const skipped = step.status === "skipped";
          const title = isEn ? step.titleEn : step.titleAr;
          return (
            <li
              key={step.id}
              className="flex items-start gap-3 rounded-xl px-2 py-1.5 transition-colors hover:bg-sunken/60"
            >
              <label className="mt-0.5 flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center">
                <span className="sr-only">{title}</span>
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-accent"
                  checked={done}
                  disabled={skipped}
                  onChange={(e) =>
                    onToggleStatus(step, e.target.checked ? "done" : "pending")
                  }
                />
              </label>
              <div className="min-w-0 flex-1 py-2">
                <div
                  className={cn(
                    "text-sm font-bold leading-snug",
                    done || skipped
                      ? "text-content-tertiary line-through"
                      : "text-content",
                  )}
                >
                  {title}
                </div>
                {done && step.completedAt && (
                  <div className="mt-0.5 text-xs font-medium tabular-nums text-content-tertiary">
                    {formatEmployeeDate(step.completedAt, locale)}
                  </div>
                )}
                {skipped && (
                  <div className="mt-0.5 text-xs font-bold text-content-tertiary">
                    {t("hr.onboardingSkipped")}
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
