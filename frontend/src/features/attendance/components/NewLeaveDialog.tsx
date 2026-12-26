import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { EmployeeRecord, LeaveFormState } from "@/features/attendance/types";
import type { TranslateFn } from "@/features/attendance/utils/attendance";

/** New-leave dialog. Extracted from the page; form state stays page-owned. */
export default function NewLeaveDialog({
  open,
  onOpenChange,
  form,
  onFormChange,
  employees,
  onSubmit,
  t,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  form: LeaveFormState;
  onFormChange: (next: LeaveFormState) => void;
  employees: EmployeeRecord[];
  onSubmit: () => void;
  t: TranslateFn;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md rounded-2xl">
        <DialogHeader>
          <DialogTitle className="text-lg font-black">{t("attendance.newLeave")}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div>
            <label htmlFor="lv-emp" className="mb-1 block text-xs font-bold text-content-secondary">
              {t("attendance.employee")}
            </label>
            <Select value={form.employee_id} onValueChange={(v) => onFormChange({ ...form, employee_id: v })}>
              <SelectTrigger id="lv-emp" className="h-11 rounded-xl">
                <SelectValue placeholder={t("attendance.selectEmployeeLabel")} />
              </SelectTrigger>
              <SelectContent>
                {employees.map((emp) => (
                  <SelectItem key={emp.id} value={String(emp.id)}>
                    {emp.full_name || emp.name || `#${emp.id}`}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <label htmlFor="lv-type" className="mb-1 block text-xs font-bold text-content-secondary">
              {t("attendance.leaveType")}
            </label>
            <Select value={form.type} onValueChange={(v) => onFormChange({ ...form, type: v })}>
              <SelectTrigger id="lv-type" className="h-11 rounded-xl">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="vacation">{t("attendance.vacation")}</SelectItem>
                <SelectItem value="sick">{t("attendance.sick")}</SelectItem>
                <SelectItem value="other">{t("attendance.other")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="lv-from" className="mb-1 block text-xs font-bold text-content-secondary">
                {t("attendance.from")}
              </label>
              <Input id="lv-from" type="date" value={form.start_date} onChange={(e) => onFormChange({ ...form, start_date: e.target.value })} className="h-11 rounded-xl" />
            </div>
            <div>
              <label htmlFor="lv-to" className="mb-1 block text-xs font-bold text-content-secondary">
                {t("attendance.to")}
              </label>
              <Input id="lv-to" type="date" value={form.end_date} onChange={(e) => onFormChange({ ...form, end_date: e.target.value })} className="h-11 rounded-xl" />
            </div>
          </div>
          <div>
            <label htmlFor="lv-reason" className="mb-1 block text-xs font-bold text-content-secondary">
              {t("attendance.reason")}
            </label>
            <textarea
              id="lv-reason"
              value={form.reason}
              onChange={(e) => onFormChange({ ...form, reason: e.target.value })}
              className="mt-1 min-h-[88px] w-full rounded-xl border border-line bg-raised p-3 text-sm font-medium"
              placeholder={t("attendance.reasonPlaceholder")}
            />
          </div>
          <div className="flex gap-2 pt-1">
            <Button variant="outline" className="h-11 flex-1 rounded-xl" onClick={() => onOpenChange(false)}>
              {t("attendance.cancel")}
            </Button>
            <Button className="h-11 flex-1 rounded-xl" onClick={onSubmit}>
              {t("attendance.send")}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
