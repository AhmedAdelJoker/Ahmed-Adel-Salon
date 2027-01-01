import { AlertTriangle, CalendarDays, Lock, ShieldCheck } from "lucide-react";

import { Button } from "@/components/ui/button";
import { formatMoneyExact } from "@/lib/core/utils";
import { formatSalonDateTime } from "@/features/cashbox/utils/cashboxHelpers";
import type { CashboxMonthReport } from "@/types/cashbox";

import type { Translator } from "./types";

export function ApprovalPanel({ status, report, official, approving, canApprove, onApprove, t }: { status: string; report: CashboxMonthReport; official: CashboxMonthReport["closure"]; approving: boolean; canApprove: boolean; onApprove: () => void; t: Translator }) {
  if (status === "approved" && official) {
    return (
      <div className="flex flex-col justify-between gap-3 rounded-xl border border-success-line bg-success-bg p-4 text-success-content">
        <div>
          <div className="flex items-center gap-2">
            <span aria-hidden className="flex h-9 w-9 items-center justify-center rounded-xl border border-success-line bg-raised/60"><ShieldCheck size={16} /></span>
            <div className="min-w-0">
              <p className="text-body-sm font-black">{t("cashbox.monthlyApproved")}</p>
              <p className="text-[11px] font-bold text-success-content/85">{t("cashbox.monthlyApprovedHint")}</p>
            </div>
          </div>
          <dl className="mt-4 space-y-2 text-body-xs font-bold">
            <div className="flex justify-between gap-2"><dt className="text-success-content/80">{t("cashbox.monthlyApprovedBy")}</dt><dd className="truncate font-black">{official.approved_by_name || "—"}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-success-content/80">{t("cashbox.monthlyApprovedAt")}</dt><dd className="truncate font-black">{formatSalonDateTime(official.approved_at)}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-success-content/80">{t("cashbox.monthlyRemaining")}</dt><dd className="font-mono tabular-nums font-black" dir="ltr">{formatMoneyExact(official.closing_balance)}</dd></div>
          </dl>
          {official.notes ? <p className="mt-3 line-clamp-3 rounded-lg border border-success-line/60 bg-raised/50 p-2 text-body-xs font-bold text-content-secondary">{official.notes}</p> : null}
        </div>
        {report.has_variance ? (
          <p className="flex items-start gap-1.5 rounded-lg border border-warning-line bg-warning-bg p-2 text-[11px] font-black text-warning-content">
            <AlertTriangle size={11} aria-hidden className="mt-0.5 shrink-0" />
            {t("cashbox.monthlyVarianceShort", { amount: formatMoneyExact(report.variance?.closing_balance ?? 0) })}
          </p>
        ) : <p className="text-[11px] font-bold text-success-content/85">{t("cashbox.monthlyNoVariance")}</p>}
      </div>
    );
  }

  if (status === "ready" || report.can_approve) {
    return (
      <div className="flex flex-col justify-between gap-3 rounded-xl border border-warning-line bg-warning-bg p-4 text-warning-content">
        <div>
          <div className="flex items-center gap-2">
            <span aria-hidden className="flex h-9 w-9 items-center justify-center rounded-xl border border-warning-line bg-raised/60"><Lock size={16} /></span>
            <div>
              <p className="text-body-sm font-black">{t("cashbox.monthlyReady")}</p>
              <p className="text-[11px] font-bold text-warning-content/85">{t("cashbox.monthlyReadyHint")}</p>
            </div>
          </div>
          <div className="mt-4 flex items-end justify-between gap-2 rounded-xl border border-warning-line/60 bg-raised/50 p-2.5">
            <span className="text-[10px] font-black uppercase tracking-[0.12em] text-content-secondary">{t("cashbox.monthlyRemaining")}</span>
            <span className="cb-money min-w-0 break-words text-end font-mono text-title-sm font-bold tabular-nums text-content" dir="ltr">{formatMoneyExact(report.closing_balance)}</span>
          </div>
        </div>
        <Button type="button" variant="success" onClick={onApprove} disabled={approving || !canApprove} title={!canApprove ? t("cashbox.monthlyApproveNoPermission") : undefined} className="h-11 gap-1.5 rounded-xl bg-success-content text-[12px] text-content-inverse disabled:opacity-50">
          <ShieldCheck size={13} aria-hidden /> {t("cashbox.monthlyApprove")}
        </Button>
        {!canApprove ? (
          <p className="text-[11px] font-bold text-warning-content/90">{t("cashbox.monthlyApproveNoPermission")}</p>
        ) : null}
      </div>
    );
  }

  return (
    <div className="flex flex-col justify-between gap-3 rounded-xl border border-line bg-sunken/30 p-4">
      <div>
        <div className="flex items-center gap-2">
          <span aria-hidden className="flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-raised text-content-secondary"><CalendarDays size={16} /></span>
          <div>
            <p className="text-body-sm font-black text-content">{status === "future" ? t("cashbox.monthlyFuture") : t("cashbox.monthlyInProgress")}</p>
            <p className="text-[11px] font-bold text-content-secondary">{status === "future" ? t("cashbox.monthlyFutureHint") : t("cashbox.monthlyInProgressHint")}</p>
          </div>
        </div>
        <div className="mt-4 flex items-end justify-between gap-2 rounded-xl border border-line bg-raised p-2.5">
          <span className="text-[10px] font-black uppercase tracking-[0.12em] text-content-tertiary">{t("cashbox.monthlyRemaining")}</span>
          <span className="font-mono text-title-sm font-bold tabular-nums text-content" dir="ltr">{formatMoneyExact(report.closing_balance)}</span>
        </div>
      </div>
      <p className="text-[11px] font-bold leading-relaxed text-content-tertiary">{t("cashbox.monthlyLockedHint")}</p>
    </div>
  );
}
