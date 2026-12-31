import { useState, type ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PremiumCard } from "@/components/shared/PremiumUI";
import { EmployeeAvatar } from "@/components/shared/EmployeeAvatar";
import { CheckSquare, ChevronDown, MapPin, Wallet, XCircle } from "lucide-react";
import { cn, formatCurrency } from "@/lib/core/utils";
import { toNumber } from "@/features/payroll/hooks/usePayroll";
import { monthEndPassed } from "@/features/payroll/hooks/usePayrollDischarge";
import { PayrollStatusBadge } from "@/features/payroll/components/PayrollStatusBadge";
import { PAYROLL_CARD_SURFACE } from "@/features/payroll/payrollSurface";
import type { SalaryDischargeItem, SalaryDischargeStatus } from "@/types/payroll";

const STATUS_STYLE: Record<SalaryDischargeStatus, string> = {
  draft: "bg-neutral-bg text-neutral-content border-neutral-line",
  approved: "bg-info-bg text-info-content border-info-line",
  paid: "bg-success-bg text-success-content border-success-line",
  cancelled: "bg-danger-bg text-danger-content border-danger-line",
};

/** Status labels reuse the app-wide badge strings. */
const STATUS_TEXT: Record<SalaryDischargeStatus, string> = {
  draft: "statusSheetDraft",
  approved: "statusSheetApproved",
  paid: "statusSheetPaid",
  cancelled: "statusSheetCancelled",
};

export function DischargeItemCard({ item }: { item: SalaryDischargeItem }) {
  const { t } = useTranslation("owner");
  const net = toNumber(item.net_salary);
  const deductions = toNumber(item.deduction_amount) + toNumber(item.advance_amount);
  const basePill = (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-sunken px-2.5 py-1 text-[9px] font-black tabular-nums text-content-secondary">
      <span className="h-1.5 w-1.5 rounded-full bg-success" aria-hidden />
      <MapPin size={10} aria-hidden />
      {item.days_worked_in_month > 0 ? t("payroll.dayWorkedShort", { day: item.days_worked_in_month }) : t("payroll.fullMonth")}
    </span>
  );

  return (
    <PremiumCard className={`${PAYROLL_CARD_SURFACE} p-3`} animate={false}>
      <div className="flex items-start gap-3">
        <EmployeeAvatar name={item.employee_name_snapshot} role={item.role_snapshot || ""} size="lg" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="truncate font-black text-sm text-content">{item.employee_name_snapshot}</h4>
            {/* The real status of the payslip behind this line — a `calculated`
                or `audited` record is not a paid one. */}
            <PayrollStatusBadge
              status={String(item.payroll_record_status || "draft")}
              className="h-6 px-3 text-[10px]"
            />
          </div>
          <div className="mt-1.5 flex flex-wrap gap-2">{basePill}</div>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div className="rounded-xl border border-info-line bg-info-bg p-2">
              <div className="text-[8px] font-black text-info-content">{t("payroll.pieCommissions")}</div>
              <div className="mt-0.5 text-xs font-black tabular-nums text-info-content" dir="ltr">
                {formatCurrency(toNumber(item.commission_amount))}
              </div>
            </div>
            <div className="rounded-xl border border-success-line bg-success-bg p-2">
              <div className="text-[8px] font-black text-success-content">{t("payroll.pieBonuses")}</div>
              <div className="mt-0.5 text-xs font-black tabular-nums text-success-content" dir="ltr">
                +{formatCurrency(toNumber(item.bonus_amount))}
              </div>
            </div>
            <div className="rounded-xl border border-danger-line bg-danger-bg p-2">
              <div className="text-[8px] font-black text-danger-content">{t("payroll.totalDeductionsLabel")}</div>
              <div className="mt-0.5 text-xs font-black tabular-nums text-danger-content" dir="ltr">
                -{formatCurrency(deductions)}
              </div>
            </div>
            <div className="rounded-xl bg-content p-2">
              <div className="text-[8px] font-black text-canvas/60">{t("payroll.netLabel")}</div>
              <div className="mt-0.5 text-lg font-black tabular-nums text-canvas" dir="ltr">
                {formatCurrency(net)}
              </div>
            </div>
          </div>
        </div>
      </div>
    </PremiumCard>
  );
}

interface DischargeSheetCardProps {
  discharge: {
    id: number;
    status: SalaryDischargeStatus;
    month: number;
    year: number;
    items: SalaryDischargeItem[];
    total_net_salary: number;
    created_at?: string | null;
  };
  approveDisabled?: boolean;
  approveDisabledReason?: string | null;
  onApprove: (discharge: DischargeSheetCardProps["discharge"]) => void;
  onPay: (discharge: DischargeSheetCardProps["discharge"]) => void;
  onCancel: (discharge: DischargeSheetCardProps["discharge"]) => void;
  approvingId: number | null;
  payingId: number | null;
  cancellingId: number | null;
  onRequireApprovalActions?: () => void;
  onHover?: () => void;
  canEditPayroll?: boolean;
}

export function DischargeSheetCard({
  discharge,
  onApprove,
  onPay,
  onCancel,
  approvingId,
  payingId,
  cancellingId,
  canEditPayroll = true,
}: DischargeSheetCardProps) {
  const { t } = useTranslation("owner");
  const [expanded, setExpanded] = useState(false);
  const items = discharge.items || [];
  const approvePending = discharge.status === "draft";
  // The sheet's own month: the panel can show a sheet from another month, and
  // checking the current month blocked (or allowed) the wrong one.
  const isScheduled = !monthEndPassed(discharge.year, discharge.month);
  const approveBlocked = approvePending && isScheduled;

  const button = (disabled: boolean, icon: ReactElement, label: string, onClick: () => void) => (
    <Button
      type="button"
      size="sm"
      variant="outline"
      disabled={disabled}
      onClick={onClick}
      className="h-9 rounded-2xl font-black text-[11px] disabled:opacity-60 focus-visible:ring-2 focus-visible:ring-accent-500/60"
      aria-label={label}
    >
      {icon}
      {label}
    </Button>
  );

  return (
    <PremiumCard className={cn(PAYROLL_CARD_SURFACE, "overflow-hidden", STATUS_STYLE[discharge.status])} animate={false}>
      <div className="border-b border-line p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-3">
              <h3 className="font-display text-lg font-black text-content">
                {t("payroll.monthDischarge", { month: `${t(`payroll.months.m${discharge.month}`)} ${discharge.year}` })}
              </h3>
              <Badge
                className={cn(
                  "h-5 rounded-full border px-3 font-black text-[10px]",
                  STATUS_STYLE[discharge.status],
                )}
              >
                {t(`payroll.${STATUS_TEXT[discharge.status]}`)}
              </Badge>
              <Badge className="h-5 rounded-full border border-line bg-raised px-3 font-black tabular-nums text-[10px] text-content-accent">
                {items.length} {t("payroll.dischargeEmployees")}
              </Badge>
            </div>
            <div className="mt-1.5 text-[10px] font-bold text-content-tertiary">{t("payroll.dischargeCaption")}</div>
          </div>

          <div className="flex flex-wrap gap-2">
            {canEditPayroll ? (
              <>
                {button(
                  approveBlocked,
                  <CheckSquare size={12} className="me-1.5 text-warning-content" aria-hidden />,
                  t("payroll.approveDischarge"),
                  () => onApprove(discharge),
                )}
                {button(
                  payingId === discharge.id || discharge.status !== "approved",
                  <Wallet size={12} className="me-1.5 text-success-content" aria-hidden />,
                  t("payroll.payDischarge"),
                  () => onPay(discharge),
                )}
                {button(
                  cancellingId === discharge.id || discharge.status === "paid",
                  <XCircle size={12} className="me-1.5 text-danger-content" aria-hidden />,
                  t("payroll.cancelSheet"),
                  () => onCancel(discharge),
                )}
              </>
            ) : null}
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setExpanded((v) => !v)}
              aria-expanded={expanded}
              className="h-9 rounded-2xl font-black text-[11px]"
            >
              {t("payroll.dischargeDetails")}
              <ChevronDown size={12} className={cn("ms-1.5 transition-transform duration-200 motion-reduce:transition-none", expanded && "rotate-180")} aria-hidden />
            </Button>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-3 rounded-2xl border border-line bg-raised/60 px-4 py-3">
          <div className="rounded-xl border border-line bg-raised px-3 py-2">
            <div className="text-[8px] font-black text-content-tertiary">{t("payroll.netLabel")}</div>
            <div className="mt-0.5 text-lg font-black tabular-nums text-content" dir="ltr">
              {formatCurrency(toNumber(discharge.total_net_salary))}
            </div>
          </div>
          {items.length > 0 ? (
            <div className="rounded-xl border border-line bg-raised px-3 py-2">
              <div className="text-[8px] font-black text-content-tertiary">{t("payroll.avgNetLabel")}</div>
              <div className="mt-0.5 text-lg font-black tabular-nums text-content-accent" dir="ltr">
                {formatCurrency(toNumber(discharge.total_net_salary) / Math.max(1, items.length))}
              </div>
            </div>
          ) : null}
          <div className="rounded-xl border border-line bg-raised px-3 py-2">
            <div className="text-[8px] font-black text-content-tertiary">{t("payroll.advanceDeductionsLabel")}</div>
            <div className="mt-0.5 text-lg font-black tabular-nums text-danger-content" dir="ltr">
              {formatCurrency(items.reduce((sum, item) => sum + toNumber(item.advance_amount), 0))}
            </div>
          </div>
        </div>

        {expanded ? (
          <div className="mt-4 grid max-h-96 gap-3 overflow-y-auto pb-2">
            {items.map((item) => (
              <DischargeItemCard key={item.id} item={item} />
            ))}
            {items.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-line py-12 text-center text-xs font-black text-content-tertiary">
                {t("payroll.dischargeEmpty")}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </PremiumCard>
  );
}

export default DischargeSheetCard;
