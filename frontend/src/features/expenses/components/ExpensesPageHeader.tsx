import {
  Landmark,
  CalendarRange,
  Plus,
  Download,
  Printer,
  Archive,
  RefreshCw,
  Loader2,
} from "lucide-react";
import { PageHeader } from "@/components/shared/PremiumUI";
import { Button } from "@/components/ui/button";
import { useTranslation } from "react-i18next";
import { getIntlLocale } from "@/lib/format/locale";
import { parseDayKey } from "@/lib/format/salonTime";

interface ExpensesPageHeaderProps {
  dateFrom: string;
  dateTo: string;
  exporting?: boolean;
  onAdd: () => void;
  onExport: () => void;
  canExport: boolean;
  onPrintStatement: () => void;
  /** The statement fetch/print is running: disable the button instead of double-firing it. */
  printing?: boolean;
  onArchive: () => void;
  onRefresh: () => void;
}

/**
 * The expenses command header: shared `PageHeader` in the Royal OS idiom
 * (eyebrow badge · display title · contextual period), with one cohesive
 * action group. The accent-filled "add expense" CTA is the only loud control
 * — everything else is outline/ghost so the primary action is obvious.
 */
export function ExpensesPageHeader({
  dateFrom,
  dateTo,
  exporting = false,
  onAdd,
  onExport,
  canExport,
  onPrintStatement,
  printing = false,
  onArchive,
  onRefresh,
}: ExpensesPageHeaderProps) {
  const { t, i18n } = useTranslation("owner");
  const locale = getIntlLocale(i18n.resolvedLanguage || i18n.language || "ar");

  const fmtDay = (iso: string) => {
    const d = parseDayKey(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return new Intl.DateTimeFormat(locale, {
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(d);
  };

  const periodParts: string[] = [];
  if (dateFrom) periodParts.push(`${t("expenses.from")} ${fmtDay(dateFrom)}`);
  if (dateTo) periodParts.push(`${t("expenses.to")} ${fmtDay(dateTo)}`);
  const period = periodParts.length
    ? periodParts.join(" · ")
    : t("expenses.chipAllTime");

  return (
    <PageHeader
      icon={Landmark}
      badge={t("expenses.badge")}
      title={t("expenses.title")}
      subtitle={
        <span className="flex max-w-xl flex-col gap-1.5">
          <span className="text-[13px] font-medium leading-relaxed text-content-secondary">
            {t("expenses.subtitle")}
          </span>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-black text-content-tertiary">
            <CalendarRange size={12} className="shrink-0 text-content-accent" aria-hidden="true" />
            <span className="tabular-nums">{period}</span>
          </span>
        </span>
      }
      actions={
        <div className="flex flex-wrap items-center gap-2">
          {/* Primary CTA — the only filled control in the group */}
          <Button
            onClick={onAdd}
            className="h-11 rounded-xl px-5 text-[12px] font-black shadow-accent"
          >
            <Plus size={16} className="me-1" aria-hidden="true" />
            {t("expenses.addExpense")}
          </Button>
          {canExport && (
            <Button
              variant="outline"
              onClick={onExport}
              disabled={exporting}
              className="h-11 rounded-xl px-4 text-[11px] font-black"
            >
              {exporting ? (
                <Loader2 size={15} className="me-1.5 animate-spin" aria-hidden="true" />
              ) : (
                <Download size={15} className="me-1.5" aria-hidden="true" />
              )}
              {t("expenses.export")}
            </Button>
          )}
          <Button
            variant="outline"
            onClick={onPrintStatement}
            disabled={printing}
            className="h-11 rounded-xl px-4 text-[11px] font-black"
          >
            <Printer size={15} className="me-1.5" aria-hidden="true" />
            {t("expenses.printStatement")}
          </Button>
          <Button
            variant="outline"
            onClick={onArchive}
            className="h-11 rounded-xl px-4 text-[11px] font-black"
          >
            <Archive size={15} className="me-1.5" aria-hidden="true" />
            {t("expenses.archive")}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={onRefresh}
            aria-label={t("expenses.refresh")}
            title={t("expenses.refresh")}
            className="h-11 w-11 rounded-xl border border-line bg-raised text-content-secondary hover:bg-sunken hover:text-content"
          >
            <RefreshCw size={15} aria-hidden="true" />
          </Button>
        </div>
      }
    />
  );
}
