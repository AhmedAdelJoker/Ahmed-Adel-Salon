import { useDeferredValue, useEffect, useId, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { toast } from "react-hot-toast";
import {
  AlertTriangle,
  Archive,
  ArrowDownLeft,
  ArrowRightLeft,
  ArrowUpRight,
  BadgeCheck,
  Banknote,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Coins,
  Download,
  Eye,
  FileText,
  History,
  Info,
  Printer,
  RefreshCw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  WalletCards,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState } from "@/components/shared/EmptyState";
import { PageShell } from "@/components/shared/PageShell";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { getTypeLabel, getPaymentLabel } from "@/features/cashbox/utils/cashboxHelpers";
import { DateCommandBar } from "@/features/daily-summary/DateCommandBar";
import { KpiTile } from "@/features/daily-summary/KpiTile";
import { getDailySummaryLabels } from "@/features/daily-summary/labels";
import {
  buildCashSettlementCsv,
  buildSettlementSearchIndex,
  countSettlementApprovals,
  countSettlementStatuses,
  filterSettlementShifts,
  formatSettlementVariance,
  getSettlementApprovalStatus,
  getSettlementStatus,
  isShiftCounted,
  projectedSettlementVariance,
  settlementApprovalLabel,
  settlementApprovalRequiresNote,
  settlementApprovalTone,
  settlementProgress,
  settlementStatusLabel,
  settlementStatusTone,
  sortSettlementShifts,
  type SettlementApprovalStatus,
  type SettlementSort,
  type SettlementStatus,
  type SettlementStatusFilter,
} from "@/features/daily-summary/settlement";
import { printCashSettlement } from "@/features/daily-summary/settlementPrint";
import type {
  CashSettlementArchiveStatus,
  CashSettlementMovement,
  CashSettlementRead,
  CashSettlementShiftRead,
} from "@/features/daily-summary/types";
import {
  calcShiftDurationMinutes,
  downloadCsv,
  formatDurationShort,
  todayKey,
} from "@/features/daily-summary/utils";
import { approveCashSettlement, settleShift, useCashSettlement, useCashSettlementArchive } from "@/hooks/useApi";
import { cn, formatCurrency, getApiErrorMessage, getInitials } from "@/lib/core/utils";
import { getIntlLocale } from "@/lib/format/locale";
import { salonTime } from "@/lib/format/salonTime";

function Money({
  value,
  className,
  exact = false,
}: {
  value: unknown;
  className?: string;
  exact?: boolean;
}) {
  return (
    <span dir="ltr" className={cn("tabular-nums", className)}>
      {exact ? formatSettlementVariance(value) : formatCurrency(value)}
    </span>
  );
}

function StatusBadge({
  status,
  labels,
}: {
  status: SettlementStatus;
  labels: ReturnType<typeof getDailySummaryLabels>;
}) {
  return (
    <Badge variant={settlementStatusTone(status)}>
      {settlementStatusLabel(status, labels)}
    </Badge>
  );
}

function ApprovalBadge({
  status,
  labels,
}: {
  status: SettlementApprovalStatus;
  labels: ReturnType<typeof getDailySummaryLabels>;
}) {
  return (
    <Badge variant={settlementApprovalTone(status)}>
      {status === "approved" ? <BadgeCheck size={12} aria-hidden="true" /> : <Clock3 size={12} aria-hidden="true" />}
      {settlementApprovalLabel(status, labels)}
    </Badge>
  );
}

function auditActor(audit?: CashSettlementShiftRead["settlement_audit"]): string {
  return audit?.created_by_name || audit?.created_by_username || "—";
}

function AuditTrail({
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

function SettlementAction({
  shift,
  labels,
  canSettle,
  canApprove,
  pending,
  onSettle,
  onApprove,
  size = "sm",
  className,
  showPermissionHint = false,
}: {
  shift: CashSettlementShiftRead;
  labels: ReturnType<typeof getDailySummaryLabels>;
  canSettle: boolean;
  canApprove: boolean;
  pending: boolean;
  onSettle: (shift: CashSettlementShiftRead) => void;
  onApprove: (shift: CashSettlementShiftRead) => void;
  size?: "sm" | "default";
  className?: string;
  showPermissionHint?: boolean;
}) {
  const counted = isShiftCounted(shift);
  const approvalStatus = getSettlementApprovalStatus(shift);
  const approved = approvalStatus === "approved";
  const allowed = counted ? canApprove : canSettle;
  const label = counted
    ? approved
      ? labels.settlementApproved
      : labels.settlementApproveButton
    : labels.settlementSettleButton;
  return (
    <div className={cn("space-y-2", className)}>
      <Button
        type="button"
        variant={counted && !approved ? "secondary" : approved ? "outline" : "primary"}
        size={size}
        className={cn("w-full", size === "sm" && "min-h-9 px-3 text-[10px]")}
        disabled={approved || !allowed || pending}
        loading={pending}
        title={!allowed ? labels.settlementPermissionDenied : undefined}
        onClick={() => (counted ? onApprove(shift) : onSettle(shift))}
      >
        {approved ? (
          <Check size={15} aria-hidden="true" />
        ) : counted ? (
          <BadgeCheck size={15} aria-hidden="true" />
        ) : (
          <ShieldCheck size={15} aria-hidden="true" />
        )}
        {label}
        {!allowed ? <span className="sr-only">{labels.settlementPermissionDenied}</span> : null}
      </Button>
      {showPermissionHint && !allowed ? (
        <p className="text-[10px] font-bold leading-relaxed text-content-secondary">
          {labels.settlementPermissionDenied}
        </p>
      ) : null}
    </div>
  );
}

function ShiftIdentity({
  shift,
  labels,
}: {
  shift: CashSettlementShiftRead;
  labels: ReturnType<typeof getDailySummaryLabels>;
}) {
  const name = shift.user?.full_name || shift.user?.username || "—";
  return (
    <div className="flex min-w-0 items-center gap-3">
      <span
        aria-hidden="true"
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-accent/15 bg-accent/10 text-xs font-black text-content-accent"
      >
        {getInitials(name)}
      </span>
      <div className="min-w-0">
        <p className="truncate text-sm font-bold text-content">{name}</p>
        <p className="mt-0.5 text-[10px] font-bold tabular-nums text-content-secondary">
          {labels.settlementShift(shift.id)}
        </p>
      </div>
    </div>
  );
}

function DetailMetric({
  label,
  value,
}: {
  label: string;
  value: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-line bg-sunken/60 p-3">
      <p className="text-[10px] font-bold text-content-secondary">{label}</p>
      <p className="mt-1 text-sm font-black text-content">{value}</p>
    </div>
  );
}

const MOVEMENT_PAGE_SIZE = 50;

function MovementList({
  shiftId,
  movements,
  labels,
  typeLabel,
  paymentLabel,
}: {
  shiftId: number;
  movements: CashSettlementMovement[];
  labels: ReturnType<typeof getDailySummaryLabels>;
  typeLabel: (type: string) => string;
  paymentLabel: (method?: string | null) => string;
}) {
  const [visibleCount, setVisibleCount] = useState(MOVEMENT_PAGE_SIZE);

  useEffect(() => {
    setVisibleCount(MOVEMENT_PAGE_SIZE);
  }, [shiftId]);

  if (movements.length === 0) {
    return (
      <EmptyState
        variant="inline"
        icon={ArrowRightLeft}
        title={labels.settlementNoMovements}
      />
    );
  }

  const visibleMovements = movements.slice(0, visibleCount);
  const remaining = movements.length - visibleMovements.length;

  return (
    <div>
      <ol className="space-y-2.5">
        {visibleMovements.map((movement, index) => {
          const isIn = movement.direction === "in";
          const reference =
            movement.reference_no ||
            (movement.reference_type
              ? `${movement.reference_type}${movement.reference_id != null ? ` #${movement.reference_id}` : ""}`
              : "");
          return (
            <li
              key={`${movement.transaction_date || "movement"}-${movement.reference_no || index}-${index}`}
              className="rounded-xl border border-line bg-sunken/50 p-3"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    aria-hidden="true"
                    className={cn(
                      "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border",
                      isIn
                        ? "border-success-line bg-success-bg text-success-content"
                        : "border-danger-line bg-danger-bg text-danger-content",
                    )}
                  >
                    {isIn ? <ArrowDownLeft size={15} /> : <ArrowUpRight size={15} />}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-xs font-black text-content">
                      {typeLabel(movement.type)}
                    </p>
                    <p className="mt-0.5 text-[10px] font-bold tabular-nums text-content-secondary">
                      {salonTime(movement.transaction_date)} · {paymentLabel(movement.payment_method)}
                    </p>
                  </div>
                </div>
                <div className="shrink-0 text-end">
                  <Money
                    value={movement.amount}
                    className={cn(
                      "block text-sm font-black",
                      isIn ? "text-success-content" : "text-danger-content",
                    )}
                  />
                  <span className="text-[9px] font-bold text-content-secondary">
                    {isIn ? labels.settlementMoveIn : labels.settlementMoveOut}
                  </span>
                </div>
              </div>
              {reference ? (
                <p className="mt-2 break-words text-[10px] font-bold text-content-secondary">
                  {labels.settlementReference}: <span dir="auto">{reference}</span>
                </p>
              ) : null}
              {movement.notes ? (
                <p className="mt-1 whitespace-pre-wrap break-words text-[11px] leading-relaxed text-content-secondary">
                  {movement.notes}
                </p>
              ) : null}
            </li>
          );
        })}
      </ol>
      {remaining > 0 ? (
        <Button
          variant="outline"
          size="sm"
          className="mt-3 w-full"
          onClick={() => setVisibleCount((count) => count + MOVEMENT_PAGE_SIZE)}
        >
          {labels.settlementShowMoreMovements(remaining)}
        </Button>
      ) : (
        <p className="mt-3 text-center text-[10px] font-bold text-content-secondary">
          {labels.settlementAllMovementsShown}
        </p>
      )}
    </div>
  );
}

function ShiftDetails({
  shift,
  labels,
  typeLabel,
  paymentLabel,
  canSettle,
  canApprove,
  actionPending,
  onSettle,
  onApprove,
  onClose,
  mobile = false,
}: {
  shift: CashSettlementShiftRead;
  labels: ReturnType<typeof getDailySummaryLabels>;
  typeLabel: (type: string) => string;
  paymentLabel: (method?: string | null) => string;
  canSettle: boolean;
  canApprove: boolean;
  actionPending: boolean;
  onSettle: (shift: CashSettlementShiftRead) => void;
  onApprove: (shift: CashSettlementShiftRead) => void;
  onClose?: () => void;
  mobile?: boolean;
}) {
  const status = getSettlementStatus(shift);
  const counted = isShiftCounted(shift);
  const duration = calcShiftDurationMinutes(shift.opened_at, shift.closed_at);

  return (
    <section
      aria-label={`${labels.settlementDetailsTitle} — ${labels.settlementShift(shift.id)}`}
      tabIndex={mobile ? undefined : 0}
      className={cn(
        "rounded-2xl border border-line bg-raised shadow-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent",
        mobile ? "p-4" : "sticky top-24 max-h-[calc(100vh-7rem)] overflow-y-auto p-4",
      )}
    >
      <div className="flex items-start justify-between gap-3 border-b border-line pb-4">
        <ShiftIdentity shift={shift} labels={labels} />
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
          <StatusBadge status={status} labels={labels} />
          <ApprovalBadge status={getSettlementApprovalStatus(shift)} labels={labels} />
          {onClose ? (
            <Button
              variant="ghost"
              size="icon"
              className="h-9 w-9"
              onClick={onClose}
              aria-label={labels.settlementCloseDetails}
              title={labels.settlementCloseDetails}
            >
              <X size={16} aria-hidden="true" />
            </Button>
          ) : null}
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2.5">
        <DetailMetric
          label={labels.settlementExpected}
          value={<Money value={shift.expected_closing_cash} />}
        />
        <DetailMetric
          label={labels.settlementActual}
          value={shift.actual_closing_cash == null ? "—" : <Money value={shift.actual_closing_cash} />}
        />
        <DetailMetric
          label={labels.settlementVariance}
          value={
            shift.variance == null ? (
              "—"
            ) : (
              <Money
                value={shift.variance} exact
                className={cn(
                  status === "shortage" && "text-danger-content",
                  status === "overage" && "text-warning-content",
                )}
              />
            )
          }
        />
        <DetailMetric
          label={labels.settlementDuration}
          value={
            duration == null
              ? "—"
              : formatDurationShort(duration, labels.hoursAbbr, labels.minutesAbbr)
          }
        />
      </div>

      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 rounded-xl border border-line p-3 text-xs">
        <div>
          <dt className="text-content-secondary">{labels.openingCash}</dt>
          <dd className="mt-0.5 font-black"><Money value={shift.opening_cash} /></dd>
        </div>
        <div>
          <dt className="text-content-secondary">{labels.settlementSales}</dt>
          <dd className="mt-0.5 font-black"><Money value={shift.total_sales} /></dd>
        </div>
        <div>
          <dt className="text-content-secondary">{labels.settlementInvoices}</dt>
          <dd className="mt-0.5 font-black tabular-nums">{shift.invoice_count}</dd>
        </div>
        <div>
          <dt className="text-content-secondary">{labels.discountTotal}</dt>
          <dd className="mt-0.5 font-black"><Money value={shift.discount_total} /></dd>
        </div>
        <div>
          <dt className="text-content-secondary">{labels.settlementOpened}</dt>
          <dd className="mt-0.5 font-black tabular-nums" dir="ltr">{salonTime(shift.opened_at)}</dd>
        </div>
        <div>
          <dt className="text-content-secondary">{labels.settlementClosed}</dt>
          <dd className="mt-0.5 font-black tabular-nums" dir="ltr">{salonTime(shift.closed_at)}</dd>
        </div>
      </dl>

      <AuditTrail shift={shift} labels={labels} />

      <div className="mt-3 grid grid-cols-3 gap-2 rounded-xl border border-line bg-sunken/60 p-3 text-center">
        <div>
          <p className="text-[9px] font-bold text-content-secondary">{labels.settlementCashIn}</p>
          <Money value={shift.cash_in_total} className="mt-1 block text-xs font-black text-success-content" />
        </div>
        <div>
          <p className="text-[9px] font-bold text-content-secondary">{labels.settlementCashOut}</p>
          <Money value={shift.cash_out_total} className="mt-1 block text-xs font-black text-danger-content" />
        </div>
        <div>
          <p className="text-[9px] font-bold text-content-secondary">{labels.settlementNetFlow}</p>
          <Money value={shift.net_cash_flow} className="mt-1 block text-xs font-black" />
        </div>
      </div>

      {shift.denominations && shift.denominations.length > 0 ? (
        <div className="mt-3 rounded-xl border border-line p-3">
          <p className="flex items-center gap-1.5 text-[10px] font-black text-content-secondary">
            <Coins size={12} aria-hidden />
            {labels.settlementDenominationsTitle}
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {shift.denominations.map((row) => (
              <span
                key={String(row.denomination)}
                className="inline-flex items-center gap-1 rounded-lg border border-line bg-sunken/40 px-2 py-1 text-[10px] font-bold"
              >
                <span dir="ltr">{formatCurrency(row.denomination)} × {row.count}</span>
                <span className="text-content-tertiary">=</span>
                <Money value={row.total} />
              </span>
            ))}
          </div>
        </div>
      ) : null}

      <div className="mt-5 flex items-end justify-between gap-3">
        <div>
          <h3 className="text-sm font-black text-content">{labels.settlementMovements}</h3>
          <p className="mt-0.5 text-[10px] font-bold text-content-secondary">
            {labels.settlementMovementsHint}
          </p>
        </div>
        <Badge variant="secondary">{shift.movements.length}</Badge>
      </div>
      <div className="mt-3">
        <MovementList
          shiftId={shift.id}
          movements={shift.movements}
          labels={labels}
          typeLabel={typeLabel}
          paymentLabel={paymentLabel}
        />
      </div>

      <div className="mt-4 border-t border-line pt-4">
        <SettlementAction
          shift={shift}
          labels={labels}
          canSettle={canSettle}
          canApprove={canApprove}
          pending={actionPending}
          onSettle={onSettle}
          onApprove={onApprove}
          size="default"
          showPermissionHint
        />
        {counted ? (
          <p className="mt-2 text-[10px] font-bold leading-relaxed text-content-secondary">
            {getSettlementApprovalStatus(shift) === "pending"
              ? labels.settlementApprovalHint
              : labels.settlementRecordedHint}
          </p>
        ) : null}
      </div>
    </section>
  );
}

function SettlementDialog({
  shift,
  labels,
  pending,
  onClose,
  onSubmit,
}: {
  shift: CashSettlementShiftRead;
  labels: ReturnType<typeof getDailySummaryLabels>;
  pending: boolean;
  onClose: () => void;
  onSubmit: (countedCash: number, note: string, denominationsJson?: string) => Promise<void>;
}) {
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [denominations, setDenominations] = useState<Record<string, number>>({});
  const [error, setError] = useState("");
  const amountId = useId();
  const noteId = useId();
  const variance = projectedSettlementVariance(shift.expected_closing_cash, amount);
  const denominationsTotal = SETTLEMENT_DENOMINATIONS.reduce(
    (sum, denomination) => sum + denomination * (denominations[String(denomination)] ?? 0),
    0,
  );
  const hasDenominations = Object.keys(denominations).length > 0;
  const denominationsMismatch =
    hasDenominations && Math.abs(denominationsTotal - Number(amount || 0)) > 0.01;
  const varianceStatus: SettlementStatus | null =
    variance == null
      ? null
      : variance > 0.01 + 1e-9
        ? "shortage"
        : variance < -0.01 - 1e-9
          ? "overage"
          : "settled";

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const counted = Number(amount);
    if (!amount.trim() || !Number.isFinite(counted) || counted < 0) {
      setError(labels.settlementInvalidAmount);
      return;
    }
    setError("");
    try {
      await onSubmit(
        counted,
        note.trim(),
        hasDenominations ? JSON.stringify(denominations) : undefined,
      );
    } catch (submitError) {
      setError(getApiErrorMessage(submitError, labels.settlementSaveError));
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) onClose();
      }}
    >
      <DialogContent className="max-h-[92vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{labels.settlementSettleButton}</DialogTitle>
          <DialogDescription>
            {labels.settlementShift(shift.id)} · {shift.user?.full_name || shift.user?.username || "—"}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-4">
          <div className="grid grid-cols-2 gap-3 rounded-2xl border border-line bg-sunken/60 p-4">
            <div>
              <p className="text-[10px] font-bold text-content-secondary">{labels.settlementExpected}</p>
              <Money value={shift.expected_closing_cash} className="mt-1 block text-lg font-black" />
            </div>
            <div>
              <p className="text-[10px] font-bold text-content-secondary">{labels.settlementStatus}</p>
              <div className="mt-1"><StatusBadge status={getSettlementStatus(shift)} labels={labels} /></div>
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor={amountId}>{labels.settlementCountedCash}</Label>
            <Input
              id={amountId}
              autoFocus
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              value={amount}
              onChange={(event) => {
                setAmount(event.target.value);
                setError("");
              }}
              placeholder="0.00"
              aria-invalid={Boolean(error)}
              aria-describedby={error ? `${amountId}-error` : undefined}
              disabled={pending}
              className="h-12 text-lg tabular-nums"
              dir="ltr"
            />
            <p className="text-[10px] font-bold leading-relaxed text-content-secondary">
              {labels.settlementCountedHint}
            </p>
          </div>

          <DenominationCounter
            counts={denominations}
            labels={labels}
            onChange={(next) => {
              setDenominations(next);
              const total = SETTLEMENT_DENOMINATIONS.reduce(
                (sum, denomination) => sum + denomination * (next[String(denomination)] ?? 0),
                0,
              );
              if (Object.keys(next).length > 0) setAmount(total.toFixed(2));
              setError("");
            }}
          />
          {denominationsMismatch ? (
            <p className="flex items-center gap-1.5 text-[10px] font-bold text-warning-content">
              <AlertTriangle size={12} aria-hidden />
              {labels.settlementDenominationsMismatch}
            </p>
          ) : null}

          {variance != null && varianceStatus ? (
            <div
              role="status"
              className={cn(
                "rounded-xl border p-3",
                varianceStatus === "shortage" && "border-danger-line bg-danger-bg",
                varianceStatus === "overage" && "border-warning-line bg-warning-bg",
                varianceStatus === "settled" && "border-success-line bg-success-bg",
              )}
            >
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-black text-content">{labels.settlementPreviewVariance}</span>
                <Money
                  value={variance} exact
                  className={cn(
                    "text-sm font-black",
                    varianceStatus === "shortage" && "text-danger-content",
                    varianceStatus === "overage" && "text-warning-content",
                    varianceStatus === "settled" && "text-success-content",
                  )}
                />
              </div>
              <p className="mt-1 text-[10px] font-bold text-content-secondary">
                {settlementStatusLabel(varianceStatus, labels)} · {labels.settlementVarianceRule}
              </p>
            </div>
          ) : (
            <p className="flex items-start gap-2 rounded-xl border border-line bg-sunken/60 p-3 text-[10px] font-bold leading-relaxed text-content-secondary">
              <Info size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
              {labels.settlementVarianceRule}
            </p>
          )}

          <div className="space-y-2">
            <Label htmlFor={noteId}>{labels.settlementNote}</Label>
            <Textarea
              id={noteId}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              maxLength={1000}
              disabled={pending}
              placeholder={labels.settlementNote}
            />
          </div>

          {error ? (
            <p id={`${amountId}-error`} role="alert" className="text-xs font-bold text-danger-content">
              {error}
            </p>
          ) : null}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
              {labels.settlementCancel}
            </Button>
            <Button type="submit" loading={pending} disabled={pending}>
              {pending ? labels.settlementSaving : labels.settlementConfirm}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ApprovalDialog({
  shift,
  labels,
  pending,
  onClose,
  onSubmit,
}: {
  shift: CashSettlementShiftRead;
  labels: ReturnType<typeof getDailySummaryLabels>;
  pending: boolean;
  onClose: () => void;
  onSubmit: (note: string) => Promise<void>;
}) {
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const noteId = useId();
  const hintId = useId();
  const requiresNote = settlementApprovalRequiresNote(shift);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (requiresNote && !note.trim()) {
      setError(labels.settlementApprovalRequiredNote);
      return;
    }
    setError("");
    try {
      await onSubmit(note.trim());
    } catch (submitError) {
      setError(getApiErrorMessage(submitError, labels.settlementApprovalSaveError));
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) onClose();
      }}
    >
      <DialogContent className="max-h-[92vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{labels.settlementApproveTitle}</DialogTitle>
          <DialogDescription>
            {labels.settlementShift(shift.id)} · {shift.user?.full_name || shift.user?.username || "—"}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-4">
          <div className="grid grid-cols-3 gap-2 rounded-2xl border border-line bg-sunken/60 p-4">
            <DetailMetric label={labels.settlementExpected} value={<Money value={shift.expected_closing_cash} />} />
            <DetailMetric label={labels.settlementActual} value={<Money value={shift.actual_closing_cash} />} />
            <DetailMetric
              label={labels.settlementVariance}
              value={
                <span title={String(shift.variance)}>
                  <Money
                    value={shift.variance} exact
                    className={cn(
                      getSettlementStatus(shift) === "shortage" && "text-danger-content",
                      getSettlementStatus(shift) === "overage" && "text-warning-content",
                    )}
                  />
                </span>
              }
            />
          </div>

          <div className="flex items-center justify-between gap-3 rounded-xl border border-line p-3">
            <span className="text-xs font-black text-content">{labels.settlementApproval}</span>
            <ApprovalBadge status={getSettlementApprovalStatus(shift)} labels={labels} />
          </div>

          <div className="space-y-2">
            <Label htmlFor={noteId}>{labels.settlementApprovalNote}</Label>
            <Textarea
              id={noteId}
              autoFocus
              value={note}
              onChange={(event) => {
                setNote(event.target.value);
                setError("");
              }}
              maxLength={1000}
              disabled={pending}
              required={requiresNote}
              aria-required={requiresNote}
              aria-invalid={Boolean(error)}
              aria-describedby={`${hintId}${error ? ` ${noteId}-error` : ""}`}
              placeholder={labels.settlementApprovalNoteRequired}
            />
            <p
              id={hintId}
              className={cn(
                "text-[10px] font-bold leading-relaxed",
                requiresNote ? "text-warning-content" : "text-content-secondary",
              )}
            >
              {requiresNote ? labels.settlementApprovalNoteRequired : labels.settlementApprovalHint}
            </p>
          </div>

          <p className="flex items-start gap-2 rounded-xl border border-info-line bg-info-bg p-3 text-[10px] font-bold leading-relaxed text-content-secondary">
            <Info size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
            {labels.settlementApprovalHint}
          </p>

          {error ? (
            <p id={`${noteId}-error`} role="alert" className="text-xs font-bold text-danger-content">
              {error}
            </p>
          ) : null}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
              {labels.settlementCancel}
            </Button>
            <Button type="submit" loading={pending} disabled={pending}>
              {pending ? labels.settlementApproving : labels.settlementApproveButton}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const SETTLEMENT_DENOMINATIONS = [200, 100, 50, 20, 10, 5, 1, 0.5, 0.25];

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function monthBounds(monthKey: string): { start: string; end: string } {
  const [year, month] = monthKey.split("-").map(Number);
  const lastDay = new Date(year, month, 0).getDate();
  return { start: `${monthKey}-01`, end: `${monthKey}-${pad2(lastDay)}` };
}

function shiftMonthKey(monthKey: string, delta: number): string {
  const [year, month] = monthKey.split("-").map(Number);
  const next = new Date(year, month - 1 + delta, 1);
  return `${next.getFullYear()}-${pad2(next.getMonth() + 1)}`;
}

function archiveStatusLabel(
  status: CashSettlementArchiveStatus,
  labels: ReturnType<typeof getDailySummaryLabels>,
): string {
  if (status === "approved") return labels.settlementApproved;
  if (status === "pending_approval") return labels.settlementArchivePendingApproval;
  if (status === "shortage") return labels.settlementShortage;
  if (status === "overage") return labels.settlementOverage;
  if (status === "partial") return labels.settlementArchivePartial;
  if (status === "unsettled") return labels.settlementArchiveUnsettled;
  return labels.settlementArchiveNoShifts;
}

function ArchiveStatusBadge({
  status,
  labels,
}: {
  status: CashSettlementArchiveStatus;
  labels: ReturnType<typeof getDailySummaryLabels>;
}) {
  const variant =
    status === "approved"
      ? "success"
      : status === "shortage"
        ? "danger"
        : status === "overage" || status === "pending_approval"
          ? "warning"
          : status === "partial"
            ? "info"
            : "outline";
  return (
    <Badge variant={variant} className="rounded-full px-2 py-0.5 text-[9px] font-black">
      {archiveStatusLabel(status, labels)}
    </Badge>
  );
}

function DayArchive({
  month,
  onMonthChange,
  onOpenDay,
  labels,
  locale,
  today,
}: {
  month: string;
  onMonthChange: (month: string) => void;
  onOpenDay: (date: string) => void;
  labels: ReturnType<typeof getDailySummaryLabels>;
  locale: string;
  today: string;
}) {
  const range = useMemo(() => monthBounds(month), [month]);
  const { data, isLoading, isError, isFetching, refetch } = useCashSettlementArchive(
    range.start,
    range.end,
  );
  const days = useMemo(() => [...(data?.days ?? [])].reverse(), [data]);
  const activeDays = days.filter((day) => day.shift_count > 0);
  const totals = activeDays.reduce(
    (acc, day) => ({
      expected: acc.expected + Number(day.expected_total || 0),
      actual: acc.actual + Number(day.actual_total || 0),
      variance: acc.variance + Number(day.variance_total || 0),
    }),
    { expected: 0, actual: 0, variance: 0 },
  );
  const [year, monthNumber] = month.split("-").map(Number);
  const monthLabel = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" }).format(
    new Date(year, monthNumber - 1, 1),
  );
  const weekStart = isRtlChevron(locale) ? 6 : 0;
  const leadingBlanks = (new Date(year, monthNumber - 1, 1).getDay() - weekStart + 7) % 7;
  const weekdayLabels = useMemo(
    () =>
      Array.from({ length: 7 }, (_, index) =>
        new Intl.DateTimeFormat(locale, { weekday: "short" }).format(
          new Date(2024, 0, 7 + ((weekStart + index) % 7)),
        ),
      ),
    [locale, weekStart],
  );
  const OlderIcon = isRtlChevron(locale) ? ChevronRight : ChevronLeft;
  const NewerIcon = isRtlChevron(locale) ? ChevronLeft : ChevronRight;

  return (
    <section aria-label={labels.settlementArchiveView} className="space-y-4">
      <div className="rounded-2xl border border-line bg-raised p-4 shadow-soft">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.16em] text-content-accent">
              <Archive size={13} aria-hidden />
              {labels.settlementArchiveView}
            </p>
            <h2 className="mt-1 font-display text-xl font-black text-content">{monthLabel}</h2>
            <p className="mt-1 text-[11px] font-bold text-content-secondary">
              {labels.settlementArchiveRange(range.start, range.end)} · {labels.settlementArchiveHint}
            </p>
          </div>
          <div className="flex items-center gap-1 rounded-xl border border-line bg-sunken/40 p-1">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-9 w-9 rounded-lg"
              onClick={() => onMonthChange(shiftMonthKey(month, -1))}
              aria-label={labels.prevDay}
            >
              <OlderIcon size={16} aria-hidden />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-9 rounded-lg px-2 text-[11px] font-black"
              onClick={() => onMonthChange(today.slice(0, 7))}
            >
              {labels.today}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-9 w-9 rounded-lg"
              onClick={() => onMonthChange(shiftMonthKey(month, 1))}
              aria-label={labels.nextDay}
            >
              <NewerIcon size={16} aria-hidden />
            </Button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <ArchiveMini
            label={labels.settlementArchiveDays(activeDays.length)}
            value={labels.settlementArchiveShifts(activeDays.reduce((sum, day) => sum + day.shift_count, 0))}
          />
          <ArchiveMini label={labels.settlementExpected} value={formatCurrency(totals.expected)} />
          <ArchiveMini label={labels.settlementActual} value={formatCurrency(totals.actual)} />
          <ArchiveMini
            label={labels.settlementVariance}
            value={formatSettlementVariance(totals.variance)}
            tone={totals.variance > 0.01 ? "danger" : totals.variance < -0.01 ? "warning" : "success"}
          />
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-line bg-raised shadow-soft">
        {isLoading ? (
          <div className="grid grid-cols-7 gap-1 p-4" role="status" aria-busy="true">
            {Array.from({ length: 35 }, (_, index) => (
              <div key={index} className="h-20 animate-pulse rounded-lg bg-sunken" />
            ))}
          </div>
        ) : isError ? (
          <div className="flex flex-col items-center gap-3 p-6 text-center" role="alert">
            <p className="text-sm font-bold text-danger-content">{labels.settlementArchiveLoadError}</p>
            <Button variant="outline" size="sm" onClick={() => void refetch()}>
              <RefreshCw size={14} aria-hidden />
              {labels.retry}
            </Button>
          </div>
        ) : (
          <div className="p-3 sm:p-4" aria-busy={isFetching || undefined}>
            <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-black text-content-tertiary">
              {weekdayLabels.map((label) => <span key={label} className="py-1">{label}</span>)}
            </div>
            <div className="mt-1 grid grid-cols-7 gap-1">
              {Array.from({ length: leadingBlanks }, (_, index) => (
                <span key={`blank-${index}`} aria-hidden />
              ))}
              {days.map((day) => {
                const dayNumber = Number(day.date.slice(-2));
                const future = day.date > today;
                const disabled = day.shift_count === 0 || future;
                return (
                  <button
                    key={day.date}
                    type="button"
                    disabled={disabled}
                    onClick={() => onOpenDay(day.date)}
                    aria-label={`${day.date} · ${archiveStatusLabel(day.status, labels)}`}
                    className={[
                      "group flex min-h-24 flex-col items-start gap-1 rounded-xl border p-2 text-start transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                      disabled
                        ? "cursor-default border-line/60 bg-sunken/10 text-content-disabled"
                        : "border-line bg-raised text-content hover:border-accent/40 hover:bg-accent/5",
                    ].join(" ")}
                  >
                    <span className="flex w-full items-center justify-between gap-1">
                      <span className="font-display text-sm font-black tabular-nums">{dayNumber}</span>
                      {day.shift_count > 0 ? (
                        <span
                          aria-hidden
                          className={[
                            "h-2 w-2 rounded-full",
                            day.status === "approved"
                              ? "bg-success"
                              : day.status === "shortage"
                                ? "bg-danger"
                                : day.status === "overage" || day.status === "pending_approval"
                                  ? "bg-warning"
                                  : "bg-content-tertiary",
                          ].join(" ")}
                        />
                      ) : null}
                    </span>
                    {day.shift_count > 0 ? (
                      <>
                        <span className="text-[9px] font-bold leading-tight text-content-secondary">
                          {labels.settlementArchiveShifts(day.shift_count)}
                        </span>
                        <span className="text-[9px] font-bold leading-tight text-content-tertiary">
                          {labels.settlementArchiveCounted(day.counted_count)}
                        </span>
                        <ArchiveStatusBadge status={day.status} labels={labels} />
                      </>
                    ) : (
                      <span className="mt-auto text-[9px] font-bold text-content-tertiary">
                        {labels.settlementArchiveNoShifts}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            {activeDays.length === 0 ? (
              <p className="py-6 text-center text-sm font-bold text-content-secondary">
                {labels.settlementArchiveEmpty}
              </p>
            ) : null}
          </div>
        )}
      </div>
    </section>
  );
}

function isRtlChevron(locale: string): boolean {
  return locale.toLowerCase().startsWith("ar");
}

function ArchiveMini({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "success" | "danger" | "warning";
}) {
  return (
    <div className="min-w-0 rounded-xl border border-line bg-sunken/40 p-2.5">
      <p className="truncate text-[9px] font-black uppercase tracking-[0.1em] text-content-tertiary">{label}</p>
      <p
        className={[
          "mt-1 min-w-0 break-words font-mono text-sm font-black tabular-nums",
          tone === "danger" ? "text-danger-content" : tone === "warning" ? "text-warning-content" : tone === "success" ? "text-success-content" : "text-content",
        ].join(" ")}
        dir="ltr"
      >
        {value}
      </p>
    </div>
  );
}

function DenominationCounter({
  counts,
  onChange,
  labels,
}: {
  counts: Record<string, number>;
  onChange: (counts: Record<string, number>) => void;
  labels: ReturnType<typeof getDailySummaryLabels>;
}) {
  const total = SETTLEMENT_DENOMINATIONS.reduce(
    (sum, denomination) => sum + denomination * (counts[String(denomination)] ?? 0),
    0,
  );
  return (
    <div className="rounded-2xl border border-line bg-sunken/40 p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-xs font-black text-content">
          <Coins size={14} aria-hidden />
          {labels.settlementDenominationsTitle}
        </p>
        {total > 0 ? (
          <button
            type="button"
            onClick={() => onChange({})}
            className="text-[10px] font-black text-danger-content hover:underline"
          >
            {labels.settlementDenominationsClear}
          </button>
        ) : null}
      </div>
      <p className="mt-1 text-[10px] font-bold leading-relaxed text-content-secondary">
        {labels.settlementDenominationsHint}
      </p>
      <div className="mt-2.5 grid grid-cols-3 gap-2">
        {SETTLEMENT_DENOMINATIONS.map((denomination) => {
          const key = String(denomination);
          return (
            <label key={key} className="min-w-0 rounded-lg border border-line bg-raised p-1.5">
              <span className="block truncate text-[9px] font-black text-content-secondary" dir="ltr">
                {formatCurrency(denomination)}
              </span>
              <input
                type="number"
                min={0}
                step={1}
                inputMode="numeric"
                value={counts[key] ?? ""}
                onChange={(event) => {
                  const next = { ...counts };
                  const count = Math.max(0, Math.floor(Number(event.target.value) || 0));
                  if (count === 0) delete next[key];
                  else next[key] = count;
                  onChange(next);
                }}
                placeholder="0"
                aria-label={`${formatCurrency(denomination)} · ${labels.settlementDenominationCount}`}
                className="mt-0.5 h-8 w-full rounded-md border border-line bg-sunken/60 px-1.5 text-center font-mono text-xs font-bold tabular-nums text-content outline-none focus-visible:ring-2 focus-visible:ring-accent"
              />
            </label>
          );
        })}
      </div>
      <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-line pt-2">
        <span className="text-[10px] font-black text-content-secondary">{labels.settlementDenominationsTotal}</span>
        <Money value={total} className="text-sm font-black text-content-accent" />
      </div>
    </div>
  );
}

function SettlementSkeleton({ title }: { title: string }) {
  return (
    <PageShell aria-busy="true" aria-label={title}>
      <div className="h-16 w-2/3 animate-pulse rounded-2xl bg-sunken" />
      <div className="h-20 animate-pulse rounded-2xl bg-sunken" />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="h-32 animate-pulse rounded-2xl bg-sunken" />
        ))}
      </div>
      <div className="h-96 animate-pulse rounded-2xl bg-sunken" />
      <span className="sr-only">{title}</span>
    </PageShell>
  );
}

export function CashboxSettlement() {
  const { t, i18n } = useTranslation("owner");
  const language = i18n.resolvedLanguage || i18n.language || "ar";
  const isAr = language.toLowerCase().startsWith("ar");
  const locale = getIntlLocale(language);
  const labels = getDailySummaryLabels(isAr, t);
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [date, setDate] = useState(() => {
    const requested = searchParams.get("date");
    return requested && /^\d{4}-\d{2}-\d{2}$/.test(requested) ? requested : todayKey();
  });
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [status, setStatus] = useState<SettlementStatusFilter>("all");
  const [sort, setSort] = useState<SettlementSort>("latest");
  const [selectedShiftId, setSelectedShiftId] = useState<number | null>(null);
  const [settleShiftId, setSettleShiftId] = useState<number | null>(null);
  const [approvalShiftId, setApprovalShiftId] = useState<number | null>(null);
  const [view, setView] = useState<"day" | "archive">("day");
  const [archiveMonth, setArchiveMonth] = useState(() => date.slice(0, 7));

  const { data, isLoading, isFetching, isError, refetch } = useCashSettlement(date);
  const report: CashSettlementRead | undefined = data;
  const isCurrentReport = report?.date === date;
  const actionsEnabled = isCurrentReport && !isFetching && !isError;
  const shifts = useMemo(() => report?.shifts || [], [report]);
  const searchIndex = useMemo(() => buildSettlementSearchIndex(shifts), [shifts]);
  const counts = useMemo(() => countSettlementStatuses(shifts), [shifts]);
  const approvalCounts = useMemo(() => countSettlementApprovals(shifts), [shifts]);
  const progress = useMemo(() => settlementProgress(shifts), [shifts]);
  const visibleShifts = useMemo(
    () =>
      sortSettlementShifts(
        filterSettlementShifts(shifts, deferredQuery, status, searchIndex),
        sort,
      ),
    [shifts, deferredQuery, status, sort, searchIndex],
  );
  const selectedShift =
    visibleShifts.find((shift) => shift.id === selectedShiftId) || visibleShifts[0] || null;
  const mobileShift = visibleShifts.find((shift) => shift.id === selectedShiftId) || null;
  const settlementShift = shifts.find((shift) => shift.id === settleShiftId) || null;
  const approvalShift = shifts.find((shift) => shift.id === approvalShiftId) || null;
  const summary = report?.summary;
  const totalVariance = Number(summary?.total_variance || 0);
  const aggregateStatus: SettlementStatus =
    shifts.length === 0
      ? "unsettled"
      : totalVariance > 0.01 + 1e-9
        ? "shortage"
        : totalVariance < -0.01 - 1e-9
          ? "overage"
          : "settled";
  const hasFilters = Boolean(query.trim()) || status !== "all";

  const typeLabel = (type: string) =>
    type === "settlement_correction" ? t("cashbox.typeCorrection") : getTypeLabel(type, t);
  const paymentLabel = (method?: string | null) => getPaymentLabel(method, t);

  useEffect(() => {
    const next = new URLSearchParams(window.location.search);
    next.set("date", date);
    setSearchParams(next, { replace: true });
  }, [date, setSearchParams]);

  const changeDate = (next: string) => {
    if (!next || next === date) return;
    setDate(next);
    setQuery("");
    setStatus("all");
    setSelectedShiftId(null);
    setSettleShiftId(null);
    setApprovalShiftId(null);
  };

  const openArchiveDay = (next: string) => {
    setView("day");
    if (next !== date) changeDate(next);
  };

  const openSettlement = (shift: CashSettlementShiftRead) => {
    if (!actionsEnabled) {
      toast.error(labels.archiveLoading);
      return;
    }
    if (isShiftCounted(shift)) {
      toast.error(labels.settlementAlreadyCounted);
      return;
    }
    if (!report?.can_settle) {
      toast.error(labels.settlementPermissionDenied);
      return;
    }
    setSettleShiftId(shift.id);
  };

  const openApproval = (shift: CashSettlementShiftRead) => {
    if (!actionsEnabled) {
      toast.error(labels.archiveLoading);
      return;
    }
    if (getSettlementApprovalStatus(shift) === "approved") {
      toast.error(labels.settlementAlreadyApproved);
      return;
    }
    if (!report?.can_approve) {
      toast.error(labels.settlementPermissionDenied);
      return;
    }
    setApprovalShiftId(shift.id);
  };

  const settlementMutation = useMutation({
    mutationFn: ({ id, countedCash, note, denominationsJson }: { id: number; countedCash: number; note: string; denominationsJson?: string }) =>
      settleShift(id, {
        counted_cash: countedCash,
        settlement_note: note || undefined,
        denominations_json: denominationsJson,
      }),
    onSuccess: () => {
      toast.success(labels.settlementSaved);
      setSettleShiftId(null);
      void queryClient.invalidateQueries({ queryKey: ["reports", "daily-summary"] });
    },
    onError: (error) => {
      toast.error(getApiErrorMessage(error, labels.settlementSaveError));
    },
  });

  const approvalMutation = useMutation({
    mutationFn: ({ id, note }: { id: number; note: string }) =>
      approveCashSettlement(id, { review_note: note || undefined }),
    onSuccess: () => {
      toast.success(labels.settlementApprovalSaved);
      setApprovalShiftId(null);
      void queryClient.invalidateQueries({ queryKey: ["reports", "daily-summary"] });
    },
    onError: (error) => {
      toast.error(getApiErrorMessage(error, labels.settlementApprovalSaveError));
    },
  });

  const exportReport = () => {
    if (!actionsEnabled) {
      toast.error(labels.archiveLoading);
      return;
    }
    if (!report || shifts.length === 0) {
      toast.error(labels.settlementExportEmpty);
      return;
    }
    try {
      downloadCsv(
        `cash_settlement_${date}.csv`,
        buildCashSettlementCsv(report, labels, typeLabel),
      );
      toast.success(labels.settlementExportSuccess);
    } catch {
      toast.error(labels.settlementExportError);
    }
  };

  const printReport = () => {
    if (!actionsEnabled) {
      toast.error(labels.archiveLoading);
      return;
    }
    if (!report || shifts.length === 0) {
      toast.error(labels.settlementExportEmpty);
      return;
    }
    try {
      printCashSettlement(report, labels, {
        locale: isAr ? "ar" : "en",
        direction: isAr ? "rtl" : "ltr",
        typeLabel,
      });
    } catch {
      toast.error(labels.settlementPrintError);
    }
  };

  if (view === "day" && isLoading && !report) return <SettlementSkeleton title={labels.settlementTitle} />;

  if (view === "day" && isError && !report) {
    return (
      <PageShell>
        <div
          role="alert"
          className="mx-auto mt-12 flex max-w-lg flex-col items-center gap-4 rounded-2xl border border-danger-line bg-danger-bg p-8 text-center"
        >
          <span aria-hidden="true" className="flex h-14 w-14 items-center justify-center rounded-2xl bg-raised text-danger-content">
            <AlertTriangle size={25} />
          </span>
          <h1 className="text-lg font-black text-content">{labels.settlementLoadErrorTitle}</h1>
          <p className="text-sm font-bold leading-relaxed text-content-secondary">{labels.loadErrorHint}</p>
          <Button onClick={() => void refetch()}>
            <RefreshCw size={16} aria-hidden="true" />
            {labels.retry}
          </Button>
        </div>
      </PageShell>
    );
  }

  return (
    <PageShell>
      <header className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between print:hidden">
        <div className="flex min-w-0 items-start gap-3">
          <span
            aria-hidden="true"
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-accent/20 bg-accent/10 text-content-accent shadow-soft"
          >
            <WalletCards size={23} strokeWidth={1.8} />
          </span>
          <div className="min-w-0">
            <p className="text-[10px] font-black uppercase tracking-[0.16em] text-content-accent">
              {labels.settlementEyebrow}
            </p>
            <h1 className="mt-1 font-display text-2xl font-black tracking-tight text-content sm:text-3xl">
              {labels.settlementTitle}
            </h1>
            <p className="mt-1 max-w-2xl text-xs font-bold leading-relaxed text-content-secondary sm:text-sm">
              {labels.settlementSubtitle}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-line bg-sunken/50 p-1" role="group" aria-label={labels.settlementTitle}>
            <button
              type="button"
              aria-pressed={view === "day"}
              onClick={() => setView("day")}
              className={[
                "inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-[11px] font-black transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                view === "day" ? "bg-raised text-content-accent shadow-soft" : "text-content-secondary hover:text-content",
              ].join(" ")}
            >
              <WalletCards size={13} aria-hidden />
              {labels.settlementDayView}
            </button>
            <button
              type="button"
              aria-pressed={view === "archive"}
              onClick={() => {
                setArchiveMonth(date.slice(0, 7));
                setView("archive");
              }}
              className={[
                "inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-[11px] font-black transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                view === "archive" ? "bg-raised text-content-accent shadow-soft" : "text-content-secondary hover:text-content",
              ].join(" ")}
            >
              <Archive size={13} aria-hidden />
              {labels.settlementArchiveView}
            </button>
          </div>
          <Button variant="outline" size="sm" onClick={exportReport} disabled={view !== "day" || !actionsEnabled || !shifts.length}>
            <Download size={15} aria-hidden="true" />
            {labels.settlementExport}
          </Button>
          <Button variant="outline" size="sm" onClick={printReport} disabled={view !== "day" || !actionsEnabled || !shifts.length}>
            <Printer size={15} aria-hidden="true" />
            {labels.settlementPrint}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => void refetch()}
            loading={isFetching}
            aria-label={labels.refresh}
            title={labels.refresh}
          >
            <RefreshCw size={17} aria-hidden="true" />
          </Button>
        </div>
      </header>

      {view === "day" ? (
        <div className="sticky top-0 z-sticky -mx-4 border-b border-line bg-canvas/95 px-4 py-3 backdrop-blur-md print:hidden sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
          <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
            <DateCommandBar
              date={date}
              onDateChange={changeDate}
              labels={labels}
              locale={locale}
              isAr={isAr}
              isToday={date === todayKey()}
              todayKeyValue={todayKey()}
            />
            <p className="flex items-center gap-2 text-[10px] font-bold text-content-secondary xl:justify-end">
              <FileText size={14} aria-hidden="true" />
              {labels.settlementProgress(progress.counted, progress.total)}
            </p>
          </div>
        </div>
      ) : null}

      {isFetching && report?.date !== date ? (
        <p role="status" className="text-xs font-bold text-content-secondary">
          {labels.archiveLoading}
        </p>
      ) : null}

      {view === "archive" ? (
        <DayArchive
          month={archiveMonth}
          onMonthChange={setArchiveMonth}
          onOpenDay={openArchiveDay}
          labels={labels}
          locale={locale}
          today={todayKey()}
        />
      ) : (
      <div aria-busy={isFetching} className="space-y-5 print:space-y-0">
        <section className="grid gap-3 xl:grid-cols-[minmax(0,1.45fr)_minmax(20rem,0.75fr)]">
          <div className="relative overflow-hidden rounded-2xl border border-accent/15 bg-gradient-to-br from-accent/10 via-raised to-raised p-5 shadow-soft">
            <div aria-hidden="true" className="absolute -end-10 -top-14 h-40 w-40 rounded-full bg-accent/5" />
            <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-[10px] font-black uppercase tracking-widest text-content-accent">
                  {labels.settlementDaySummary}
                </p>
                <p className="mt-1 font-display text-xl font-black text-content">
                  {labels.settlementProgress(progress.counted, progress.total)}
                </p>
                <p className="mt-1 text-xs font-bold text-content-secondary">
                  {counts.unsettled > 0
                    ? labels.settlementPending(counts.unsettled)
                    : progress.total > 0
                      ? labels.settlementRecordedHint
                      : labels.settlementNoShiftsHint}
                </p>
                <p className="mt-2 flex items-center gap-1.5 text-[11px] font-black text-content-accent">
                  <BadgeCheck size={14} aria-hidden="true" />
                  {labels.settlementApprovalSummary(approvalCounts.approved, progress.counted)}
                  {approvalCounts.pending > 0 ? ` · ${labels.settlementPendingApproval}: ${approvalCounts.pending}` : ""}
                </p>
              </div>
              <div className="w-full sm:max-w-56">
                <div className="mb-1.5 flex items-center justify-between text-[10px] font-black">
                  <span className="text-content-secondary">{labels.settlementCountedProgress}</span>
                  <span className="tabular-nums text-content-accent">{progress.percent}%</span>
                </div>
                <div
                  role="progressbar"
                  aria-label={labels.settlementCountedProgress}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={progress.percent}
                  className="h-2 overflow-hidden rounded-full bg-sunken"
                >
                  <div
                    className="h-full rounded-full bg-accent transition-[width] duration-500"
                    style={{ width: `${progress.percent}%` }}
                  />
                </div>
              </div>
            </div>
            <div className="relative mt-4 flex flex-wrap gap-2 print:hidden">
              {(["all", "unsettled", "shortage", "overage", "settled"] as const).map((key) => {
                const count = key === "all" ? shifts.length : counts[key];
                const text = key === "all" ? labels.settlementAllStatuses : settlementStatusLabel(key, labels);
                return (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={status === key}
                    onClick={() => setStatus(key)}
                    className={cn(
                      "inline-flex min-h-9 items-center gap-1.5 rounded-xl border px-3 text-[10px] font-black transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                      status === key
                        ? "border-accent/30 bg-accent/15 text-content-accent"
                        : "border-line bg-raised text-content-secondary hover:border-line-strong hover:text-content",
                    )}
                  >
                    {text}
                    <span className="rounded-md bg-sunken px-1.5 py-0.5 tabular-nums">{count}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-2xl border border-success-line bg-success-bg p-4">
              <span aria-hidden="true" className="flex h-9 w-9 items-center justify-center rounded-xl bg-raised text-success-content">
                <ArrowDownLeft size={17} />
              </span>
              <p className="mt-3 text-[10px] font-black text-content-secondary">{labels.settlementCashIn}</p>
              <Money value={summary?.total_in} className="mt-1 block text-lg font-black text-success-content" />
            </div>
            <div className="rounded-2xl border border-danger-line bg-danger-bg p-4">
              <span aria-hidden="true" className="flex h-9 w-9 items-center justify-center rounded-xl bg-raised text-danger-content">
                <ArrowUpRight size={17} />
              </span>
              <p className="mt-3 text-[10px] font-black text-content-secondary">{labels.settlementCashOut}</p>
              <Money value={summary?.total_out} className="mt-1 block text-lg font-black text-danger-content" />
            </div>
          </div>
        </section>

        <section aria-label={labels.settlementDaySummary} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <KpiTile
            label={labels.settlementExpected}
            value={formatCurrency(summary?.total_expected)}
            icon={Banknote}
            tint="info"
            context={labels.settlementProgress(shifts.length, shifts.length)}
          />
          <KpiTile
            label={labels.settlementActual}
            value={formatCurrency(summary?.total_actual)}
            icon={WalletCards}
            tint="neutral"
            context={labels.settlementProgress(progress.counted, progress.total)}
          />
          <KpiTile
            label={labels.settlementVariance}
            value={formatSettlementVariance(summary?.total_variance)}
            icon={ArrowRightLeft}
            tint={aggregateStatus === "shortage" ? "danger" : aggregateStatus === "overage" ? "warning" : "success"}
            context={settlementStatusLabel(aggregateStatus, labels)}
          />
          <KpiTile
            label={labels.settlementNetFlow}
            value={formatCurrency(summary?.net_flow)}
            icon={ArrowRightLeft}
            tint="neutral"
            context={`${labels.settlementCashIn} − ${labels.settlementCashOut}`}
          />
        </section>

        <section aria-label={labels.shiftDetailsTitle} className="space-y-3">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <h2 className="text-lg font-black text-content">{labels.shiftDetailsTitle}</h2>
              <p className="mt-0.5 text-[11px] font-bold text-content-secondary">
                {labels.settlementDetailsHint}
              </p>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="relative min-w-0 sm:w-72">
                <Search
                  size={15}
                  aria-hidden="true"
                  className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-content-secondary"
                />
                <Label htmlFor="settlement-search" className="sr-only">{labels.settlementSearchPlaceholder}</Label>
                <Input
                  id="settlement-search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={labels.settlementSearchPlaceholder}
                  className="h-11 ps-9 pe-9 text-xs"
                />
                {query ? (
                  <button
                    type="button"
                    onClick={() => setQuery("")}
                    aria-label={labels.settlementClearFilters}
                    className="absolute end-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-content-secondary hover:bg-sunken hover:text-content focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                ) : null}
              </div>
              <div className="relative">
                <SlidersHorizontal size={14} aria-hidden="true" className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-content-secondary" />
                <Label htmlFor="settlement-status" className="sr-only">{labels.settlementFilterStatus}</Label>
                <select
                  id="settlement-status"
                  value={status}
                  onChange={(event) => setStatus(event.target.value as SettlementStatusFilter)}
                  className="h-11 w-full appearance-none rounded-xl border border-line bg-raised ps-9 pe-8 text-xs font-bold text-content outline-none focus-visible:ring-2 focus-visible:ring-accent sm:w-44"
                >
                  <option value="all">{labels.settlementAllStatuses}</option>
                  <option value="unsettled">{labels.settlementUnsettled}</option>
                  <option value="shortage">{labels.settlementShortage}</option>
                  <option value="overage">{labels.settlementOverage}</option>
                  <option value="settled">{labels.settlementSettled}</option>
                </select>
              </div>
              <div>
                <Label htmlFor="settlement-sort" className="sr-only">{labels.settlementSort}</Label>
                <select
                  id="settlement-sort"
                  value={sort}
                  onChange={(event) => setSort(event.target.value as SettlementSort)}
                  className="h-11 w-full rounded-xl border border-line bg-raised px-3 text-xs font-bold text-content outline-none focus-visible:ring-2 focus-visible:ring-accent sm:w-48"
                >
                  <option value="latest">{labels.settlementSortLatest}</option>
                  <option value="shortage">{labels.settlementSortVarianceDesc}</option>
                  <option value="overage">{labels.settlementSortVarianceAsc}</option>
                </select>
              </div>
            </div>
          </div>

          <div
            aria-busy={query !== deferredQuery}
            className="flex min-h-8 items-center justify-between gap-3"
          >
            <p role="status" className="text-[10px] font-bold tabular-nums text-content-secondary">
              {labels.settlementResults(visibleShifts.length, shifts.length)}
            </p>
            {hasFilters ? (
              <Button
                variant="ghost"
                size="sm"
                className="min-h-8 px-2 text-[10px]"
                onClick={() => {
                  setQuery("");
                  setStatus("all");
                }}
              >
                <X size={13} aria-hidden="true" />
                {labels.settlementClearFilters}
              </Button>
            ) : null}
          </div>

          {shifts.length === 0 ? (
            <EmptyState
              variant="table"
              icon={Banknote}
              title={labels.settlementNoShifts}
              message={labels.settlementNoShiftsHint}
            />
          ) : visibleShifts.length === 0 ? (
            <EmptyState
              variant="table"
              icon={Search}
              title={labels.settlementNoMatch}
              message={labels.settlementNoMatchHint}
              action={
                <Button variant="outline" size="sm" onClick={() => { setQuery(""); setStatus("all"); }}>
                  {labels.settlementClearFilters}
                </Button>
              }
            />
          ) : (
            <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.55fr)_minmax(21rem,0.8fr)]">
              <div className="min-w-0 space-y-3 xl:hidden">
                {visibleShifts.map((shift) => {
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
                          <p className="text-[9px] font-bold text-content-secondary">{labels.settlementExpected}</p>
                          <Money value={shift.expected_closing_cash} className="mt-1 block text-xs font-black" />
                        </div>
                        <div>
                          <p className="text-[9px] font-bold text-content-secondary">{labels.settlementActual}</p>
                          {shift.actual_closing_cash == null ? (
                            <span className="mt-1 block text-xs font-black">—</span>
                          ) : (
                            <Money value={shift.actual_closing_cash} className="mt-1 block text-xs font-black" />
                          )}
                        </div>
                        <div>
                          <p className="text-[9px] font-bold text-content-secondary">{labels.settlementVariance}</p>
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
                      <div className="mt-3 flex items-center justify-between gap-2 text-[10px] font-bold text-content-secondary">
                        <span className="flex items-center gap-1.5"><Clock3 size={13} aria-hidden="true" />{salonTime(shift.opened_at)} — {salonTime(shift.closed_at)}</span>
                        <span>{shift.invoice_count} {labels.settlementInvoices}</span>
                      </div>
                      <div className="mt-4 flex gap-2">
                        <Button variant="outline" size="sm" className="flex-1" onClick={() => setSelectedShiftId(shift.id)}>
                          <Eye size={14} aria-hidden="true" />
                          {labels.showDetails}
                        </Button>
                        <SettlementAction
                          shift={shift}
                          labels={labels}
                          canSettle={actionsEnabled && Boolean(report?.can_settle)}
                          canApprove={actionsEnabled && Boolean(report?.can_approve)}
                          pending={
                            (settlementMutation.isPending && settleShiftId === shift.id) ||
                            (approvalMutation.isPending && approvalShiftId === shift.id)
                          }
                          onSettle={openSettlement}
                          onApprove={openApproval}
                          className="flex-1"
                        />
                      </div>
                    </article>
                  );
                })}
              </div>

              <div className="hidden min-w-0 overflow-hidden rounded-2xl border border-line bg-raised shadow-soft xl:block">
                <Table className="min-w-[760px]">
                  <TableHeader>
                    <TableRow>
                      <TableHead className="whitespace-nowrap px-2 text-[10px] sm:px-3">{labels.settlementEmployee}</TableHead>
                      <TableHead className="whitespace-nowrap px-2 text-[10px] sm:px-3">{labels.settlementOpened} / {labels.settlementClosed}</TableHead>
                      <TableHead className="whitespace-nowrap px-2 text-end text-[10px] sm:px-3">{labels.settlementExpected}</TableHead>
                      <TableHead className="whitespace-nowrap px-2 text-end text-[10px] sm:px-3">{labels.settlementActual}</TableHead>
                      <TableHead className="whitespace-nowrap px-2 text-end text-[10px] sm:px-3">{labels.settlementVariance}</TableHead>
                      <TableHead className="whitespace-nowrap px-2 text-[10px] sm:px-3">{labels.settlementApproval}</TableHead>
                      <TableHead className="whitespace-nowrap px-2 text-[10px] sm:px-3">{labels.settlementStatus}</TableHead>
                      <TableHead className="whitespace-nowrap px-2 text-end text-[10px] sm:px-3">{labels.showDetails}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {visibleShifts.map((shift) => {
                      const shiftStatus = getSettlementStatus(shift);
                      const selected = selectedShift?.id === shift.id;
                      return (
                        <TableRow key={shift.id} className={cn(selected && "bg-accent/5")}>
                          <TableCell className="px-2 sm:px-3">
                            <button
                              type="button"
                              onClick={() => setSelectedShiftId(shift.id)}
                              className="rounded-xl text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                              aria-pressed={selected}
                            >
                              <ShiftIdentity shift={shift} labels={labels} />
                            </button>
                          </TableCell>
                          <TableCell className="whitespace-nowrap px-2 text-[10px] font-bold tabular-nums text-content-secondary sm:px-3" dir="ltr">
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
                                onClick={() => setSelectedShiftId(shift.id)}
                                aria-label={`${labels.showDetails}: ${labels.settlementShift(shift.id)}`}
                                title={labels.showDetails}
                              >
                                <Eye size={15} aria-hidden="true" />
                              </Button>
                              <SettlementAction
                                shift={shift}
                                labels={labels}
                                canSettle={actionsEnabled && Boolean(report?.can_settle)}
                                canApprove={actionsEnabled && Boolean(report?.can_approve)}
                                pending={
                                  (settlementMutation.isPending && settleShiftId === shift.id) ||
                                  (approvalMutation.isPending && approvalShiftId === shift.id)
                                }
                                onSettle={openSettlement}
                                onApprove={openApproval}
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

              {selectedShift ? (
                <div className="hidden xl:block">
                  <ShiftDetails
                    shift={selectedShift}
                    labels={labels}
                    typeLabel={typeLabel}
                    paymentLabel={paymentLabel}
                    canSettle={actionsEnabled && Boolean(report?.can_settle)}
                    canApprove={actionsEnabled && Boolean(report?.can_approve)}
                    actionPending={
                      (settlementMutation.isPending && settleShiftId === selectedShift.id) ||
                      (approvalMutation.isPending && approvalShiftId === selectedShift.id)
                    }
                    onSettle={openSettlement}
                    onApprove={openApproval}
                  />
                </div>
              ) : null}
            </div>
          )}

          {mobileShift ? (
            <div className="xl:hidden">
              <ShiftDetails
                shift={mobileShift}
                labels={labels}
                typeLabel={typeLabel}
                paymentLabel={paymentLabel}
                canSettle={actionsEnabled && Boolean(report?.can_settle)}
                canApprove={actionsEnabled && Boolean(report?.can_approve)}
                actionPending={
                  (settlementMutation.isPending && settleShiftId === mobileShift.id) ||
                  (approvalMutation.isPending && approvalShiftId === mobileShift.id)
                }
                onSettle={openSettlement}
                onApprove={openApproval}
                onClose={() => setSelectedShiftId(null)}
                mobile
              />
            </div>
          ) : null}
        </section>
      </div>
      )}

      {settlementShift ? (
        <SettlementDialog
          shift={settlementShift}
          labels={labels}
          pending={settlementMutation.isPending}
          onClose={() => setSettleShiftId(null)}
          onSubmit={async (countedCash, note, denominationsJson) => {
            await settlementMutation.mutateAsync({ id: settlementShift.id, countedCash, note, denominationsJson });
          }}
        />
      ) : null}

      {approvalShift ? (
        <ApprovalDialog
          shift={approvalShift}
          labels={labels}
          pending={approvalMutation.isPending}
          onClose={() => setApprovalShiftId(null)}
          onSubmit={async (note) => {
            await approvalMutation.mutateAsync({ id: approvalShift.id, note });
          }}
        />
      ) : null}
    </PageShell>
  );
}

export default CashboxSettlement;
