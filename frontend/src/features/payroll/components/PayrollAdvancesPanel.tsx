import { Banknote, MinusCircle, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/shared/EmptyState";
import { PremiumCard } from "@/components/shared/PremiumUI";
import { cn, formatCurrency, formatDate } from "@/lib/core/utils";
import { daySpan, salonDayKey } from "@/lib/format/salonTime";
import { getToday } from "@/lib/format/date";
import { PAYROLL_CARD_SURFACE } from "@/features/payroll/payrollSurface";
import type { AdvanceRecord } from "@/types/payroll";

export interface PayrollAdvancesPanelProps {
  advances: AdvanceRecord[];
  loading: boolean;
  pendingAdvancesTotal: number;
  agingSummary: string;
  onRequestDelete: (id: number | string) => void;
  onNewAdvance: () => void;
  canEditPayroll?: boolean;
}

/**
 * The advances ledger tab panel: header (pending total + ageing summary +
 * new-advance button) and the ledger table. The page owns the delete
 * confirmation dialog and the advance modal, so this only fires callbacks
 * (`onRequestDelete`, `onNewAdvance`). PYR-005 split; payroll convention:
 * internal useTranslation.
 */
export function PayrollAdvancesPanel({
  advances,
  loading,
  pendingAdvancesTotal,
  agingSummary,
  onRequestDelete,
  onNewAdvance,
  canEditPayroll = true,
}: PayrollAdvancesPanelProps) {
  const { t } = useTranslation("owner");

  /**
   * The ageing reference day.
   *
   * The server ages the advances on its own clock; the browser aged them on
   * `Date.now()`, which put a row in a different bucket than the one the
   * insights panel reports. `getToday()` is the salon's own day, not the
   * browser's.
   */
  const todayKey = getToday();

  return (
    <PremiumCard noPadding className={`${PAYROLL_CARD_SURFACE} overflow-hidden`} animate={false}>
      <div className="flex flex-col justify-between gap-4 border-b border-line bg-gradient-to-b from-danger-bg/40 to-transparent p-4 sm:flex-row sm:items-center sm:p-5">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-danger-line bg-danger-bg text-danger-content shadow-soft">
            <Banknote size={18} aria-hidden />
          </span>
          <div className="min-w-0">
            <h2 className="flex flex-wrap items-center gap-2 font-display text-base font-black text-content">
              {t("payroll.advancesTitle")}
              <Badge className="rounded-full border-none bg-danger px-2.5 tabular-nums text-[11px] font-black text-white dark:text-zinc-950">
                {advances.length}
              </Badge>
            </h2>
            <p className="mt-0.5 text-xs font-bold text-content-tertiary">{t("payroll.advancesDesc")}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {advances.length > 0 ? (
            <span className="inline-flex items-center gap-1.5 rounded-xl border border-warning-line bg-warning-bg px-3 py-1.5 text-[11px] font-black tabular-nums text-warning-content">
              {t("payroll.pendingAdvancesTotal")}
              <span dir="ltr">{formatCurrency(pendingAdvancesTotal)}</span>
            </span>
          ) : null}
          {agingSummary ? (
            <span className="hidden rounded-xl border border-line bg-sunken px-3 py-1.5 text-[11px] font-black tabular-nums text-content-secondary sm:inline-flex">
              {agingSummary}
            </span>
          ) : null}
          {canEditPayroll ? (
            <Button
              variant="outline"
              size="sm"
              onClick={onNewAdvance}
              className="h-9 rounded-xl border-danger-line bg-raised font-black text-danger-content transition-colors hover:border-danger hover:bg-danger hover:text-white dark:hover:text-zinc-950"
            >
              <MinusCircle size={14} className="me-1.5" aria-hidden />
              {t("payroll.advanceNew")}
            </Button>
          ) : null}
        </div>
      </div>

      <div className="overflow-x-auto custom-scrollbar">
        <table className="w-full min-w-[720px] text-start">
          <thead>
            <tr className="border-b border-line bg-sunken/60">
              <th scope="col" className="px-4 py-3 text-start text-[11px] font-black uppercase tracking-[0.14em] text-content-tertiary sm:px-5">
                {t("payroll.tblEmployee")}
              </th>
              <th scope="col" className="px-4 py-3 text-end text-[11px] font-black uppercase tracking-[0.14em] text-content-tertiary sm:px-5">
                {t("payroll.tblAmount")}
              </th>
              <th scope="col" className="px-4 py-3 text-start text-[11px] font-black uppercase tracking-[0.14em] text-content-tertiary sm:px-5">
                {t("payroll.tblDate")}
              </th>
              <th scope="col" className="px-4 py-3 text-start text-[11px] font-black uppercase tracking-[0.14em] text-content-tertiary sm:px-5">
                {t("payroll.advanceAgeHeader")}
              </th>
              <th scope="col" className="px-4 py-3 text-start text-[11px] font-black uppercase tracking-[0.14em] text-content-tertiary sm:px-5">
                {t("payroll.tblNote")}
              </th>
              <th scope="col" className="px-4 py-3 text-center text-[11px] font-black uppercase tracking-[0.14em] text-content-tertiary print:hidden sm:px-5">
                {t("payroll.tblDelete")}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line-subtle">
            {loading && advances.length === 0 ? (
              <tr aria-hidden>
                <td colSpan={6} className="px-6 py-5">
                  <div className="h-10 motion-safe:animate-pulse rounded-xl bg-sunken" />
                </td>
              </tr>
            ) : advances.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-6 py-6">
                  <EmptyState
                    variant="table"
                    icon={Banknote}
                    title={t("payroll.noAdvances")}
                    message={t("payroll.noAdvancesHint")}
                  />
                </td>
              </tr>
            ) : (
              advances.map((advance) => {
                const age = advanceAge(advance, todayKey);
                const critical = age > 90;
                const warning = age > 60;
                return (
                  <tr key={String(advance.id)} className="group transition-colors hover:bg-sunken/40">
                    <td className="payroll-cell">
                      <div className="flex items-center gap-3">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-line bg-sunken text-xs font-black text-content-accent transition-colors group-hover:border-line-accent group-hover:bg-accent-soft/30">
                          {String(advance.employee_name || "?").slice(0, 1).toUpperCase()}
                        </span>
                        <div className="min-w-0">
                          <div className="truncate text-sm font-black text-content">
                            {String(advance.employee_name || t("payroll.employeeWithId", { id: String(advance.employee_id) }))}
                          </div>
                          <div className="text-[11px] font-bold text-content-tertiary">{t("payroll.pendingBadge")}</div>
                        </div>
                      </div>
                    </td>
                    <td className="payroll-cell text-end sm:px-5">
                      <span className="inline-flex rounded-lg bg-danger-bg px-2 py-1 text-sm font-black tabular-nums text-danger-content" dir="ltr">
                        {formatCurrency(advance.amount)}
                      </span>
                    </td>
                    <td className="payroll-cell text-xs font-bold tabular-nums text-content-secondary sm:px-5">
                      {advance.advance_date ? formatDate(advance.advance_date) : "—"}
                    </td>
                    <td className="payroll-cell">
                      <span
                        className={cn(
                          "inline-flex items-center rounded-full border px-2.5 py-1 text-[11px] font-black tabular-nums",
                          critical
                            ? "border-danger-line bg-danger-bg text-danger-content"
                            : warning
                              ? "border-warning-line bg-warning-bg text-warning-content"
                              : "border-line bg-sunken text-content-secondary",
                        )}
                      >
                        {t("payroll.ageDays", { count: age })}
                      </span>
                    </td>
                    <td className="max-w-[240px] truncate payroll-cell text-xs font-bold text-content-secondary sm:px-5" title={String(advance.description || "")}>
                      {String(advance.description || "—")}
                    </td>
                    <td className="payroll-cell text-center print:hidden sm:px-5">
                      {canEditPayroll ? (
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => onRequestDelete(advance.id as number | string)}
                          className="h-8 w-8 rounded-lg text-content-tertiary transition-colors hover:bg-danger-bg hover:text-danger-content focus-visible:ring-2 focus-visible:ring-danger/40"
                          aria-label={t("payroll.deleteAdvanceAction", {
                            name: String(advance.employee_name || ""),
                          })}
                        >
                          <Trash2 size={14} aria-hidden />
                        </Button>
                      ) : null}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </PremiumCard>
  );
}

/**
 * The age of an advance in days.
 *
 * The server ages the advances on its own clock and the insights panel
 * reports its buckets; the browser used `Date.now()`, which disagreed with
 * them around midnight and on a machine whose clock is off. A server-side age
 * wins when the API sends one, otherwise the distance is counted on the
 * salan's own calendar.
 */
function advanceAge(advance: AdvanceRecord, todayKey: string): number {
  const serverAge = Number(advance.age_days);
  if (Number.isFinite(serverAge) && serverAge >= 0) return serverAge;

  const key = salonDayKey(advance.advance_date);
  if (!key) return 0;
  return Math.max(0, daySpan(key, todayKey) - 1);
}

export default PayrollAdvancesPanel;