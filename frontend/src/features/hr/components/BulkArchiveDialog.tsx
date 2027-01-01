import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertTriangle, Archive } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ARCHIVE_REASON_VALUES, FIELD_LABEL_CLASS } from "@/features/hr/utils/constants";
import { archiveReasonLabel } from "@/features/hr/utils/helpers";
import type { ArchiveForm } from "@/features/hr/types";
import type { EmployeeRecord } from "@/types/employee";

const NO_REASON = "none";

/**
 * Archive several people with one reason and one last-working-day.
 *
 * The single-employee dialog reads a server-side impact report per person;
 * in bulk there is no per-person report to show, so the dialog states the
 * blast radius plainly (how many rows, login closed, visibility kept) and
 * the caller reports back how many actually failed — those stay selected
 * in the parent and this dialog re-renders with just them.
 */
export default function BulkArchiveDialog({
  open,
  onOpenChange,
  targets,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  targets: EmployeeRecord[];
  /** Resolves with the number of employees that could not be archived. */
  onConfirm: (form: ArchiveForm) => Promise<number>;
}) {
  const { t } = useTranslation("owner");
  const [reason, setReason] = useState("");
  const [effectiveDate, setEffectiveDate] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [failedCount, setFailedCount] = useState(0);

  useEffect(() => {
    if (open) {
      setReason("");
      setEffectiveDate("");
      setFailedCount(0);
    }
  }, [open]);

  const handleConfirm = async () => {
    if (submitting || targets.length === 0) return;
    setSubmitting(true);
    setFailedCount(0);
    try {
      const failures = await onConfirm({ reason, effectiveDate });
      if (failures === 0) {
        onOpenChange(false);
      } else {
        setFailedCount(failures);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !submitting && onOpenChange(next)}>
      <DialogContent className="rounded-2xl border-line bg-raised p-6 shadow-premium sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg font-black text-content">
            <Archive size={18} className="text-danger" aria-hidden="true" />
            {t("hr.bulkArchiveTitle", { count: targets.length })}
          </DialogTitle>
          <DialogDescription className="text-sm font-medium leading-relaxed text-content-secondary">
            {t("hr.bulkArchiveDesc")}
          </DialogDescription>
        </DialogHeader>

        {failedCount > 0 && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-danger-line bg-danger-bg px-3.5 py-3 text-xs font-bold text-danger"
          >
            <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
            {t("hr.bulkArchiveFailed", { count: failedCount })}
          </div>
        )}

        <div className="space-y-4">
          <div>
            <span className={FIELD_LABEL_CLASS}>{t("hr.archiveLastDay")}</span>
            <Input
              type="date"
              value={effectiveDate}
              onChange={(e) => setEffectiveDate(e.target.value)}
              className="mt-1.5 h-11 rounded-xl border-line bg-sunken px-3 text-sm font-semibold text-content focus-visible:border-accent focus-visible:bg-raised"
            />
            <p className="mt-1.5 text-xs font-medium text-content-tertiary">
              {t("hr.archiveLastDayHint")}
            </p>
          </div>
          <div>
            <span className={FIELD_LABEL_CLASS}>{t("hr.archiveReason")}</span>
            <Select
              value={reason || NO_REASON}
              onValueChange={(value) => setReason(value === NO_REASON ? "" : value)}
            >
              <SelectTrigger className="mt-1.5 h-11 rounded-xl border-line bg-sunken px-3 text-sm font-semibold text-content focus:border-accent focus:bg-raised">
                <SelectValue placeholder={t("hr.archiveReasonPlaceholder")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_REASON}>{t("hr.archiveReasonNone")}</SelectItem>
                {ARCHIVE_REASON_VALUES.map((value) => (
                  <SelectItem key={value} value={value}>
                    {archiveReasonLabel(value, t)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="mt-1.5 text-xs font-medium text-content-tertiary">
              {t("hr.archiveReasonHint")}
            </p>
          </div>
        </div>

        <DialogFooter className="gap-2 sm:gap-0">
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={submitting}
            className="h-11 rounded-xl px-5 text-sm font-bold"
          >
            {t("hr.cancel")}
          </Button>
          <Button
            onClick={() => void handleConfirm()}
            disabled={submitting || targets.length === 0}
            className="h-11 rounded-xl border-danger-line px-5 text-sm font-bold text-danger hover:bg-danger-bg"
            variant="outline"
          >
            <Archive size={16} className="ms-1.5" aria-hidden="true" />
            {t("hr.bulkArchive")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
