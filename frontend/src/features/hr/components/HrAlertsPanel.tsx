import { motion, useReducedMotion } from "framer-motion";
import { ShieldAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { DocumentRecord } from "@/types/employee";
import type { ExpiringContract } from "@/features/hr/api/employees";

/**
 * HR-02 — one card for everything that is about to run out.
 *
 * Expiring documents and expiring contracts used to be two separate bars
 * stacked above the roster, each with its own shape: one listed names in
 * chips, the other hid them behind a single click target on the whole bar.
 * They now share one warning card — a single header, one palette, and a
 * section per kind that renders only when it has something to say.
 *
 * Presentational by design: HRManagement owns the data and wires each
 * contract chip to that employee's file, so the panel never navigates on
 * its own. Every contract is a button, not just the first one.
 */
export default function HrAlertsPanel({
  expiringDocs,
  expiringContracts,
  onContractClick,
}: {
  expiringDocs: DocumentRecord[];
  expiringContracts: ExpiringContract[];
  onContractClick?: (contract: ExpiringContract) => void;
}) {
  const { t } = useTranslation("owner");
  const reduceMotion = useReducedMotion();

  const hasDocs = expiringDocs.length > 0;
  const hasContracts = expiringContracts.length > 0;
  if (!hasDocs && !hasContracts) return null;

  return (
    <motion.div
      initial={reduceMotion ? false : { opacity: 0, y: -6 }}
      animate={reduceMotion ? undefined : { opacity: 1, y: 0 }}
      role="status"
      aria-live="polite"
      className="flex flex-col gap-3 rounded-xl border border-warning-line bg-warning-bg p-4 text-content shadow-sm"
    >
      <div className="flex items-center gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-warning/10 text-warning">
          <ShieldAlert size={19} aria-hidden="true" />
        </div>
        <h3 className="text-sm font-bold text-content">
          {t("hr.alertsPanelTitle")}
        </h3>
      </div>

      {hasDocs && (
        <section
          aria-labelledby="hr-alerts-docs-label"
          className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="min-w-0">
            <h4
              id="hr-alerts-docs-label"
              className="text-xs font-bold text-content"
            >
              {t("hr.docExpiryAlert")}
            </h4>
            <p className="mt-0.5 text-xs font-medium leading-relaxed text-content-secondary">
              {t("hr.docExpiryMessage", { count: expiringDocs.length })}
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-1.5 self-start sm:self-auto">
            {expiringDocs.slice(0, 3).map((doc, index) => (
              <span
                key={doc.id ?? `${doc.employeeName}-${doc.title}-${index}`}
                title={[doc.employeeName, doc.title].filter(Boolean).join(": ")}
                className="inline-flex max-w-[230px] items-center gap-1.5 rounded-md border border-warning-line bg-raised px-2 py-1 text-[10px] font-semibold text-content-secondary"
              >
                <span className="truncate">{doc.employeeName || "—"}</span>
                <span className="truncate font-medium text-content-tertiary">
                  {doc.title}
                </span>
              </span>
            ))}
            {expiringDocs.length > 3 && (
              <span className="inline-flex h-6 items-center rounded-md border border-warning-line bg-sunken px-2 text-[10px] font-semibold tabular-nums text-content-tertiary">
                +{expiringDocs.length - 3}
              </span>
            )}
          </div>
        </section>
      )}

      {hasContracts && (
        <section
          aria-labelledby="hr-alerts-contracts-label"
          className={
            hasDocs
              ? "flex flex-col gap-2 border-t border-warning-line/50 pt-3 sm:flex-row sm:items-center sm:justify-between"
              : "flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"
          }
        >
          <div className="min-w-0">
            <h4
              id="hr-alerts-contracts-label"
              className="text-xs font-bold text-content"
            >
              {t("hr.contractsExpiringTitle")}
            </h4>
            <p className="mt-0.5 text-xs font-medium leading-relaxed text-content-secondary">
              {t("hr.contractsExpiringHint", {
                count: expiringContracts.length,
              })}
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-1.5 self-start sm:self-auto">
            {expiringContracts.slice(0, 3).map((contract) => {
              const daysLabel = t("hr.contractDaysLeft", {
                days: contract.days_remaining,
              });
              return (
                <button
                  key={contract.id}
                  type="button"
                  onClick={() => onContractClick?.(contract)}
                  aria-label={`${contract.full_name} — ${daysLabel}`}
                  title={
                    contract.job_title
                      ? `${contract.full_name}: ${contract.job_title}`
                      : contract.full_name
                  }
                  className="inline-flex max-w-[260px] cursor-pointer items-center gap-1.5 rounded-md border border-warning-line bg-raised px-2 py-1 text-[10px] font-semibold text-content-secondary transition-colors hover:border-warning"
                >
                  <span className="truncate">{contract.full_name || "—"}</span>
                  <span className="shrink-0 font-medium tabular-nums text-content-tertiary">
                    {daysLabel}
                  </span>
                </button>
              );
            })}
            {expiringContracts.length > 3 && (
              <span className="inline-flex h-6 items-center rounded-md border border-warning-line bg-sunken px-2 text-[10px] font-semibold tabular-nums text-content-tertiary">
                +{expiringContracts.length - 3}
              </span>
            )}
          </div>
        </section>
      )}
    </motion.div>
  );
}
