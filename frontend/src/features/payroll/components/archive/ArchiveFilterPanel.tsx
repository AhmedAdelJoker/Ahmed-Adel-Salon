import type { Dispatch, ReactNode, SetStateAction } from "react";
import { useTranslation } from "react-i18next";
import { Filter, RotateCcw, Search, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PremiumCard } from "@/components/shared/PremiumUI";
import { cn } from "@/lib/core/utils";
import { getToday } from "@/lib/format/date";
import { PayrollDensityControl } from "@/features/payroll/components/PayrollDensityControl";
import { PayrollCurrencyControl } from "@/features/payroll/components/PayrollCurrencyControl";
import { ARCHIVE_LIMITS, ARCHIVE_MONTHS, ARCHIVE_STATUSES, type ArchiveFilters } from "@/features/payroll/archiveFilters";
import { archiveMonthLabel, archiveStatusLabel } from "@/features/payroll/archiveFormat";

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="text-[11px] font-black uppercase tracking-[0.14em] text-content-tertiary">{label}</span>
      {children}
    </label>
  );
}

/**
 * Filter panel of the payroll archive: year range, month, status, page size,
 * search and the quick-year chips. The 400 ms debounce stays in
 * `usePayrollArchiveFilters` - this panel only owns the draft input.
 */
export function ArchiveFilterPanel({
  filters,
  setFilters,
  qDraft,
  setQDraft,
  hasActiveFilters,
  yearOptions,
  onReset,
  loadedCount,
  total,
}: {
  filters: ArchiveFilters;
  setFilters: Dispatch<SetStateAction<ArchiveFilters>>;
  qDraft: string;
  setQDraft: (value: string) => void;
  hasActiveFilters: boolean;
  yearOptions: number[];
  onReset: () => void;
  loadedCount: number;
  total: number;
}) {
  const { t } = useTranslation("owner");
  const monthLabel = (v: unknown) => archiveMonthLabel(t, v);
  const statusLabel = (s: string) => archiveStatusLabel(t, s);

  const applyQuickYear = (mode: "current" | "all") => {
    const current = Number(getToday().slice(0, 4));
    if (mode === "current") {
      setFilters((p) => ({ ...p, start_year: current, end_year: current }));
    } else {
      setFilters((p) => ({ ...p, start_year: "all", end_year: "all" }));
    }
  };

  return (
    <PremiumCard noPadding className="overflow-hidden" animate={false}>
      <div className="space-y-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-inset text-content-accent">
              <Filter size={15} aria-hidden />
            </span>
            <div>
              <h2 className="text-sm font-black text-content">{t("payrollArch.filterTitle")}</h2>
              <p className="text-[11px] font-bold text-content-tertiary">{t("payrollArch.filterSubtitle")}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <PayrollDensityControl />
            <PayrollCurrencyControl />
            <div className="inline-flex rounded-xl border border-line bg-sunken p-1">
              <button
                type="button"
                aria-pressed={String(filters.start_year) === getToday().slice(0, 4) && String(filters.end_year) === getToday().slice(0, 4)}
                onClick={() => applyQuickYear("current")}
                className={cn(
                  "h-7 rounded-lg px-2.5 text-[11px] font-black transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500/60",
                  String(filters.start_year) === getToday().slice(0, 4) && String(filters.end_year) === getToday().slice(0, 4)
                    ? "bg-raised text-content-accent shadow-soft"
                    : "text-content-tertiary hover:text-content",
                )}
              >
                {getToday().slice(0, 4)}
              </button>
              <button
                type="button"
                aria-pressed={filters.start_year === "all" && filters.end_year === "all"}
                onClick={() => applyQuickYear("all")}
                className={cn(
                  "h-7 rounded-lg px-2.5 text-[11px] font-black transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500/60",
                  filters.start_year === "all" && filters.end_year === "all"
                    ? "bg-raised text-content-accent shadow-soft"
                    : "text-content-tertiary hover:text-content",
                )}
              >
                {t("payrollArch.all")}
              </button>
            </div>
            {hasActiveFilters ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={onReset}
                className="h-8 rounded-xl text-[11px] font-black text-content-secondary hover:text-content"
              >
                <RotateCcw size={12} className="me-1.5" aria-hidden />
                {t("payrollArch.resetFilters")}
              </Button>
            ) : null}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <Field label={t("payrollArch.fromYear")}>
            <Select
              value={String(filters.start_year)}
              onValueChange={(v) =>
                setFilters((p) => ({ ...p, start_year: v === "all" ? "all" : Number(v) }))
              }
            >
              <SelectTrigger aria-label={t("payrollArch.fromYear")} className="h-10 rounded-xl border-line bg-sunken font-black">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("payrollArch.all")}</SelectItem>
                {yearOptions.map((y) => (
                  <SelectItem key={y} value={String(y)}>
                    {y}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label={t("payrollArch.toYear")}>
            <Select
              value={String(filters.end_year)}
              onValueChange={(v) =>
                setFilters((p) => ({ ...p, end_year: v === "all" ? "all" : Number(v) }))
              }
            >
              <SelectTrigger aria-label={t("payrollArch.toYear")} className="h-10 rounded-xl border-line bg-sunken font-black">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("payrollArch.all")}</SelectItem>
                {yearOptions.map((y) => (
                  <SelectItem key={y} value={String(y)}>
                    {y}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label={t("payrollArch.month")}>
            <Select
              value={String(filters.period_month)}
              onValueChange={(v) =>
                setFilters((p) => ({ ...p, period_month: v === "all" ? "all" : Number(v) }))
              }
            >
              <SelectTrigger aria-label={t("payrollArch.month")} className="h-10 rounded-xl border-line bg-sunken font-black">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("payrollArch.allMonths")}</SelectItem>
                {ARCHIVE_MONTHS.map((n) => (
                  <SelectItem key={String(n)} value={String(n)}>
                    {monthLabel(n)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label={t("payrollArch.status")}>
            <Select value={filters.status} onValueChange={(v) => setFilters((p) => ({ ...p, status: v }))}>
              <SelectTrigger aria-label={t("payrollArch.status")} className="h-10 rounded-xl border-line bg-sunken font-black">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ARCHIVE_STATUSES.map((s) => (
                  <SelectItem key={s} value={s}>
                    {s === "all" ? t("payrollArch.all") : statusLabel(s)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label={t("payrollArch.fieldLimit")}>
            <Select
              value={String(filters.limit)}
              onValueChange={(v) => setFilters((p) => ({ ...p, limit: Number(v) }))}
            >
              <SelectTrigger aria-label={t("payrollArch.fieldLimit")} className="h-10 rounded-xl border-line bg-sunken font-black">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ARCHIVE_LIMITS.map((n) => (
                  <SelectItem key={n} value={String(n)}>
                    {t("payrollArch.perPage", { n })}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </div>

        <Field label={t("payrollArch.searchField")}>
          <div className="relative">
            <Search
              size={15}
              aria-hidden
              className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-content-tertiary"
            />
            <Input
              value={qDraft}
              onChange={(e) => setQDraft(e.target.value)}
              aria-label={t("payrollArch.searchField")}
              placeholder={t("payrollArch.searchPlaceholder")}
              className="h-10 rounded-xl border-line bg-sunken pe-9 ps-9 font-bold"
            />
            {qDraft ? (
              <button
                type="button"
                onClick={() => setQDraft("")}
                className="absolute end-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg border border-line bg-raised text-content-tertiary transition-colors hover:text-content focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500/60"
                aria-label={t("payrollArch.resetFilters")}
              >
                <X size={12} aria-hidden />
              </button>
            ) : null}
          </div>
        </Field>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold text-content-tertiary">
          <span>{t("payrollArch.autoUpdate")}</span>
          <span className="tabular-nums">{t("payrollArch.loadedCount", { loaded: loadedCount, total })}</span>
        </div>
      </div>
    </PremiumCard>
  );
}
