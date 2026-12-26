import { CalendarDays, ChevronLeft, ChevronRight, ListFilter, Lock, Printer, ShieldCheck } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { CashboxMonthReport } from "@/types/cashbox";

import type { Translator } from "./types";

function StatusBadge({ status, t }: { status: string; t: Translator }) {
  // A month with no loaded report yet (loading or a failed fetch) is not a
  // "future month" - claim nothing until the report says something.
  if (status === "loading") return null;
  if (status === "approved") return <Badge variant="success" className="gap-1 rounded-full border-success-line px-2.5 py-1 text-[10px] font-black"><ShieldCheck size={11} aria-hidden />{t("cashbox.monthlyApproved")}</Badge>;
  if (status === "ready") return <Badge variant="warning" className="gap-1 rounded-full border-warning-line px-2.5 py-1 text-[10px] font-black text-warning-content"><Lock size={11} aria-hidden />{t("cashbox.monthlyReady")}</Badge>;
  if (status === "current") return <Badge variant="outline" className="gap-1 rounded-full border-line bg-raised px-2.5 py-1 text-[10px] font-black text-content-secondary"><CalendarDays size={11} aria-hidden />{t("cashbox.monthlyInProgress")}</Badge>;
  return <Badge variant="outline" className="rounded-full border-line bg-raised px-2.5 py-1 text-[10px] font-black text-content-secondary">{t("cashbox.monthlyFuture")}</Badge>;
}

/**
 * The monthly statement's header: title, month stepper, status badge and the
 * ledger/print actions. The icon direction follows the interface (a time axis
 * that runs right-to-left reads backwards), and every action is disabled until
 * a report exists.
 */
export function MonthlyHeader({
  monthLabel,
  status,
  loading,
  canGoOlder,
  canGoNewer,
  onOlder,
  onNewer,
  report,
  onViewTransactions,
  onPrint,
  isRtl,
  t,
}: {
  monthLabel: string;
  status: string;
  loading: boolean;
  canGoOlder: boolean;
  canGoNewer: boolean;
  onOlder: () => void;
  onNewer: () => void;
  report: CashboxMonthReport | null;
  onViewTransactions: (start: string) => void;
  onPrint: () => void;
  isRtl: boolean;
  t: Translator;
}) {
  const OlderIcon = isRtl ? ChevronRight : ChevronLeft;
  const NewerIcon = isRtl ? ChevronLeft : ChevronRight;

  return (
    <header className="flex flex-col gap-3 border-b border-line px-4 py-4 sm:px-5 lg:flex-row lg:items-center lg:justify-between">
      <div className="min-w-0">
        <p className="text-[11px] font-black uppercase tracking-[0.18em] text-content-tertiary">
          {t("cashbox.monthlySubtitle")}
        </p>
        <h2 className="mt-1 font-display text-title-lg font-bold text-content sm:text-display-sm">
          {t("cashbox.monthlyTitle")}
        </h2>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1 rounded-xl border border-line bg-sunken/40 p-1">
          <Button type="button" variant="ghost" size="icon" onClick={onOlder} disabled={!canGoOlder || loading} className="h-10 w-10 rounded-lg" aria-label={t("cashbox.monthlyOlder")}>
            <OlderIcon size={15} aria-hidden />
          </Button>
          <span className="min-w-[9rem] px-2 text-center text-body-sm font-bold text-content" dir="auto">
            {monthLabel}
          </span>
          <Button type="button" variant="ghost" size="icon" onClick={onNewer} disabled={!canGoNewer || loading} className="h-10 w-10 rounded-lg" aria-label={t("cashbox.monthlyNewer")}>
            <NewerIcon size={15} aria-hidden />
          </Button>
        </div>

        <StatusBadge status={status} t={t} />

        <Button type="button" variant="outline" size="sm" onClick={() => report && onViewTransactions(report.start_date)} disabled={!report} className="h-10 gap-1.5 rounded-xl px-3 text-body-xs">
          <ListFilter size={14} aria-hidden /> {t("cashbox.monthlyViewLedger")}
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={onPrint} disabled={!report} className="h-10 gap-1.5 rounded-xl px-3 text-body-xs" aria-label={t("cashbox.monthlyPrint")}>
          <Printer size={14} aria-hidden /> <span className="hidden sm:inline">{t("cashbox.monthlyPrint")}</span>
        </Button>
      </div>
    </header>
  );
}
