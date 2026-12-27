import { useEffect, useState } from "react";
import {
  ArrowDownLeft,
  ArrowRightLeft,
  ArrowUpRight,
  BadgeCheck,
  Check,
  Coins,
  Loader2,
  RotateCcw,
  ShieldCheck,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";


import { EmptyState } from "@/components/shared/EmptyState";


import { getDailySummaryLabels } from "@/features/daily-summary/labels";
import {
  getSettlementApprovalStatus,
  getSettlementStatus,
  isShiftCounted,
} from "@/features/daily-summary/settlement";
import type {
  CashSettlementMovement,
  CashSettlementShiftRead,
} from "@/features/daily-summary/types";
import {
  calcShiftDurationMinutes,
  formatDurationShort,
} from "@/features/daily-summary/utils";
import { cn, formatMoneyExact, getInitials } from "@/lib/core/utils";
import { useCashSettlementShiftDetail } from "@/hooks/useApi";
import { salonTime } from "@/lib/format/salonTime";


import { Money, StatusBadge, ApprovalBadge } from "./SettlementBadges";
import { AuditTrail } from "./AuditTrail";
import { ExpenseList, InvoiceList } from "./ShiftLedgers";
export function SettlementAction({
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
        className={cn("w-full", size === "sm" && "min-h-11 px-3 text-xs")}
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
        <p className="text-xs font-bold leading-relaxed text-content-secondary">
          {labels.settlementPermissionDenied}
        </p>
      ) : null}
    </div>
  );
}

export function ShiftIdentity({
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
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-accent/15 bg-accent/10 text-xs font-bold text-content-accent"
      >
        {getInitials(name)}
      </span>
      <div className="min-w-0">
        <p className="truncate text-sm font-bold text-content">{name}</p>
        <p className="mt-0.5 text-xs font-bold tabular-nums text-content-secondary">
          {labels.settlementShift(shift.id)}
        </p>
      </div>
    </div>
  );
}

export function DetailMetric({
  label,
  value,
}: {
  label: string;
  value: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-line bg-sunken/60 p-3">
      <p className="text-xs font-bold text-content-secondary">{label}</p>
      <p className="mt-1 text-sm font-bold text-content">{value}</p>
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
                    <p className="truncate text-xs font-bold text-content">
                      {typeLabel(movement.type)}
                    </p>
                    <p className="mt-0.5 text-xs font-bold tabular-nums text-content-secondary">
                      {salonTime(movement.transaction_date)} · {paymentLabel(movement.payment_method)}
                    </p>
                  </div>
                </div>
                <div className="shrink-0 text-end">
                  <Money
                    value={movement.amount}
                    className={cn(
                      "block text-sm font-bold",
                      isIn ? "text-success-content" : "text-danger-content",
                    )}
                  />
                  <span className="text-[11px] font-bold text-content-secondary">
                    {isIn ? labels.settlementMoveIn : labels.settlementMoveOut}
                  </span>
                </div>
              </div>
              {reference ? (
                <p className="mt-2 break-words text-xs font-bold text-content-secondary">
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
        <p className="mt-3 text-center text-xs font-bold text-content-secondary">
          {labels.settlementAllMovementsShown}
        </p>
      )}
    </div>
  );
}

export function ShiftDetails({
  shift: lightShift,
  labels,
  typeLabel,
  paymentLabel,
  canSettle,
  canApprove,
  actionPending,
  onSettle,
  onApprove,
  canReopen = false,
  onReopen,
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
  canReopen?: boolean;
  onReopen?: (shift: CashSettlementShiftRead) => void;
  onClose?: () => void;
  mobile?: boolean;
}) {
  // The desk list ships the light summary; ledgers load on demand and
  // fall back to the light row while in flight (meta fields are identical).
  const detailQuery = useCashSettlementShiftDetail(lightShift.id);
  const shift = detailQuery.data ?? lightShift;
  const detailLoading = detailQuery.isLoading;

  const status = getSettlementStatus(shift);
  const counted = isShiftCounted(shift);
  const duration = calcShiftDurationMinutes(shift.opened_at, shift.closed_at);
  const tabTriggerClass =
    "min-h-10 whitespace-normal rounded-lg px-1 py-1.5 text-center text-[11px] font-bold leading-tight text-content-secondary data-[state=active]:bg-raised data-[state=active]:text-content-accent data-[state=active]:shadow-soft";

  return (
    <section
      aria-label={`${labels.settlementDetailsTitle} — ${labels.settlementShift(shift.id)}`}
      tabIndex={mobile ? undefined : 0}
      className={cn(
        "flex flex-col rounded-2xl border border-line bg-raised p-4 shadow-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent",
        mobile ? "h-full border-0 shadow-none" : "sticky top-24 max-h-[calc(100vh-7rem)]",
      )}
    >
      <div className="flex shrink-0 items-start justify-between gap-3 border-b border-line pb-3">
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

      <Tabs defaultValue="overview" className="mt-3 flex min-h-0 flex-1 flex-col">
        <TabsList className="grid h-auto w-full shrink-0 grid-cols-4 gap-1 rounded-xl border border-line bg-sunken/60 p-1">
          <TabsTrigger value="overview" className={tabTriggerClass}>
            {labels.settlementTabOverview}
          </TabsTrigger>
          <TabsTrigger value="movements" className={tabTriggerClass}>
            {labels.settlementMovements}
            <span className="tabular-nums">({shift.movements.length})</span>
          </TabsTrigger>
          <TabsTrigger value="ledgers" className={tabTriggerClass}>
            {labels.settlementTabLedgers}
          </TabsTrigger>
          <TabsTrigger value="audit" className={tabTriggerClass}>
            {labels.settlementAuditTitle}
          </TabsTrigger>
        </TabsList>

        <div className="mt-3 min-h-0 flex-1 overflow-y-auto pe-1">
          <TabsContent value="overview" className="mt-0 space-y-3">
            <div className="grid grid-cols-2 gap-2.5">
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

            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-xl border border-line p-3 text-xs">
              <div>
                <dt className="text-content-secondary">{labels.openingCash}</dt>
                <dd className="mt-0.5 font-bold"><Money value={shift.opening_cash} /></dd>
              </div>
              <div>
                <dt className="text-content-secondary">{labels.settlementSales}</dt>
                <dd className="mt-0.5 font-bold"><Money value={shift.total_sales} /></dd>
              </div>
              <div>
                <dt className="text-content-secondary">{labels.settlementInvoices}</dt>
                <dd className="mt-0.5 font-bold tabular-nums">{shift.invoice_count}</dd>
              </div>
              <div>
                <dt className="text-content-secondary">{labels.discountTotal}</dt>
                <dd className="mt-0.5 font-bold"><Money value={shift.discount_total} /></dd>
              </div>
              <div>
                <dt className="text-content-secondary">{labels.settlementOpened}</dt>
                <dd className="mt-0.5 font-bold tabular-nums" dir="ltr">{salonTime(shift.opened_at)}</dd>
              </div>
              <div>
                <dt className="text-content-secondary">{labels.settlementClosed}</dt>
                <dd className="mt-0.5 font-bold tabular-nums" dir="ltr">{salonTime(shift.closed_at)}</dd>
              </div>
            </dl>

            <div className="grid grid-cols-3 gap-2 rounded-xl border border-line bg-sunken/60 p-3 text-center">
              <div>
                <p className="text-[11px] font-bold text-content-secondary">{labels.settlementCashIn}</p>
                <Money value={shift.cash_in_total} className="mt-1 block text-xs font-bold text-success-content" />
              </div>
              <div>
                <p className="text-[11px] font-bold text-content-secondary">{labels.settlementCashOut}</p>
                <Money value={shift.cash_out_total} className="mt-1 block text-xs font-bold text-danger-content" />
              </div>
              <div>
                <p className="text-[11px] font-bold text-content-secondary">{labels.settlementNetFlow}</p>
                <Money value={shift.net_cash_flow} className="mt-1 block text-xs font-bold" />
              </div>
            </div>

            {shift.denominations && shift.denominations.length > 0 ? (
              <div className="rounded-xl border border-line p-3">
                <p className="flex items-center gap-1.5 text-xs font-bold text-content-secondary">
                  <Coins size={12} aria-hidden />
                  {labels.settlementDenominationsTitle}
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {shift.denominations.map((row) => (
                    <span
                      key={String(row.denomination)}
                      className="inline-flex items-center gap-1 rounded-lg border border-line bg-sunken/40 px-2 py-1 text-xs font-bold"
                    >
                      <span dir="ltr">{formatMoneyExact(row.denomination)} × {row.count}</span>
                      <span className="text-content-tertiary">=</span>
                      <Money value={row.total} />
                    </span>
                  ))}
                </div>
              </div>
            ) : null}
          </TabsContent>

          <TabsContent value="movements" className="mt-0">
            {detailLoading && !detailQuery.data ? (
              <div role="status" className="flex items-center gap-2 py-8 text-xs font-bold text-content-secondary">
                <Loader2 size={16} className="animate-spin" aria-hidden="true" />
                {labels.archiveLoading}
              </div>
            ) : (
              <>
                <p className="mb-3 text-[11px] font-bold leading-relaxed text-content-secondary">
                  {labels.settlementMovementsHint}
                </p>
                    <MovementList
                  shiftId={shift.id}
                  movements={shift.movements}
                  labels={labels}
                  typeLabel={typeLabel}
                  paymentLabel={paymentLabel}
                />
              </>
            )}
          </TabsContent>

          <TabsContent value="ledgers" className="mt-0 space-y-5">
            {detailLoading && !detailQuery.data ? (
              <div role="status" className="flex items-center gap-2 py-8 text-xs font-bold text-content-secondary">
                <Loader2 size={16} className="animate-spin" aria-hidden="true" />
                {labels.archiveLoading}
              </div>
            ) : (
              <>
                <InvoiceList shift={shift} labels={labels} paymentLabel={paymentLabel} />
                <ExpenseList shift={shift} labels={labels} />
              </>
            )}
          </TabsContent>

          <TabsContent value="audit" className="mt-0">
            <AuditTrail shift={shift} labels={labels} />
          </TabsContent>
        </div>
      </Tabs>

      <div className="mt-3 shrink-0 border-t border-line pt-4">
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
          <p className="mt-2 text-xs font-bold leading-relaxed text-content-secondary">
            {getSettlementApprovalStatus(shift) === "pending"
              ? labels.settlementApprovalHint
              : labels.settlementRecordedHint}
          </p>
        ) : null}
        {counted && canReopen && onReopen ? (
          <Button
            type="button"
            variant="outline"
            className="mt-2 w-full"
            onClick={() => onReopen(shift)}
          >
            <RotateCcw size={15} aria-hidden="true" />
            {labels.settlementReopenButton}
          </Button>
        ) : null}
      </div>
    </section>
  );
}
