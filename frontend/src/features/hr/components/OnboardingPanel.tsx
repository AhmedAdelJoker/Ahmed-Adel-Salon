import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Calendar, ClipboardList } from "lucide-react";
import { cn } from "@/lib/core/utils";
import { getOnboardingSummary } from "@/features/hr/api/employees";
import { formatEmployeeDate } from "@/features/hr/utils/helpers";
import { getIntlLocale } from "@/lib/format/locale";
import type { OnboardingSummaryRecord } from "@/features/hr/types";

/**
 * F-08 — new-hire onboarding progress on the HR page.
 *
 * The profile checklist (OnboardingChecklist) shows one hire's steps; this
 * panel answers the manager's question one level up: "who among the recent
 * hires is still missing pieces, and what are they missing?" — without
 * opening a single profile. Self-fetching and self-hiding: an empty list (or
 * a failed request) renders nothing, because "nobody needs onboarding" is a
 * legitimate state, not an error worth a banner on this page.
 *
 * Visual patterns are borrowed from the profile checklist — same card
 * chrome, same progress bar markup — so a hire's row here and the checklist
 * there read as the same object at two zoom levels.
 */

/** Pending step titles a row names before collapsing into a "+n" badge. */
const VISIBLE_PENDING_TITLES = 3;

/** Past this row count the list scrolls instead of growing the page. */
const SCROLL_AFTER_ROWS = 6;

export default function OnboardingPanel() {
  const { t } = useTranslation("owner");
  const navigate = useNavigate();

  // Same query conventions as the rest of the HR reads (departments,
  // expiring contracts): deduped, cached, and quiet on failure.
  const { data } = useQuery({
    queryKey: ["hr", "onboarding-summary", 30],
    queryFn: () => getOnboardingSummary(30),
    staleTime: 5 * 60_000,
    retry: 1,
  });

  const records = data ?? [];
  if (records.length === 0) return null;

  return (
    <div className="rounded-2xl border border-line bg-raised p-5">
      <h2 className="flex items-center gap-2 text-sm font-black text-content">
        <ClipboardList size={15} className="text-accent" aria-hidden="true" />
        {t("hr.onboardingPanelTitle")}
        <span className="ms-auto text-xs font-bold tabular-nums text-content-secondary">
          {t("hr.onboardingPanelCount", { count: records.length })}
        </span>
      </h2>

      <div
        className={cn(
          "mt-3 space-y-1",
          records.length > SCROLL_AFTER_ROWS && "max-h-80 overflow-y-auto",
        )}
      >
        {records.map((record) => (
          <OnboardingRow
            key={record.employee_id}
            record={record}
            onOpen={() => navigate(`/manager/hr/${record.employee_id}`)}
          />
        ))}
      </div>
    </div>
  );
}

/**
 * One recent hire: who they are, how far their checklist has come, and what
 * is still missing — a button, because its job is to open that hire's file.
 */
function OnboardingRow({
  record,
  onOpen,
}: {
  record: OnboardingSummaryRecord;
  onOpen: () => void;
}) {
  const { t, i18n } = useTranslation("owner");
  const language = i18n.resolvedLanguage || i18n.language || "ar";
  const locale = getIntlLocale(language);
  const isEn = language.startsWith("en");

  const done = record.steps_done;
  const total = record.steps_total;
  // A zero-total checklist means "never started" (legacy hire / profile never
  // opened), not "nothing to do": it must not read as complete.
  const notStarted = total === 0;
  const complete = !notStarted && done >= total;
  const percent = total > 0 ? Math.round((done / total) * 100) : 0;
  // hire_date is filtered null server-side; defend anyway — a missing date
  // drops the chip, it does not crash the row.
  const hireDate = record.hire_date
    ? formatEmployeeDate(record.hire_date, locale)
    : null;

  const pending = record.pending_steps ?? [];
  const visibleSteps = pending.slice(0, VISIBLE_PENDING_TITLES);
  const hiddenCount = pending.length - visibleSteps.length;

  return (
    <button
      type="button"
      onClick={onOpen}
      className="block w-full rounded-xl px-2 py-2 text-start transition-colors hover:bg-sunken/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/50"
    >
      {/* Line 1 — who, and when they joined. */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
        <span className="text-sm font-bold text-content">
          {record.full_name}
        </span>
        {hireDate && (
          <span className="inline-flex items-center gap-1 text-xs font-medium tabular-nums text-content-tertiary">
            <Calendar size={12} aria-hidden="true" />
            {hireDate}
          </span>
        )}
      </div>

      {/* Line 2 — the profile checklist's progress bar, per hire. */}
      <div
        className="mt-2 h-2 overflow-hidden rounded-full bg-sunken"
        role="progressbar"
        aria-valuenow={done}
        aria-valuemax={total}
        aria-label={record.full_name}
      >
        <div
          className="h-full rounded-full bg-success transition-all duration-300"
          style={{ width: `${percent}%` }}
        />
      </div>
      <div className="mt-1 text-xs font-bold tabular-nums text-content-secondary">
        {t("hr.onboardingProgress", { done, total })}
      </div>

      {/* Line 3 — what is left, or the state that replaces "left". */}
      {notStarted ? (
        <div className="mt-1 text-xs font-bold text-content-tertiary">
          {t("hr.onboardingNotStarted")}
        </div>
      ) : complete ? (
        <div className="mt-1 text-xs font-bold text-success">
          {t("hr.onboardingComplete")}
        </div>
      ) : (
        <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs">
          <span className="font-bold tabular-nums text-content-tertiary">
            {t("hr.onboardingRemaining", { count: pending.length })}
          </span>
          {visibleSteps.map((step, index) => (
            <span
              key={step.id}
              className="inline-flex items-center gap-1.5"
            >
              {index > 0 && (
                <span aria-hidden="true" className="text-content-tertiary">
                  •
                </span>
              )}
              <span className="font-medium text-content-secondary">
                {isEn ? step.title_en : step.title_ar}
              </span>
            </span>
          ))}
          {hiddenCount > 0 && (
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="text-content-tertiary">
                •
              </span>
              <span className="font-semibold tabular-nums text-content-tertiary">
                {t("hr.onboardingMoreSteps", { count: hiddenCount })}
              </span>
            </span>
          )}
        </div>
      )}
    </button>
  );
}
