import { useEffect, useState } from "react";
import { FileText, Lock, Trash2, Unlock } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Loader } from "@/features/invoice-archive/components/ArchiveIcons";
import { formatDateParts } from "@/features/invoices";
import { formatCurrency } from "@/lib/core/utils";
import type { ArchiveMonth, MonthInvoice } from "@/features/invoice-archive/types";

function parseReopenDeadline(value: string | null | undefined) {
  if (!value) return null;
  const normalized = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(value)
    ? value
    : `${value.replace(" ", "T")}Z`;
  const date = new Date(normalized);
  return Number.isNaN(date.getTime()) ? null : date;
}

export interface CloseReopenDialogsProps {
  confirmClose: ArchiveMonth | null;
  confirmReopen: ArchiveMonth | null;
  closingMonth: string | null;
  reopeningMonth: string | null;
  onCancelClose: () => void;
  onCancelReopen: () => void;
  onConfirmClose: (key: string) => void;
  onConfirmReopen: (key: string, reason: string) => void;
}

export function CloseReopenDialogs({
  confirmClose,
  confirmReopen,
  closingMonth,
  reopeningMonth,
  onCancelClose,
  onCancelReopen,
  onConfirmClose,
  onConfirmReopen,
}: CloseReopenDialogsProps) {
  const [reopenReason, setReopenReason] = useState("");
  const reopenBusy = reopeningMonth === confirmReopen?.key;
  const cleanReopenReason = reopenReason.trim();
  const reopenReasonValid =
    cleanReopenReason.length >= 3 && cleanReopenReason.length <= 1000;
  const reopenDeadline = parseReopenDeadline(confirmReopen?.reopen_deadline);
  const reopenWindowOpen =
    confirmReopen?.reopen_allowed === true &&
    reopenDeadline !== null &&
    reopenDeadline.getTime() > Date.now();

  useEffect(() => {
    setReopenReason("");
  }, [confirmReopen]);

  return (
    <>
      <Dialog
        open={!!confirmClose}
        onOpenChange={(open) => !open && onCancelClose()}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-warning text-warning">
              <Lock size={26} />
            </div>
            <DialogTitle className="text-center text-lg font-black">
              قفل شهر {confirmClose?.label_ar || ""}
            </DialogTitle>
            <DialogDescription className="text-center text-[11px] font-bold leading-relaxed text-content-secondary">
              قفل الشهر يمنع أي تعديل على فواتيره (خصم، طريقة دفع، إلغاء) حتى
              تعيد فتحه للمراجعة. الفواتير الملغاة منفردة لا تتأثر.
            </DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-2 gap-2 rounded-2xl border border-line/60 bg-sunken/50 p-3 text-center">
            <div>
              <p className="text-[9px] font-bold text-content-secondary">فاتورة نهائية</p>
              <p className="mt-0.5 text-sm font-black tabular-nums text-content">
                {confirmClose?.invoice_count || 0}
              </p>
            </div>
            <div>
              <p className="text-[9px] font-bold text-content-secondary">ملغاة منفردة</p>
              <p className="mt-0.5 text-sm font-black tabular-nums text-red-500">
                {confirmClose?.voided_count || 0}
              </p>
            </div>
          </div>

          {confirmClose?.draft_count ? (
            <div className="flex items-start gap-2 rounded-xl border border-warning-line bg-warning p-3 text-[10px] font-bold leading-relaxed text-warning">
              <FileText size={13} className="mt-0.5 shrink-0" />
              يوجد {confirmClose.draft_count} مسودة في هذا الشهر. أكملها أو
              احذفها قبل القفل.
            </div>
          ) : (
            <p className="text-center text-[9px] font-bold text-content-secondary">
              لا توجد مسودات في هذا الشهر.
            </p>
          )}

          <DialogFooter className="flex-row-reverse gap-2">
            <Button
              variant="outline"
              className="h-10 flex-1 rounded-xl"
              onClick={() => onCancelClose()}
            >
              إلغاء
            </Button>
            <Button
              className="h-10 flex-1 rounded-xl bg-warning hover:bg-warning"
              onClick={() => confirmClose && onConfirmClose(confirmClose.key)}
              disabled={
                closingMonth === confirmClose?.key ||
                Boolean(confirmClose?.draft_count)
              }
            >
              {closingMonth === confirmClose?.key ? (
                <Loader className="ms-2 h-4 w-4 animate-spin" />
              ) : (
                <Lock size={14} className="ms-2" />
              )}
              تأكيد القفل
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!confirmReopen}
        onOpenChange={(open) => {
          if (!open && !reopenBusy) onCancelReopen();
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-accent-soft text-accent">
              <Unlock size={26} aria-hidden="true" />
            </div>
            <DialogTitle className="text-center text-lg font-black">
              إعادة فتح شهر {confirmReopen?.label_ar || ""}
            </DialogTitle>
            <DialogDescription className="text-center text-[11px] font-bold leading-relaxed text-content-secondary">
              إعادة الفتح متاحة للمالك أو المدير العام فقط، خلال 30 يومًا بالضبط
              من وقت قفل الشهر. سيُسجّل السبب في سجل التدقيق، وتبقى الفواتير
              الملغاة منفردة ملغاة.
            </DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-2 gap-2 rounded-2xl border border-line/60 bg-sunken/50 p-3 text-center">
            <div>
              <p className="text-[9px] font-bold text-content-secondary">
                فواتير الشهر
              </p>
              <p className="mt-0.5 text-sm font-black tabular-nums text-content">
                {confirmReopen?.invoice_count || 0}
              </p>
            </div>
            <div>
              <p className="text-[9px] font-bold text-content-secondary">
                آخر موعد لإعادة الفتح
              </p>
              <p className="mt-0.5 text-[11px] font-black tabular-nums text-content">
                {reopenDeadline ? (
                  <time dateTime={reopenDeadline.toISOString()}>
                    {formatDateParts(reopenDeadline.toISOString()).full}
                  </time>
                ) : (
                  "غير متاح"
                )}
              </p>
            </div>
          </div>

          {!reopenWindowOpen && (
            <div
              role="status"
              className="rounded-xl border border-danger/20 bg-danger-soft/40 p-3 text-center text-[10px] font-bold leading-relaxed text-danger"
            >
              {reopenDeadline
                ? "انتهت مهلة إعادة فتح الشهر؛ التصحيح يكون بقيد لاحق موثق."
                : "مهلة إعادة فتح الشهر غير متاحة؛ التصحيح يكون بقيد لاحق موثق."}
            </div>
          )}

          <div className="space-y-1.5">
            <label
              htmlFor="invoice-archive-reopen-reason"
              className="block text-[11px] font-black text-content"
            >
              سبب إعادة الفتح <span className="text-danger">*</span>
            </label>
            <textarea
              id="invoice-archive-reopen-reason"
              value={reopenReason}
              onChange={(event) => setReopenReason(event.target.value)}
              required
              minLength={3}
              maxLength={1000}
              rows={3}
              dir="auto"
              disabled={!reopenWindowOpen || reopenBusy}
              aria-invalid={reopenReason.length > 0 && !reopenReasonValid}
              aria-describedby={
                reopenReason.length > 0 && !reopenReasonValid
                  ? "invoice-archive-reopen-reason-hint invoice-archive-reopen-reason-error"
                  : "invoice-archive-reopen-reason-hint"
              }
              placeholder="مثال: مراجعة خطأ في احتساب خصم إحدى الفواتير"
              className="min-h-[88px] w-full resize-y rounded-xl border border-line/60 bg-raised px-3 py-2 text-xs font-bold leading-relaxed text-content placeholder:text-content-secondary/60 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20 disabled:opacity-60"
            />
            <div className="flex items-start justify-between gap-2 text-[9px] font-bold text-content-secondary">
              <p id="invoice-archive-reopen-reason-hint">
                اكتب سببًا واضحًا من 3 أحرف على الأقل، بحد أقصى 1000 حرف.
              </p>
              <span className="shrink-0 tabular-nums" dir="ltr">
                {reopenReason.length}/1000
              </span>
            </div>
            {reopenReason.length > 0 && !reopenReasonValid && (
              <p
                id="invoice-archive-reopen-reason-error"
                className="text-[10px] font-bold text-danger"
              >
                سبب إعادة الفتح يجب أن يكون من 3 إلى 1000 حرف.
              </p>
            )}
          </div>

          <DialogFooter className="flex-row-reverse gap-2">
            <Button
              variant="outline"
              className="h-11 flex-1 rounded-xl"
              onClick={() => onCancelReopen()}
              disabled={reopenBusy}
            >
              إلغاء
            </Button>
            <Button
              className="h-11 flex-1 rounded-xl bg-accent text-primary-foreground hover:bg-accent-strong"
              onClick={() =>
                confirmReopen &&
                onConfirmReopen(confirmReopen.key, reopenReason.trim())
              }
              disabled={reopenBusy || !reopenWindowOpen || !reopenReasonValid}
            >
              {reopenBusy ? (
                <Loader className="ms-2 h-4 w-4 animate-spin" />
              ) : (
                <Unlock size={14} className="ms-2" />
              )}
              تأكيد إعادة الفتح
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export interface DeleteDraftDialogProps {
  draft: MonthInvoice | null;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function DeleteDraftDialog({
  draft,
  busy,
  onCancel,
  onConfirm,
}: DeleteDraftDialogProps) {
  return (
    <Dialog open={!!draft} onOpenChange={(open) => !open && onCancel()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-red-50 text-red-600 dark:bg-red-900/30">
            <Trash2 size={26} />
          </div>
          <DialogTitle className="text-center text-lg font-black">
            حذف المسودة
          </DialogTitle>
          <DialogDescription className="text-center text-[11px] font-bold leading-relaxed text-content-secondary">
            المسودة {draft?.invoice_no || ""} بقيمة{" "}
            {draft ? formatCurrency(Number(draft.total_amount || 0)) : ""} سيتم
            حذفها نهائيًا. استخدم «إتمام» لو كانت الفاتورة صحيحة.          </DialogDescription>
        </DialogHeader>

        <DialogFooter className="flex-row-reverse gap-2">
          <Button
            variant="outline"
            className="h-10 flex-1 rounded-xl"
            onClick={onCancel}
          >
            إلغاء
          </Button>
          <Button
            className="h-10 flex-1 rounded-xl bg-red-600 hover:bg-red-700"
            onClick={onConfirm}
            disabled={busy}
          >
            {busy ? (
              <Loader className="ms-2 h-4 w-4 animate-spin" />
            ) : (
              <Trash2 size={14} className="ms-2" />
            )}
            حذف المسودة
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
