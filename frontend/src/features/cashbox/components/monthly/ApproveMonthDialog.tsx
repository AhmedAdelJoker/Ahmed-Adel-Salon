import { Lock, RefreshCw, ShieldCheck } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatMoneyExact } from "@/lib/core/utils";

import { SummaryCell } from "./MonthlyFigures";
import type { Translator } from "./types";

/**
 * The month-approval confirmation dialog.
 *
 * Fully controlled: the container owns `open`/`notes`/the submit handler, so
 * the reset-on-close and success semantics stay where the money-approval state
 * lives. The dialog only renders the summary, the notes field and the two
 * actions.
 */
export function ApproveMonthDialog({
  open,
  onOpenChange,
  notes,
  onNotesChange,
  onConfirm,
  approving,
  display,
  monthLabel,
  t,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  notes: string;
  onNotesChange: (notes: string) => void;
  onConfirm: () => void;
  approving: boolean;
  display: { opening: number; remaining: number; in: number; out: number };
  monthLabel: string;
  t: Translator;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => { onOpenChange(next); if (!next) onNotesChange(""); }}>
      <DialogContent className="max-w-md overflow-hidden rounded-2xl bg-raised p-0">
        <div aria-hidden className="h-1 w-full bg-accent-600" />
        <DialogHeader className="p-5 pb-3 text-center">
          <span aria-hidden className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-xl border border-accent-500/25 bg-accent-500/10 text-content-accent">
            <Lock size={20} />
          </span>
          <DialogTitle className="text-title-lg font-black text-content">{t("cashbox.monthlyApproveTitle")}</DialogTitle>
          <DialogDescription className="text-body-sm leading-relaxed text-content-secondary">
            {t("cashbox.monthlyApproveDesc", { month: monthLabel })}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3 px-5">
          <div className="grid grid-cols-2 gap-2 text-body-sm">
            <SummaryCell label={t("cashbox.monthlyOpening")} value={formatMoneyExact(display.opening)} />
            <SummaryCell label={t("cashbox.monthlyRemaining")} value={formatMoneyExact(display.remaining)} strong />
            <SummaryCell label={t("cashbox.tabIn")} value={formatMoneyExact(display.in)} tone="success" />
            <SummaryCell label={t("cashbox.tabOut")} value={formatMoneyExact(display.out)} tone="danger" />
          </div>
          <div className="flex items-start gap-2 rounded-xl border border-line bg-sunken/60 p-2.5 text-body-xs font-bold leading-relaxed text-content-secondary">
            <ShieldCheck size={13} aria-hidden className="mt-0.5 shrink-0 text-content-accent" />
            <span>{t("cashbox.monthlyApproveNote")}</span>
          </div>
          <div>
            <label htmlFor="cashbox-approve-notes" className="mb-1 block text-label-sm font-black text-content-tertiary">
              {t("cashbox.monthlyApproveNotes")}
            </label>
            <textarea
              id="cashbox-approve-notes"
              value={notes}
              onChange={(event) => onNotesChange(event.target.value)}
              maxLength={500}
              placeholder={t("cashbox.monthlyApproveNotesPlaceholder")}
              className="h-16 w-full resize-none rounded-xl border border-line bg-sunken/60 p-2.5 text-body-sm text-content outline-none transition-colors placeholder:text-content-tertiary focus:border-accent-600 focus-visible:ring-2 focus-visible:ring-accent-500/40"
            />
          </div>
        </div>
        <DialogFooter className="flex gap-2 p-4">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} className="h-11 flex-1 rounded-xl text-body-xs">
            {t("cashbox.cancel")}
          </Button>
          <Button type="button" variant="success" onClick={() => void onConfirm()} disabled={approving} className="h-11 flex-1 gap-1.5 rounded-xl bg-success-content text-[12px] text-content-inverse">
            {approving ? <RefreshCw size={13} className="animate-spin" aria-hidden /> : <ShieldCheck size={13} aria-hidden />}
            {approving ? t("cashbox.submitting") : t("cashbox.monthlyApproveConfirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
