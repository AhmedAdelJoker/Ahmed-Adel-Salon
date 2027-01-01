import { Clock3, Eye } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getDailySummaryLabels } from "@/features/daily-summary/labels";
import { getSettlementApprovalStatus, getSettlementStatus } from "@/features/daily-summary/settlement";
import type { CashSettlementShiftRead } from "@/features/daily-summary/types";
import { cn } from "@/lib/core/utils";
import { salonTime } from "@/lib/format/salonTime";
import { Money, StatusBadge, ApprovalBadge } from "./SettlementBadges";
import { ShiftIdentity, SettlementAction } from "./ShiftDetails";

export interface SettlementShiftCardsProps {
  shifts: CashSettlementShiftRead[];
  labels: ReturnType<typeof getDailySummaryLabels>;
  canSettle: boolean;
  canApprove: boolean;
  settlePending: boolean;
  settleShiftId: number | null;
  approvalPending: boolean;
  approvalShiftId: number | null;
  onSettle: (shift: CashSettlementShiftRead) => void;
  onApprove: (shift: CashSettlementShiftRead) => void;
  onSelectShiftId: (id: number) => void;
}

/**
 * The mobile shift cards (xl:hidden) — one article per visible shift with the
 * expected/actual/variance triple, timing, and the settle/approve actions.
 * Presentational: the page owns the shift list, the gating expressions and the
 * mutation pending state, passing them in (CBS-001 split). The `pending`
 * expression and the canSettle/canApprove gating are copied verbatim from the
 * page so SettlementAction disables exactly as before.
 */
export function SettlementShiftCards({
  shifts,
  labels,
  canSettle,
  canApprove,
  settlePending,
  settleShiftId,
  approvalPending,
  approvalShiftId,
  onSettle,
  onApprove,
  onSelectShiftId,
}: SettlementShiftCardsProps) {
  return (
    <div className="min-w-0 space-y-3 xl:hidden">
      {shifts.map((shift) => {
        const shiftStatus = getSettlementStatus(shift);
        return (
          <article key={shift.id} className="rounded-2xl border border-line bg-raised p-4 shadow-soft">
            <div className="flex items-start justify-between gap-3">
              <ShiftIdentity shift={shift} labels={labels} />
              <div className="flex flex-wrap justify-end gap-2">
                <StatusBadge status={shiftStatus} labels={labels} />
                <ApprovalBadge status={getSettlementApprovalStatus(shift)} labels={labels} />
              </div>
            </div>
            <div className="mt-4 grid grid-cols-3 gap-2 rounded-xl border border-line bg-sunken/60 p-3 text-center">
              <div>
                <p className="text-[11px] font-bold text-content-secondary">{labels.settlementExpected}</p>
                <Money value={shift.expected_closing_cash} className="mt-1 block text-xs font-black" />
              </div>
              <div>
                <p className="text-[11px] font-bold text-content-secondary">{labels.settlementActual}</p>
                {shift.actual_closing_cash == null ? (
                  <span className="mt-1 block text-xs font-black">—</span>
                ) : (
                  <Money value={shift.actual_closing_cash} className="mt-1 block text-xs font-black" />
                )}
              </div>
              <div>
                <p className="text-[11px] font-bold text-content-secondary">{labels.settlementVariance}</p>
                {shift.variance == null ? (
                  <span className="mt-1 block text-xs font-black">—</span>
                ) : (
                  <Money
                    value={shift.variance} exact
                    className={cn(
                      "mt-1 block text-xs font-black",
                      shiftStatus === "shortage" && "text-danger-content",
                      shiftStatus === "overage" && "text-warning-content",
                    )}
                  />
                )}
              </div>
            </div>
            <div className="mt-3 flex items-center justify-between gap-2 text-[11px] font-bold text-content-secondary">
              <span className="flex items-center gap-1.5"><Clock3 size={13} aria-hidden="true" />{salonTime(shift.opened_at)} — {salonTime(shift.closed_at)}</span>
              <span>{shift.invoice_count} {labels.settlementInvoices}</span>
            </div>
            <div className="mt-4 flex gap-2">
              <Button variant="outline" size="sm" className="flex-1" onClick={() => onSelectShiftId(shift.id)}>
                <Eye size={14} aria-hidden="true" />
                {labels.showDetails}
              </Button>
              <SettlementAction
                shift={shift}
                labels={labels}
                canSettle={canSettle}
                canApprove={canApprove}
                pending={
                  (settlePending && settleShiftId === shift.id) ||
                  (approvalPending && approvalShiftId === shift.id)
                }
                onSettle={onSettle}
                onApprove={onApprove}
                className="flex-1"
              />
            </div>
          </article>
        );
      })}
    </div>
  );
}

export default SettlementShiftCards;