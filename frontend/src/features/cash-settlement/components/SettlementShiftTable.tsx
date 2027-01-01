import { Eye } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { getDailySummaryLabels } from "@/features/daily-summary/labels";
import { getSettlementApprovalStatus, getSettlementStatus } from "@/features/daily-summary/settlement";
import type { CashSettlementShiftRead } from "@/features/daily-summary/types";
import { cn } from "@/lib/core/utils";
import { salonTime } from "@/lib/format/salonTime";
import { Money, StatusBadge, ApprovalBadge } from "./SettlementBadges";
import { ShiftIdentity, SettlementAction } from "./ShiftDetails";

export interface SettlementShiftTableProps {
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
  /** The resolved selected shift (first-visible fallback included) — the row
   * highlight compares against this OBJECT, not the raw selectedShiftId. */
  selectedShift: CashSettlementShiftRead | null;
}

/**
 * The desktop shift table (hidden xl:block) — one row per visible shift with
 * the first-visible-selection highlight, timing, money columns and the
 * settle/approve actions. Presentational: the page owns the shift list, the
 * resolved selectedShift, the gating expressions and the mutation pending
 * state (CBS-001 split). The `selected` highlight uses the passed selectedShift
 * object (NOT selectedShiftId) to preserve the first-visible fallback.
 */
export function SettlementShiftTable({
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
  selectedShift,
}: SettlementShiftTableProps) {
  return (
    <div className="hidden min-w-0 overflow-hidden rounded-2xl border border-line bg-raised shadow-soft xl:block">
      <Table className="min-w-[760px]">
        <TableHeader>
          <TableRow>
            <TableHead className="whitespace-nowrap px-2 text-[11px] sm:px-3">{labels.settlementEmployee}</TableHead>
            <TableHead className="whitespace-nowrap px-2 text-[11px] sm:px-3">{labels.settlementOpened} / {labels.settlementClosed}</TableHead>
            <TableHead className="whitespace-nowrap px-2 text-end text-[11px] sm:px-3">{labels.settlementExpected}</TableHead>
            <TableHead className="whitespace-nowrap px-2 text-end text-[11px] sm:px-3">{labels.settlementActual}</TableHead>
            <TableHead className="whitespace-nowrap px-2 text-end text-[11px] sm:px-3">{labels.settlementVariance}</TableHead>
            <TableHead className="whitespace-nowrap px-2 text-[11px] sm:px-3">{labels.settlementApproval}</TableHead>
            <TableHead className="whitespace-nowrap px-2 text-[11px] sm:px-3">{labels.settlementStatus}</TableHead>
            <TableHead className="whitespace-nowrap px-2 text-end text-[11px] sm:px-3">{labels.showDetails}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {shifts.map((shift) => {
            const shiftStatus = getSettlementStatus(shift);
            const selected = selectedShift?.id === shift.id;
            return (
              <TableRow key={shift.id} className={cn(selected && "bg-accent/5")}>
                <TableCell className="px-2 sm:px-3">
                  <button
                    type="button"
                    onClick={() => onSelectShiftId(shift.id)}
                    className="rounded-xl text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    aria-pressed={selected}
                  >
                    <ShiftIdentity shift={shift} labels={labels} />
                  </button>
                </TableCell>
                <TableCell className="whitespace-nowrap px-2 text-[11px] font-bold tabular-nums text-content-secondary sm:px-3" dir="ltr">
                  {salonTime(shift.opened_at)} — {salonTime(shift.closed_at)}
                </TableCell>
                <TableCell className="whitespace-nowrap px-2 text-end text-xs font-bold sm:px-3"><Money value={shift.expected_closing_cash} /></TableCell>
                <TableCell className="whitespace-nowrap px-2 text-end text-xs font-black sm:px-3">
                  {shift.actual_closing_cash == null ? "—" : <Money value={shift.actual_closing_cash} />}
                </TableCell>
                <TableCell className={cn("whitespace-nowrap px-2 text-end text-xs font-black sm:px-3", shiftStatus === "shortage" && "text-danger-content", shiftStatus === "overage" && "text-warning-content")}>
                  {shift.variance == null ? "—" : <Money value={shift.variance} exact />}
                </TableCell>
                <TableCell className="px-2 sm:px-3">
                  <ApprovalBadge status={getSettlementApprovalStatus(shift)} labels={labels} />
                </TableCell>
                <TableCell className="px-2 sm:px-3"><StatusBadge status={shiftStatus} labels={labels} /></TableCell>
                <TableCell className="px-2 sm:px-3">
                  <div className="flex items-center justify-end gap-1.5">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-9 w-9"
                      onClick={() => onSelectShiftId(shift.id)}
                      aria-label={`${labels.showDetails}: ${labels.settlementShift(shift.id)}`}
                      title={labels.showDetails}
                    >
                      <Eye size={15} aria-hidden="true" />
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
                      className="w-36"
                    />
                  </div>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

export default SettlementShiftTable;