import { useTranslation } from "react-i18next";
import { Banknote, Calendar } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/core/utils";
import { getIntlLocale } from "@/lib/format/locale";
import exportService from "@/services/exportService";
import { PayrollStatusBadge } from "@/features/payroll/components/PayrollStatusBadge";
import { usePayrollMoney } from "@/features/payroll/hooks/usePayrollMoney";
import {
  archiveMethodLabel,
  archiveMonthLabel,
  archiveStatusLabel,
  toNum,
} from "@/features/payroll/archiveFormat";
import type { ArchiveRow } from "@/features/payroll/archiveTypes";

function DetailStat({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone: "neutral" | "info" | "success" | "danger";
}) {
  const toneCls =
    tone === "info"
      ? "border-info-line bg-info-bg text-info-content"
      : tone === "success"
        ? "border-success-line bg-success-bg text-success-content"
        : tone === "danger"
          ? "border-danger-line bg-danger-bg text-danger-content"
          : "border-line bg-sunken text-content";
  return (
    <div className={cn("rounded-2xl border p-3 sm:p-4", toneCls)}>
      <div className="text-[11px] font-black opacity-80">{label}</div>
      <div className="mt-1 font-black tabular-nums" dir="ltr">
        {value}
      </div>
    </div>
  );
}

/**
 * Read-only payslip dialog of the payroll archive.
 *
 * The page owns `open`/`item` (a row selected from either view); the dialog
 * owns presentation only. `item === null` renders the loading fallback.
 */
export function ArchiveDetailDialog({
  open,
  onOpenChange,
  item,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  item: ArchiveRow | null;
}) {
  const { t, i18n } = useTranslation("owner");
  const money = usePayrollMoney();
  const locale = getIntlLocale(i18n.resolvedLanguage || i18n.language || "ar");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg overflow-hidden rounded-3xl border-line bg-raised p-0 shadow-premium">
        <div className="relative overflow-hidden bg-[image:var(--gradient-accent)] p-5 text-white sm:p-6">
          <div aria-hidden className="pointer-events-none absolute -end-12 -top-10 h-36 w-36 rounded-full bg-white/10 blur-2xl" />
          <div className="relative flex items-start gap-3">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-white/20 bg-white/10 backdrop-blur-sm">
              <Banknote size={20} aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <DialogTitle className="font-display text-lg font-black text-white">
                {t("payrollArch.payslipTitle")}
              </DialogTitle>
              <DialogDescription className="text-xs font-bold text-white/80">
                {t("payrollArch.archiveReadOnly")}
              </DialogDescription>
              {item ? (
                <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] font-bold text-white/80">
                  <Calendar size={12} aria-hidden />
                  <span className="truncate">
                    {String(item.employee_name_snapshot || "—")} · {archiveMonthLabel(t, item.period_month)}{" "}
                    {String(item.period_year)}
                  </span>
                </div>
              ) : null}
            </div>
            {item ? (
              <PayrollStatusBadge status={String(item.status || "")} label={archiveStatusLabel(t, String(item.status || ""))} light />
            ) : null}
          </div>
        </div>

        {item ? (
          <div className="space-y-4 p-5 sm:p-6">
            <div className="grid grid-cols-2 gap-3">
              <DetailStat label={t("payrollArch.baseSalary")} value={money.format(item.base_salary)} tone="neutral" />
              <DetailStat label={t("payrollArch.commission")} value={money.format(item.commission_amount)} tone="info" />
              <DetailStat label={t("payrollArch.bonuses")} value={`+${money.format(item.bonus_amount)}`} tone="success" />
              <DetailStat
                label={t("payrollArch.deductions")}
                value={`-${money.format(toNum(item.deduction_amount) + toNum(item.advance_amount))}`}
                tone="danger"
              />
            </div>

            <div className="flex items-center justify-between gap-3 rounded-2xl bg-content p-4 text-canvas shadow-inner-top">
              <span className="text-[11px] font-black uppercase tracking-[0.16em] text-canvas/60">{t("payrollArch.net")}</span>
              <span className="payroll-money text-xl font-black tabular-nums" dir="ltr">{money.format(item.net_salary)}</span>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl border border-line bg-sunken p-3">
                <div className="text-[11px] font-black text-content-tertiary">{t("payrollArch.method")}</div>
                <div className="mt-1 text-sm font-black text-content">{archiveMethodLabel(t, item.payment_method)}</div>
              </div>
              <div className="rounded-xl border border-line bg-sunken p-3">
                <div className="text-[11px] font-black text-content-tertiary">{t("payrollArch.paidDate")}</div>
                <div className="mt-1 text-sm font-black tabular-nums text-content">
                  {item.payment_date ? new Date(String(item.payment_date)).toLocaleDateString(locale) : "—"}
                </div>
              </div>
            </div>

            {item.notes != null && String(item.notes).trim() ? (
              <div className="rounded-xl border border-line bg-sunken p-3">
                <div className="text-[11px] font-black text-content-tertiary">{t("payrollArch.notes")}</div>
                <p className="mt-1 whitespace-pre-wrap text-sm font-bold leading-relaxed text-content">
                  {String(item.notes)}
                </p>
              </div>
            ) : null}

            <div className="flex gap-2">
              <Button variant="outline" onClick={() => onOpenChange(false)} className="h-11 flex-1 rounded-xl font-black">
                {t("payrollArch.close")}
              </Button>
              <Button
                onClick={() =>
                  exportService.downloadPdf(
                    `/exports/payroll/${String(item.id)}/pdf`,
                    `payslip_${String(item.employee_name_snapshot)}_${String(item.period_month)}_${String(item.period_year)}`,
                  )
                }
                className="h-11 flex-1 rounded-xl bg-success font-black text-white hover:bg-success/85 dark:text-zinc-950"
              >
                {t("payrollArch.downloadPdf")}
              </Button>
            </div>
          </div>
        ) : (
          <div className="p-10 text-center text-sm font-bold text-content-secondary">{t("payrollArch.loading")}</div>
        )}
      </DialogContent>
    </Dialog>
  );
}
