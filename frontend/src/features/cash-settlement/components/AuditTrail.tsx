import {
  History,
} from "lucide-react";




import { getDailySummaryLabels } from "@/features/daily-summary/labels";
import {
  isShiftCounted,
} from "@/features/daily-summary/settlement";
import type {
  CashSettlementShiftRead,
} from "@/features/daily-summary/types";


import { salonTime } from "@/lib/format/salonTime";


function auditActor(audit?: CashSettlementShiftRead["settlement_audit"]): string {
  return audit?.created_by_name || audit?.created_by_username || "—";
}

export function AuditTrail({
  shift,
  labels,
}: {
  shift: CashSettlementShiftRead;
  labels: ReturnType<typeof getDailySummaryLabels>;
}) {
  const settlement = shift.settlement_audit;
  const approval = shift.approval_audit;
  return (
    <section className="mt-4 rounded-xl border border-line bg-sunken/40 p-3">
      <h3 className="flex items-center gap-2 text-xs font-black text-content">
        <History size={14} aria-hidden="true" />
        {labels.settlementAuditTitle}
      </h3>
      <dl className="mt-3 space-y-3 text-[11px]">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <dt className="font-bold text-content-secondary">{labels.settlementSettledBy}</dt>
            <dd className="mt-0.5 font-black text-content">{auditActor(settlement)}</dd>
          </div>
          <div>
            <dt className="font-bold text-content-secondary">{labels.settlementSettledAt}</dt>
            <dd className="mt-0.5 font-black tabular-nums text-content" dir="ltr">
              {settlement?.created_at ? salonTime(settlement.created_at) : "—"}
            </dd>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <dt className="font-bold text-content-secondary">{labels.settlementApprovedBy}</dt>
            <dd className="mt-0.5 font-black text-content">{auditActor(approval)}</dd>
          </div>
          <div>
            <dt className="font-bold text-content-secondary">{labels.settlementApprovedAt}</dt>
            <dd className="mt-0.5 font-black tabular-nums text-content" dir="ltr">
              {approval?.created_at ? salonTime(approval.created_at) : "—"}
            </dd>
          </div>
        </div>
        {settlement?.note || approval?.note ? (
          <div>
            <dt className="font-bold text-content-secondary">{labels.settlementNotes}</dt>
            <dd className="mt-1 whitespace-pre-wrap break-words leading-relaxed text-content">
              {[settlement?.note, approval?.note].filter(Boolean).join(" · ")}
            </dd>
          </div>
        ) : null}
      </dl>
      {!settlement && isShiftCounted(shift) ? (
        <p className="mt-3 rounded-lg border border-warning-line bg-warning-bg p-2 text-[10px] font-bold leading-relaxed text-warning-content">
          {labels.settlementLegacyAudit}
        </p>
      ) : null}
    </section>
  );
}
