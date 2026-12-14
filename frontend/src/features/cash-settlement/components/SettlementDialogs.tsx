import { useId, useState } from "react";
import {
  AlertTriangle,
  Coins,
  Info,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";


import { getDailySummaryLabels } from "@/features/daily-summary/labels";
import {
  getSettlementApprovalStatus,
  getSettlementStatus,
  SETTLEMENT_DENOMINATIONS,
  projectedSettlementVariance,
  settlementApprovalRequiresNote,
  settlementStatusLabel,
  type SettlementStatus,
} from "@/features/daily-summary/settlement";
import type {
  CashSettlementShiftRead,
} from "@/features/daily-summary/types";


import { cn, formatMoneyExact, getApiErrorMessage } from "@/lib/core/utils";


import { ApprovalBadge, Money, StatusBadge } from "./SettlementBadges";
import { DetailMetric } from "./ShiftDetails";


export function SettlementDialog({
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
  onSubmit: (countedCash: number, note: string, denominationsJson?: string, varianceReason?: string) => Promise<void>;
}) {
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [varianceReason, setVarianceReason] = useState("");
  const [denominations, setDenominations] = useState<Record<string, number>>({});
  const [error, setError] = useState("");
  const amountId = useId();
  const noteId = useId();
  const reasonId = useId();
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
  const needsReason = varianceStatus === "shortage" || varianceStatus === "overage";
  const reasonInvalid =
    needsReason &&
    (!varianceReason || (varianceReason === "other" && !note.trim()));

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const counted = Number(amount);
    if (!amount.trim() || !Number.isFinite(counted) || counted < 0) {
      setError(labels.settlementInvalidAmount);
      return;
    }
    if (needsReason && !varianceReason) {
      setError(labels.settlementReasonRequired);
      return;
    }
    if (needsReason && varianceReason === "other" && !note.trim()) {
      setError(labels.settlementReasonOtherNoteRequired);
      return;
    }
    setError("");
    try {
      await onSubmit(
        counted,
        note.trim(),
        hasDenominations ? JSON.stringify(denominations) : undefined,
        varianceReason || undefined,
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
              <p className="text-xs font-bold text-content-secondary">{labels.settlementExpected}</p>
              <Money value={shift.expected_closing_cash} className="mt-1 block text-lg font-black" />
            </div>
            <div>
              <p className="text-xs font-bold text-content-secondary">{labels.settlementStatus}</p>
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
            <p className="text-xs font-bold leading-relaxed text-content-secondary">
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
            <p className="flex items-center gap-1.5 text-xs font-bold text-warning-content">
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
              <p className="mt-1 text-xs font-bold text-content-secondary">
                {settlementStatusLabel(varianceStatus, labels)} · {labels.settlementVarianceRule}
              </p>
            </div>
          ) : (
            <p className="flex items-start gap-2 rounded-xl border border-line bg-sunken/60 p-3 text-xs font-bold leading-relaxed text-content-secondary">
              <Info size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
              {labels.settlementVarianceRule}
            </p>
          )}

          {needsReason ? (
            <div className="space-y-2">
              <Label htmlFor={reasonId}>{labels.settlementVarianceReason}</Label>
              <select
                id={reasonId}
                value={varianceReason}
                onChange={(event) => {
                  setVarianceReason(event.target.value);
                  setError("");
                }}
                disabled={pending}
                aria-invalid={Boolean(error)}
                aria-describedby={error ? `${amountId}-error` : undefined}
                className="h-11 w-full rounded-xl border border-line bg-raised px-3 text-xs font-bold text-content outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <option value="" disabled>
                  {labels.settlementVarianceReason}
                </option>
                <option value="counting_error">{labels.settlementReasonCountingError}</option>
                <option value="unrecorded_expense">{labels.settlementReasonUnrecordedExpense}</option>
                <option value="unrecorded_income">{labels.settlementReasonUnrecordedIncome}</option>
                <option value="cash_missing">{labels.settlementReasonCashMissing}</option>
                <option value="cash_surplus_found">{labels.settlementReasonCashSurplus}</option>
                <option value="other">{labels.settlementReasonOther}</option>
              </select>
              {varianceReason === "other" ? (
                <p className="text-xs font-bold leading-relaxed text-warning-content">
                  {labels.settlementReasonOtherNoteRequired}
                </p>
              ) : null}
            </div>
          ) : null}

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
            <Button type="submit" loading={pending} disabled={pending || denominationsMismatch || reasonInvalid}>
              {pending ? labels.settlementSaving : labels.settlementConfirm}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ApprovalDialog({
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
                "text-xs font-bold leading-relaxed",
                requiresNote ? "text-warning-content" : "text-content-secondary",
              )}
            >
              {requiresNote ? labels.settlementApprovalNoteRequired : labels.settlementApprovalHint}
            </p>
          </div>

          <p className="flex items-start gap-2 rounded-xl border border-info-line bg-info-bg p-3 text-xs font-bold leading-relaxed text-content-secondary">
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


export function ReopenDialog({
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
  onSubmit: (reason: string) => Promise<void>;
}) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const reasonId = useId();
  const hintId = useId();

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (reason.trim().length < 3) {
      setError(labels.settlementReopenReasonRequired);
      return;
    }
    setError("");
    try {
      await onSubmit(reason.trim());
    } catch (submitError) {
      setError(getApiErrorMessage(submitError, labels.settlementReopenSaveError));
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
          <DialogTitle>{labels.settlementReopenTitle}</DialogTitle>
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
                <Money
                  value={shift.variance} exact
                  className={cn(
                    getSettlementStatus(shift) === "shortage" && "text-danger-content",
                    getSettlementStatus(shift) === "overage" && "text-warning-content",
                  )}
                />
              }
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor={reasonId}>{labels.settlementReopenReason}</Label>
            <Textarea
              id={reasonId}
              autoFocus
              value={reason}
              onChange={(event) => {
                setReason(event.target.value);
                setError("");
              }}
              maxLength={1000}
              disabled={pending}
              required
              aria-invalid={Boolean(error)}
              aria-describedby={`${hintId}${error ? ` ${reasonId}-error` : ""}`}
              placeholder={labels.settlementReopenReasonRequired}
            />
            <p id={hintId} className="text-xs font-bold leading-relaxed text-content-secondary">
              {labels.settlementReopenHint}
            </p>
          </div>

          {error ? (
            <p id={`${reasonId}-error`} role="alert" className="text-xs font-bold text-danger-content">
              {error}
            </p>
          ) : null}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
              {labels.settlementCancel}
            </Button>
            <Button type="submit" loading={pending} disabled={pending}>
              {pending ? labels.settlementReopening : labels.settlementReopenButton}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}


export function DenominationCounter({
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
            className="text-xs font-black text-danger-content hover:underline"
          >
            {labels.settlementDenominationsClear}
          </button>
        ) : null}
      </div>
      <p className="mt-1 text-xs font-bold leading-relaxed text-content-secondary">
        {labels.settlementDenominationsHint}
      </p>
      <div className="mt-2.5 grid grid-cols-3 gap-2">
        {SETTLEMENT_DENOMINATIONS.map((denomination) => {
          const key = String(denomination);
          return (
            <label key={key} className="min-w-0 rounded-lg border border-line bg-raised p-1.5">
              <span className="block truncate text-[11px] font-black text-content-secondary" dir="ltr">
                {formatMoneyExact(denomination)}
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
                aria-label={`${formatMoneyExact(denomination)} · ${labels.settlementDenominationCount}`}
                className="mt-0.5 h-8 w-full rounded-md border border-line bg-sunken/60 px-1.5 text-center font-mono text-xs font-bold tabular-nums text-content outline-none focus-visible:ring-2 focus-visible:ring-accent"
              />
            </label>
          );
        })}
      </div>
      <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-line pt-2">
        <span className="text-xs font-black text-content-secondary">{labels.settlementDenominationsTotal}</span>
        <Money value={total} className="text-sm font-black text-content-accent" />
      </div>
    </div>
  );
}

