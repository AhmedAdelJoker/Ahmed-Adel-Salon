import { useTranslation } from "react-i18next";
import {
  AlertCircle,
  Banknote,
  CheckCircle2,
  Loader2,
  MinusCircle,
  Pencil,
  ShieldCheck,
  Users,
  Wallet,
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { usePayrollMoney } from "@/features/payroll/hooks/usePayrollMoney";
import { toNumber } from "@/features/payroll/hooks/usePayroll";
import type { AdvanceData, EditData, PayData, PayrollRecord } from "@/types/payroll";
import type { EmployeeRecord } from "@/types/employee";

const PAYMENT_METHODS = ["cash", "card", "bank_transfer", "wallet", "instapay", "mada"] as const;

/** Shared field wrapper — label is tied to its control by DOM nesting. */
function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="text-[10px] font-black uppercase tracking-[0.14em] text-content-tertiary">{label}</span>
      {children}
    </label>
  );
}

/** Textarea with the same focus treatment as the inputs. */
const TEXTAREA_CLASS =
  "w-full resize-none rounded-2xl border border-line bg-sunken p-3 text-sm font-bold text-content outline-none transition-colors placeholder:text-content-tertiary focus:border-line-accent focus:bg-raised focus:ring-2 focus:ring-accent-500/20";

type ExpectedData = {
  employee_name?: string;
  metrics?: { attendance_percent?: number; missed_days?: number };
  attendance_bonus?: number;
  discipline_bonus?: number;
  auto_deduction?: number;
  social_insurance_amount?: number;
  income_tax_amount?: number;
  net_salary?: number;
} | null;

type PayrollModalsProps = {
  isEditModalOpen: boolean;
  closeEditModal: () => void;
  editingRecord: PayrollRecord | null;
  editData: EditData;
  setEditData: React.Dispatch<React.SetStateAction<EditData>>;
  editedNetSalary: number;
  handleSaveEdit: () => Promise<unknown>;
  isSavingEdit: boolean;

  isPayModalOpen: boolean;
  setIsPayModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  selectedRecord: PayrollRecord | null;
  payData: PayData;
  setPayData: React.Dispatch<React.SetStateAction<PayData>>;
  handlePay: () => Promise<unknown>;
  isPaying: boolean;

  isBulkPayModalOpen: boolean;
  setIsBulkPayModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  confirmBulkPay: () => Promise<unknown>;
  bulkPaying: boolean;
  selectedRows: PayrollRecord[];
  selectedTotal: number;

  isAdvanceModalOpen: boolean;
  setIsAdvanceModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  advanceData: AdvanceData;
  setAdvanceData: React.Dispatch<React.SetStateAction<AdvanceData>>;
  employees: EmployeeRecord[];
  /**
   * The pending advances of each employee.
   *
   * The form used to sum the advances itself while the staff cards summed
   * them again; the map is built once, so the two cannot disagree.
   */
  advancesByEmployee: Map<string, number>;
  handleCreateAdvance: () => Promise<unknown>;
  isSavingAdvance: boolean;

  isExpectedModalOpen: boolean;
  setIsExpectedModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  expectedData: ExpectedData;
  expectedLoading: boolean;
};

export default function PayrollModals({
  isEditModalOpen,
  closeEditModal,
  editingRecord,
  editData,
  setEditData,
  editedNetSalary,
  handleSaveEdit,
  isSavingEdit,
  isPayModalOpen,
  setIsPayModalOpen,
  selectedRecord,
  payData,
  setPayData,
  handlePay,
  isPaying,
  isBulkPayModalOpen,
  setIsBulkPayModalOpen,
  confirmBulkPay,
  bulkPaying,
  selectedRows,
  selectedTotal,
  isAdvanceModalOpen,
  setIsAdvanceModalOpen,
  advanceData,
  setAdvanceData,
  employees,
  advancesByEmployee,
  handleCreateAdvance,
  isSavingAdvance,
  isExpectedModalOpen,
  setIsExpectedModalOpen,
  expectedData,
  expectedLoading,
}: PayrollModalsProps) {
  const { t } = useTranslation("owner");
  const money = usePayrollMoney();

  const deductionExceeds =
    toNumber(editData.deduction_amount) + toNumber(editData.advance_amount) >
    toNumber(editData.base_salary) + toNumber(editData.commission_amount) + toNumber(editData.bonus_amount);

  const selectedEmployeeAdvance = advancesByEmployee.get(String(advanceData.employee_id || "")) || 0;

  return (
    <>
      {/* Manual edit — the net is derived from components, never typed. */}
      <Dialog open={isEditModalOpen} onOpenChange={(open) => !open && closeEditModal()}>
        <DialogContent className="flex max-h-[90vh] max-w-3xl flex-col overflow-hidden rounded-3xl border-line bg-raised p-0 text-content">
          <DialogHeader className="shrink-0 border-b-0 bg-content p-5 text-start text-canvas sm:p-6">
            <DialogTitle className="flex items-center gap-3 font-display text-lg font-black text-canvas">
              <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-white/10">
                <Pencil size={16} aria-hidden />
              </span>
              {t("payroll.editModalTitle")}
            </DialogTitle>
            <DialogDescription className="text-xs font-bold text-canvas/70">
              {t("payroll.editModalDesc", {
                month: String(editingRecord?.period_month ?? ""),
                year: String(editingRecord?.period_year ?? ""),
                name: String(editingRecord?.employee_name_snapshot || ""),
              })}
            </DialogDescription>
          </DialogHeader>

          {editingRecord ? (
            <div className="flex-1 space-y-4 overflow-y-auto bg-raised p-5 sm:p-6">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label={t("payroll.fieldBase")}>
                  <Input
                    type="number"
                    min={0}
                    value={editData.base_salary}
                    onChange={(event) => setEditData({ ...editData, base_salary: Number(event.target.value) })}
                    className="h-11 rounded-xl bg-sunken font-black tabular-nums"
                  />
                </Field>
                <Field label={t("payroll.fieldCommission")}>
                  <Input
                    type="number"
                    min={0}
                    value={editData.commission_amount}
                    onChange={(event) => setEditData({ ...editData, commission_amount: Number(event.target.value) })}
                    className="h-11 rounded-xl bg-sunken font-black tabular-nums text-info-content"
                  />
                </Field>
                <Field label={t("payroll.fieldBonuses")}>
                  <Input
                    type="number"
                    min={0}
                    value={editData.bonus_amount}
                    onChange={(event) => setEditData({ ...editData, bonus_amount: Number(event.target.value) })}
                    className="h-11 rounded-xl bg-sunken font-black tabular-nums text-success-content"
                  />
                </Field>
                <Field label={t("payroll.fieldDeductions")}>
                  <Input
                    type="number"
                    min={0}
                    value={editData.deduction_amount}
                    onChange={(event) => setEditData({ ...editData, deduction_amount: Number(event.target.value) })}
                    className="h-11 rounded-xl bg-sunken font-black tabular-nums text-danger-content"
                  />
                </Field>
                <Field label={t("payroll.fieldAdvances")}>
                  <Input
                    type="number"
                    min={0}
                    value={editData.advance_amount}
                    onChange={(event) => setEditData({ ...editData, advance_amount: Number(event.target.value) })}
                    className="h-11 rounded-xl bg-sunken font-black tabular-nums text-warning-content"
                  />
                </Field>
                <Field label={t("payroll.fieldPayment")}>
                  <Select
                    value={editData.payment_method}
                    onValueChange={(value) => setEditData({ ...editData, payment_method: value })}
                  >
                    <SelectTrigger className="h-11 rounded-xl bg-sunken font-black">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PAYMENT_METHODS.map((method) => (
                        <SelectItem key={method} value={method}>
                          {t(`payroll.method_${method}`)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              </div>

              <Field label={t("payroll.fieldNotes")}>
                <textarea
                  rows={2}
                  value={editData.notes}
                  onChange={(event) => setEditData({ ...editData, notes: event.target.value })}
                  className={TEXTAREA_CLASS}
                  placeholder={t("payroll.editReasonPlaceholder")}
                />
              </Field>

              {deductionExceeds ? (
                <div
                  role="alert"
                  className="flex items-center gap-2 rounded-2xl border border-danger-line bg-danger-bg px-3 py-2 text-xs font-black text-danger-content"
                >
                  <AlertCircle size={14} aria-hidden /> {t("payroll.deductionsExceedNote")}
                </div>
              ) : null}

              <div className="flex items-center justify-between gap-3 rounded-2xl bg-content p-4 text-canvas shadow-inner-top">
                <div>
                  <span className="block text-[10px] font-black uppercase tracking-[0.16em] text-canvas/60">{t("payroll.netNewLabel")}</span>
                  <span className="text-[10px] font-bold text-canvas/45">{t("payroll.netDerivedNote")}</span>
                </div>
                <span className="text-xl font-black tabular-nums" dir="ltr">
                  {money.format(editedNetSalary)}
                </span>
              </div>
            </div>
          ) : null}

          <DialogFooter className="shrink-0 gap-2 border-t border-line bg-sunken/50 p-4 sm:px-6">
            <Button variant="outline" onClick={closeEditModal} className="h-11 flex-1 rounded-xl font-black">
              {t("payroll.cancelDialog")}
            </Button>
            <Button
              onClick={handleSaveEdit}
              disabled={isSavingEdit || deductionExceeds}
              className="h-11 flex-1 rounded-xl bg-accent font-black text-white hover:bg-accent-strong"
            >
              {isSavingEdit ? t("payroll.saveLoading") : t("payroll.approveEdit")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Single payment */}
      <Dialog open={isPayModalOpen} onOpenChange={setIsPayModalOpen}>
        <DialogContent className="max-w-md overflow-hidden rounded-3xl border-line bg-raised p-0 text-content">
          <DialogHeader className="border-b-0 bg-success p-5 text-start text-white dark:text-zinc-950 sm:p-6">
            <DialogTitle className="flex items-center gap-2 font-display text-lg font-black text-white dark:text-zinc-950">
              <Banknote size={18} aria-hidden /> {t("payroll.payTitle")}
            </DialogTitle>
            <DialogDescription className="text-xs font-bold text-white/85 dark:text-zinc-950/75">{t("payroll.payDesc")}</DialogDescription>
          </DialogHeader>

          <div className="space-y-4 bg-raised p-5 sm:p-6">
            {selectedRecord ? (
              <dl className="space-y-2 rounded-2xl border border-line bg-sunken p-4">
                <div className="flex items-center justify-between gap-3 text-sm">
                  <dt className="font-bold text-content-secondary">{t("payroll.employeeField")}</dt>
                  <dd className="truncate font-black text-content">
                    {String(selectedRecord.employee_name_snapshot || "—")}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3 text-sm">
                  <dt className="font-bold text-content-secondary">{t("payroll.advanceShort")}</dt>
                  <dd className="font-black tabular-nums text-warning-content" dir="ltr">
                    -{money.format(selectedRecord.advance_amount)}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3 border-t border-line pt-2">
                  <dt className="text-xs font-bold text-content-secondary">{t("payroll.netLabel")}</dt>
                  <dd className="text-lg font-black tabular-nums text-success-content" dir="ltr">
                    {money.format(selectedRecord.net_salary)}
                  </dd>
                </div>
              </dl>
            ) : null}

            <div className="space-y-1.5">
              <label htmlFor="payroll-pay-method" className="text-[10px] font-black uppercase tracking-[0.14em] text-content-tertiary">
                {t("payroll.payMethodLabel")}
              </label>
              <Select value={payData.payment_method} onValueChange={(value) => setPayData({ ...payData, payment_method: value })}>
                <SelectTrigger id="payroll-pay-method" className="h-11 rounded-xl bg-sunken font-black">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PAYMENT_METHODS.map((method) => (
                    <SelectItem key={method} value={method}>
                      {t(`payroll.method_${method}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <p className="flex items-start gap-2 rounded-2xl border border-success-line bg-success-bg px-3 py-2 text-[11px] font-bold leading-relaxed text-success-content">
              <Wallet size={14} className="mt-0.5 shrink-0" aria-hidden />
              {t("payroll.payLedgerNote")}
            </p>
          </div>

          <DialogFooter className="gap-2 border-t border-line bg-sunken/50 p-4 sm:px-6">
            <Button variant="outline" onClick={() => setIsPayModalOpen(false)} className="h-11 flex-1 rounded-xl font-black">
              {t("payroll.closeModal")}
            </Button>
            <Button
              onClick={handlePay}
              disabled={isPaying}
              className="h-11 flex-1 rounded-xl bg-success font-black text-white hover:bg-success/85 focus-visible:ring-accent-500/60 dark:text-zinc-950"
            >
              {isPaying ? <Loader2 size={15} className="me-2 animate-spin" aria-hidden /> : null}
              {t("payroll.confirmPay")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Bulk payment — the whole batch is committed atomically by the API. */}
      <Dialog open={isBulkPayModalOpen} onOpenChange={setIsBulkPayModalOpen}>
        <DialogContent className="max-w-lg overflow-hidden rounded-3xl border-line bg-raised p-0 text-content">
          <DialogHeader className="border-b-0 bg-success p-5 text-start text-white dark:text-zinc-950 sm:p-6">
            <DialogTitle className="flex items-center gap-2 font-display text-lg font-black text-white dark:text-zinc-950">
              <Users size={18} aria-hidden /> {t("payroll.bulkPayTitle")}
            </DialogTitle>
            <DialogDescription className="text-xs font-bold text-white/85 dark:text-zinc-950/75">{t("payroll.bulkPayDesc")}</DialogDescription>
          </DialogHeader>

          <div className="space-y-4 bg-raised p-5 sm:p-6">
            <div className="rounded-2xl bg-content p-4 text-canvas">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-[10px] font-black uppercase tracking-[0.16em] text-canvas/60">
                    {t("payroll.bulkPayCount", { count: selectedRows.length })}
                  </div>
                  <div className="mt-1 text-2xl font-black tabular-nums" dir="ltr">
                    {money.format(selectedTotal)}
                  </div>
                </div>
                <CheckCircle2 size={34} className="text-canvas/55" aria-hidden />
              </div>
            </div>

            <div className="max-h-44 space-y-1 overflow-y-auto rounded-2xl border border-line p-2">
              {selectedRows.map((row) => (
                <div key={String(row.id)} className="flex items-center justify-between gap-3 rounded-xl px-2 py-1.5 text-xs transition-colors hover:bg-sunken/50">
                  <span className="truncate font-bold text-content">{String(row.employee_name_snapshot || "—")}</span>
                  <span className="shrink-0 font-black tabular-nums text-content-secondary" dir="ltr">
                    {money.format(row.net_salary)}
                  </span>
                </div>
              ))}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="payroll-bulk-pay-method" className="text-[10px] font-black uppercase tracking-[0.14em] text-content-tertiary">
                {t("payroll.payMethodLabel")}
              </label>
              <Select value={payData.payment_method} onValueChange={(value) => setPayData({ ...payData, payment_method: value })}>
                <SelectTrigger id="payroll-bulk-pay-method" className="h-11 rounded-xl bg-sunken font-black">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PAYMENT_METHODS.map((method) => (
                    <SelectItem key={method} value={method}>
                      {t(`payroll.method_${method}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <p className="flex items-start gap-2 rounded-2xl border border-warning-line bg-warning-bg px-3 py-2 text-[11px] font-bold leading-relaxed text-warning-content">
              <ShieldCheck size={14} className="mt-0.5 shrink-0" aria-hidden />
              {t("payroll.bulkPayAtomicNote")}
            </p>
          </div>

          <DialogFooter className="gap-2 border-t border-line bg-sunken/50 p-4 sm:px-6">
            <Button variant="outline" onClick={() => setIsBulkPayModalOpen(false)} className="h-11 flex-1 rounded-xl font-black">
              {t("payroll.cancelDialog")}
            </Button>
            <Button
              onClick={confirmBulkPay}
              disabled={bulkPaying || selectedRows.length === 0}
              className="h-11 flex-1 rounded-xl bg-success font-black text-white hover:bg-success/85 focus-visible:ring-accent-500/60 dark:text-zinc-950"
            >
              {bulkPaying ? <Loader2 size={15} className="me-2 animate-spin" aria-hidden /> : null}
              {t("payroll.bulkPayConfirm", { count: selectedRows.length })}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* New advance */}
      <Dialog open={isAdvanceModalOpen} onOpenChange={setIsAdvanceModalOpen}>
        <DialogContent className="max-w-lg overflow-hidden rounded-3xl border-line bg-raised p-0 text-content">
          <DialogHeader className="border-b-0 bg-danger p-5 text-start text-white dark:text-zinc-950 sm:p-6">
            <DialogTitle className="flex items-center gap-2 font-display text-lg font-black text-white dark:text-zinc-950">
              <MinusCircle size={18} aria-hidden /> {t("payroll.advanceTitle")}
            </DialogTitle>
            <DialogDescription className="text-xs font-bold text-white/85 dark:text-zinc-950/75">{t("payroll.advanceDesc")}</DialogDescription>
          </DialogHeader>

          <div className="space-y-4 bg-raised p-5 sm:p-6">
            <Field label={t("payroll.employeeField")}>
              <Select
                value={String(advanceData.employee_id)}
                onValueChange={(value) => setAdvanceData({ ...advanceData, employee_id: value })}
              >
                <SelectTrigger className="h-11 rounded-xl bg-sunken font-black">
                  <SelectValue placeholder={t("payroll.selectEmployee")} />
                </SelectTrigger>
                <SelectContent>
                  {employees.map((employee) => (
                    <SelectItem key={String(employee.id)} value={String(employee.id)}>
                      {String(employee.full_name || employee.fullName || "—")} (
                      {String(employee.job_title || employee.jobTitle || "")})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>

            {selectedEmployeeAdvance > 0 ? (
              <div className="flex items-center justify-between gap-3 rounded-2xl border border-warning-line bg-warning-bg px-3 py-2">
                <span className="text-[11px] font-bold text-warning-content">{t("payroll.pendingAdvanceFor")}</span>
                <span className="text-xs font-black tabular-nums text-warning-content" dir="ltr">
                  {money.format(selectedEmployeeAdvance)}
                </span>
              </div>
            ) : null}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label={t("payroll.amountField")}>
                <Input
                  type="number"
                  min={1}
                  value={advanceData.amount}
                  onChange={(event) => setAdvanceData({ ...advanceData, amount: event.target.value })}
                  className="h-11 rounded-xl bg-sunken font-mono text-lg font-black tabular-nums"
                  placeholder="0.00"
                />
              </Field>
              <Field label={t("payroll.advanceDateField")}>
                <Input
                  type="date"
                  value={advanceData.advance_date}
                  onChange={(event) => setAdvanceData({ ...advanceData, advance_date: event.target.value })}
                  className="h-11 rounded-xl bg-sunken font-black tabular-nums"
                />
              </Field>
            </div>

            <Field label={t("payroll.fieldNotes")}>
              <textarea
                rows={2}
                value={advanceData.description}
                onChange={(event) => setAdvanceData({ ...advanceData, description: event.target.value })}
                className={TEXTAREA_CLASS}
                placeholder={t("payroll.advanceReasonPlaceholder")}
              />
            </Field>

            <p className="flex items-start gap-2 rounded-2xl border border-danger-line bg-danger-bg px-3 py-2 text-[11px] font-bold leading-relaxed text-danger-content">
              <Banknote size={14} className="mt-0.5 shrink-0" aria-hidden />
              {t("payroll.advanceCashNote")}
            </p>
          </div>

          <DialogFooter className="gap-2 border-t border-line bg-sunken/50 p-4 sm:px-6">
            <Button
              variant="outline"
              onClick={() => setIsAdvanceModalOpen(false)}
              className="h-11 flex-1 rounded-xl font-black"
            >
              {t("payroll.cancelDialog")}
            </Button>
            <Button
              onClick={handleCreateAdvance}
              disabled={isSavingAdvance || !advanceData.employee_id || toNumber(advanceData.amount) <= 0}
              className="h-11 flex-1 rounded-xl bg-danger font-black text-white hover:bg-danger/85 focus-visible:ring-accent-500/60 dark:text-zinc-950"
            >
              {isSavingAdvance ? t("payroll.saveLoading") : t("payroll.approveAdvance")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Expected net / discipline analysis */}
      <Dialog open={isExpectedModalOpen} onOpenChange={setIsExpectedModalOpen}>
        <DialogContent className="max-w-lg overflow-hidden rounded-3xl border-line bg-raised p-0 text-content">
          <DialogHeader className="border-b-0 bg-info p-5 text-start text-white dark:text-zinc-950 sm:p-6">
            <DialogTitle className="flex items-center gap-2 font-display text-lg font-black text-white dark:text-zinc-950">
              <ShieldCheck size={16} aria-hidden /> {t("payroll.analysisTitle")}
            </DialogTitle>
            <DialogDescription className="text-xs font-bold text-white/85 dark:text-zinc-950/75">{t("payroll.analysisDesc")}</DialogDescription>
          </DialogHeader>

          {expectedLoading ? (
            <div className="flex items-center justify-center gap-2 bg-raised py-16 text-xs font-bold text-content-secondary" role="status" aria-live="polite">
              <Loader2 size={16} className="animate-spin" aria-hidden /> {t("payroll.expectedNetLoading")}
            </div>
          ) : expectedData ? (
            <div className="space-y-4 bg-raised p-5 sm:p-6">
              {expectedData.employee_name ? (
                <div className="text-sm font-black text-content">{expectedData.employee_name}</div>
              ) : null}
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-2xl border border-line bg-sunken p-4">
                  <div className="text-[10px] font-black uppercase tracking-[0.14em] text-content-tertiary">{t("payroll.attendanceRate")}</div>
                  <div className="mt-1 text-2xl font-black tabular-nums text-content">{expectedData.metrics?.attendance_percent ?? 0}%</div>
                </div>
                <div className="rounded-2xl border border-line bg-sunken p-4">
                  <div className="text-[10px] font-black uppercase tracking-[0.14em] text-content-tertiary">{t("payroll.absence")}</div>
                  <div className="mt-1 text-2xl font-black tabular-nums text-danger-content">
                    {expectedData.metrics?.missed_days ?? 0} {t("payroll.daysUnit")}
                  </div>
                </div>
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-3 rounded-2xl border border-success-line bg-success-bg p-3">
                  <span className="text-sm font-bold text-success-content">{t("payroll.attendanceBonus")}</span>
                  <span className="font-black tabular-nums text-success-content" dir="ltr">
                    +{money.format(expectedData.attendance_bonus ?? 0)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3 rounded-2xl border border-info-line bg-info-bg p-3">
                  <span className="text-sm font-bold text-info-content">{t("payroll.disciplineBonus")}</span>
                  <span className="font-black tabular-nums text-info-content" dir="ltr">
                    +{money.format(expectedData.discipline_bonus ?? 0)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3 rounded-2xl border border-danger-line bg-danger-bg p-3">
                  <span className="text-sm font-bold text-danger-content">{t("payroll.absenceDeduction")}</span>
                  <span className="font-black tabular-nums text-danger-content" dir="ltr">
                    -{money.format(expectedData.auto_deduction ?? 0)}
                  </span>
                </div>
                {(expectedData.social_insurance_amount ?? 0) > 0 && (
                  <div className="flex items-center justify-between gap-3 rounded-2xl border border-danger-line bg-danger-bg p-3">
                    <span className="text-sm font-bold text-danger-content">{t("payroll.socialInsurance")}</span>
                    <span className="font-black tabular-nums text-danger-content" dir="ltr">
                      -{money.format(expectedData.social_insurance_amount ?? 0)}
                    </span>
                  </div>
                )}
                {(expectedData.income_tax_amount ?? 0) > 0 && (
                  <div className="flex items-center justify-between gap-3 rounded-2xl border border-danger-line bg-danger-bg p-3">
                    <span className="text-sm font-bold text-danger-content">{t("payroll.incomeTax")}</span>
                    <span className="font-black tabular-nums text-danger-content" dir="ltr">
                      -{money.format(expectedData.income_tax_amount ?? 0)}
                    </span>
                  </div>
                )}
              </div>
              <div className="flex items-center justify-between gap-3 rounded-2xl bg-content p-4 text-canvas">
                <span className="text-xs font-bold text-canvas/60">{t("payroll.expectedNet")}</span>
                <span className="text-xl font-black tabular-nums" dir="ltr">
                  {money.format(expectedData.net_salary ?? 0)}
                </span>
              </div>
            </div>
          ) : (
            <div className="bg-raised py-14 text-center text-xs font-bold text-content-secondary">{t("payroll.expectedNetFailed")}</div>
          )}

          <DialogFooter className="border-t border-line bg-sunken/50 p-4 sm:px-6">
            <Button
              variant="outline"
              onClick={() => setIsExpectedModalOpen(false)}
              className="h-11 w-full rounded-xl font-black"
            >
              {t("payroll.closeModal")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export { Field };
