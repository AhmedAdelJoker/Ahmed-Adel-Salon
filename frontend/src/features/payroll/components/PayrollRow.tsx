import { memo } from "react";
import { useTranslation } from "react-i18next";
import {
  CheckSquare,
  FileSpreadsheet,
  Lock,
  MessageCircle,
  MoreVertical,
  Pencil,
  ShieldCheck,
  Square,
  Trash2,
  Wallet,
} from "lucide-react";

import { EmployeeAvatar } from "@/components/shared/EmployeeAvatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn, formatDate } from "@/lib/core/utils";
import { toNumber } from "@/features/payroll/hooks/usePayroll";
import { formatPayrollMoney } from "@/features/payroll/hooks/usePayrollMoney";
import { PayrollStatusBadge } from "@/features/payroll/components/PayrollStatusBadge";
import exportService from "@/services/exportService";
import type { EmployeeRecord } from "@/types/employee";
import type { PayrollRecord } from "@/types/payroll";

function PaymentCell({ row }: { row: PayrollRecord }) {
  const { t } = useTranslation("owner");
  if (row.status !== "paid") {
    return <span className="text-xs font-bold text-content-tertiary">—</span>;
  }
  return (
    <div className="inline-flex flex-col items-center gap-0.5">
      <span className="inline-flex items-center gap-1 rounded-full border border-success-line bg-success-bg px-2 py-0.5 text-[9px] font-black text-success-content">
        <Wallet size={10} aria-hidden />
        {row.payment_method ? t(`payroll.method_${row.payment_method}`, row.payment_method) : "—"}
      </span>
      <span className="text-[9px] font-bold tabular-nums text-content-tertiary">{formatDate(row.payment_date)}</span>
    </div>
  );
}

/**
 * One payroll row (desktop table).
 *
 * Memoised on scalars and stable references: before this, any parent state
 * change - a single selection toggle included - re-rendered every row. Props
 * are the row object (stable query data), a boolean selection, the employee
 * record, the display currency + rate table (stable objects) and callbacks;
 * the `money` hook object is deliberately never passed, its closures change
 * on every render and would defeat the memo.
 */
export const PayrollRow = memo(function PayrollRow({
  row,
  isSelected,
  employee,
  currency,
  rates,
  auditing,
  onToggleSelect,
  onPay,
  onEdit,
  onCancel,
  onAudit,
  onExpectedNet,
  onSendWhatsApp,
  canEditPayroll = true,
}: {
  row: PayrollRecord;
  isSelected: boolean;
  employee: EmployeeRecord | undefined;
  currency: string;
  rates: Record<string, number>;
  auditing: boolean;
  onToggleSelect: (id: string | number) => void;
  onPay: (row: PayrollRecord) => void;
  onEdit: (row: PayrollRecord) => void;
  onCancel: (id: number | string) => void;
  onAudit: (id: number | string) => void;
  onExpectedNet: (id: number | string) => void;
  onSendWhatsApp?: (id: string | number) => void;
  canEditPayroll?: boolean;
}) {
  const { t } = useTranslation("owner");
  const canPay = row.status !== "paid" && row.status !== "cancelled";
  const canEdit = row.status !== "paid" && row.status !== "cancelled";
  const deductions = toNumber(row.deduction_amount) + toNumber(row.advance_amount);
  const format = (amountEgp: unknown) => formatPayrollMoney(amountEgp, currency, rates);

  return (
    <tr
      className={cn(
        "group transition-colors hover:bg-sunken/50",
        isSelected && "bg-warning-bg/60",
      )}
    >
      <td className="payroll-cell-tight text-center">
        <button
          type="button"
          disabled={!canPay || !canEditPayroll}
          onClick={() => onToggleSelect(row.id as string | number)}
          className={cn(
            "mx-auto flex h-9 w-9 items-center justify-center rounded-lg border transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500/60",
            (!canPay || !canEditPayroll) && "cursor-not-allowed opacity-30",
            isSelected ? "border-transparent bg-accent text-white shadow-soft" : "border-line bg-raised hover:border-line-strong",
          )}
          aria-label={t("payroll.selectRow", { name: String(row.employee_name_snapshot || "") })}
          aria-pressed={isSelected}
        >
          {isSelected ? <CheckSquare size={14} aria-hidden /> : <Square size={14} aria-hidden />}
        </button>
      </td>
      <td className="payroll-cell">
        <EmployeeAvatar
          imageUrl={employee?.profile_image_url || employee?.profileImageUrl}
          name={String(row.employee_name_snapshot || "")}
          role={String(row.role_snapshot || "")}
          size="md"
          showInfo
        />
      </td>
      <td className="payroll-cell text-end text-sm font-bold tabular-nums text-content" dir="ltr">
        {format(row.base_salary)}
      </td>
      <td className="payroll-cell text-end text-sm font-black tabular-nums text-info-content" dir="ltr">
        {format(row.commission_amount)}
      </td>
      <td className="payroll-cell text-end text-sm font-black tabular-nums text-success-content" dir="ltr">
        +{format(row.bonus_amount)}
      </td>
      <td className="payroll-cell text-end">
        <div className="text-sm font-black tabular-nums text-danger-content" dir="ltr">
          -{format(deductions)}
        </div>
        <div className="text-[9px] font-bold tabular-nums text-content-tertiary" dir="ltr">
          {t("payroll.deductionShort")} {format(row.deduction_amount)} ·{" "}
          {t("payroll.advanceShort")} {format(row.advance_amount)}
        </div>
      </td>
      <td className="payroll-cell text-end">
        <span className="payroll-money inline-block rounded-full bg-content px-3 py-1 text-sm font-black tabular-nums text-canvas" dir="ltr">
          {format(row.net_salary)}
        </span>
      </td>
      <td className="payroll-cell text-center">
        <PayrollStatusBadge status={String(row.status || "")} />
      </td>
      <td className="payroll-cell text-center">
        <PaymentCell row={row} />
      </td>
      <td className="payroll-cell print:hidden">
        <div className="flex items-center justify-center gap-1">
          {canPay && canEditPayroll ? (
            <Button
              type="button"
              size="sm"
              onClick={() => onPay(row)}
              className="h-9 rounded-xl bg-success px-3 text-[11px] font-black text-white hover:bg-success/85 focus-visible:ring-2 focus-visible:ring-accent-500/60 dark:text-zinc-950"
            >
              {t("payroll.payButton")}
            </Button>
          ) : canEditPayroll ? (
            <span
              className="inline-flex items-center gap-1 rounded-full border border-line bg-sunken px-2 py-1 text-[9px] font-black text-content-tertiary"
              title={row.status === "paid" ? t("payroll.paidLockedNote") : t("payroll.cancelledLockedNote")}
            >
              <Lock size={10} aria-hidden />
              {t("payroll.lockedShort")}
            </span>
          ) : null}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-9 w-9 rounded-xl"
                aria-label={t("payroll.rowActions", { name: String(row.employee_name_snapshot || "") })}
              >
                <MoreVertical size={14} aria-hidden />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52 rounded-2xl">
              <DropdownMenuItem
                onClick={() =>
                  exportService.downloadPdf(
                    `/exports/payroll/${row.id}/pdf`,
                    `payslip_${row.employee_name_snapshot}`,
                  )
                }
                className="text-xs font-bold"
              >
                <FileSpreadsheet size={12} className="me-2" aria-hidden /> {t("payroll.payslipPdf")}
              </DropdownMenuItem>
              {row.status === "paid" && onSendWhatsApp && canEditPayroll ? (
                <DropdownMenuItem
                  onClick={() => onSendWhatsApp(row.id as string | number)}
                  className="text-xs font-bold"
                >
                  <MessageCircle size={12} className="me-2" aria-hidden /> {t("payroll.sendWhatsapp")}
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuItem
                onClick={() => onExpectedNet(row.employee_id as string | number)}
                className="text-xs font-bold"
              >
                <ShieldCheck size={12} className="me-2" aria-hidden /> {t("payroll.disciplineReport")}
              </DropdownMenuItem>
              {canEdit && canEditPayroll ? (
                <DropdownMenuItem onClick={() => onEdit(row)} className="text-xs font-bold">
                  <Pencil size={12} className="me-2" aria-hidden /> {t("payroll.manualEdit")}
                </DropdownMenuItem>
              ) : null}
              {canEditPayroll && row.status !== "paid" && row.status !== "cancelled" ? (
                <DropdownMenuItem
                  onClick={() => onAudit(row.id as string | number)}
                  disabled={auditing || row.status !== "calculated"}
                  className="text-xs font-bold"
                >
                  <ShieldCheck size={12} className="me-2" aria-hidden />
                  {auditing ? t("payroll.auditingShort") : t("payroll.auditAction")}
                </DropdownMenuItem>
              ) : null}
              {canEditPayroll && row.status !== "paid" && row.status !== "cancelled" ? (
                <DropdownMenuItem
                  onClick={() => onCancel(row.id as number | string)}
                  className="text-xs font-bold text-danger-content focus:text-danger-content data-[highlighted]:text-danger-content"
                >
                  <Trash2 size={12} className="me-2" aria-hidden /> {t("payroll.cancelRecord")}
                </DropdownMenuItem>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </td>
    </tr>
  );
});
