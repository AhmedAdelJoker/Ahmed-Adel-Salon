import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  LockKeyhole,
  RefreshCw,
  TrendingDown,
  TrendingUp,
  User,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn, formatCurrency, formatNumber } from "@/lib/core/utils";
import { useTranslation } from "react-i18next";
import api from "@/services/api";
import type { ExpenseCreatorOption } from "@/types/expenses";

interface MonthStat {
  month: number;
  count: number;
  amount: number;
}

interface ArchiveMonthGridProps {
  year: number;
  createdBy: string;
  creator: ExpenseCreatorOption | null;
  onYearChange: (year: number) => void;
  onSelectMonth: (year: number, month: number) => void;
  onYearDetail: (year: number) => void;
}

export function ArchiveMonthGrid({
  year,
  createdBy,
  creator,
  onYearChange,
  onSelectMonth,
  onYearDetail,
}: ArchiveMonthGridProps) {
  const { t } = useTranslation("owner");
  const [stats, setStats] = useState<Array<MonthStat | null>>(() =>
    Array.from({ length: 12 }, () => null),
  );
  const [lockedKeys, setLockedKeys] = useState<Set<string>>(new Set());
  const [prevYearTotal, setPrevYearTotal] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const creatorParams =
      createdBy !== "all" ? { created_by: Number(createdBy) } : {};
    setLoading(true);
    setStats(Array.from({ length: 12 }, () => null));
    setPrevYearTotal(null);

    // Phase 1: ONE aggregate call for the twelve buckets + the
    // previous-year comparison (was 13 requests: twelve `limit=1`
    // archive reads plus a full previous-year read).
    void api
      .get("/expenses/archive/months", {
        params: { year, ...creatorParams },
      })
      .then((response) => {
        if (cancelled) return;
        const months = Array.isArray(response.data?.months)
          ? response.data.months
          : [];
        setStats(
          Array.from({ length: 12 }, (_, index) => {
            const row = months.find(
              (month: { month?: number }) => Number(month.month) === index + 1,
            );
            return row
              ? {
                  month: index + 1,
                  count: Number(row.count ?? 0),
                  amount: Number(row.total ?? 0),
                }
              : null;
          }),
        );
        setPrevYearTotal(Number(response.data?.prev_year_total || 0));
        setLoading(false);
      })
      .catch(() => {
        if (!cancelled) setLoading(false);
      });

    void api
      .get("/expenses/months/locked")
      .then((response) => {
        if (!cancelled) {
          setLockedKeys(
            new Set(
              (Array.isArray(response.data) ? response.data : []).map(
                (month: { key: string }) => month.key,
              ),
            ),
          );
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [year, reloadKey, createdBy]);

  const availableStats = useMemo(
    () => stats.filter((stat): stat is MonthStat => stat !== null),
    [stats],
  );
  const complete = availableStats.length === 12;
  const totals = useMemo(
    () => ({
      count: availableStats.reduce((sum, stat) => sum + stat.count, 0),
      amount: availableStats.reduce((sum, stat) => sum + stat.amount, 0),
    }),
    [availableStats],
  );
  const max = Math.max(...availableStats.map((stat) => stat.amount), 1);

  return (
    <section
      className="space-y-4"
      aria-label={t("expensesArch.monthGridTitle")}
    >
      <div className="relative overflow-hidden rounded-2xl border border-accent/25 bg-gradient-to-br from-accent-strong via-accent to-accent-strong p-5 text-primary-foreground shadow-premium sm:p-6">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-28 start-[-12%] h-72 w-72 rounded-full bg-white/10 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-[0.07]"
          style={{
            backgroundImage:
              "radial-gradient(circle at 1px 1px, currentColor 1px, transparent 0)",
            backgroundSize: "20px 20px",
          }}
        />
        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-white/25 bg-white/15">
              <CalendarDays size={22} aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-lg font-black sm:text-xl">
                {t("expensesArch.monthGridTitle")}
              </h2>
              <p className="mt-0.5 max-w-xl text-xs font-bold text-white/80">
                {t("expensesArch.monthGridSubtitle")}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1 rounded-2xl border border-white/20 bg-white/10 p-1.5">
            <button
              type="button"
              onClick={() => onYearChange(year - 1)}
              aria-label={t("expensesArch.prevYear")}
              className="flex h-11 w-11 items-center justify-center rounded-xl transition-colors hover:bg-white/15"
            >
              <ChevronRight
                size={16}
                className="rtl:rotate-180"
                aria-hidden="true"
              />
            </button>
            <span className="min-w-[90px] text-center text-sm font-black tabular-nums">
              {t("expensesArch.yearLabel", { year })}
            </span>
            <button
              type="button"
              onClick={() => onYearChange(year + 1)}
              aria-label={t("expensesArch.nextYear")}
              className="flex h-11 w-11 items-center justify-center rounded-xl transition-colors hover:bg-white/15"
            >
              <ChevronLeft
                size={16}
                className="rtl:rotate-180"
                aria-hidden="true"
              />
            </button>
          </div>
        </div>
        <div className="relative mt-4 flex flex-wrap gap-2">
          <Badge className="rounded-full border-white/20 bg-white/10 text-[10px] font-black text-white">
            <TrendingUp size={11} className="me-1" aria-hidden="true" />
            <span dir="ltr">
              {loading || !complete ? "—" : formatCurrency(totals.amount)}
            </span>
          </Badge>
          <Badge className="rounded-full border-white/20 bg-white/10 text-[10px] font-black text-white">
            {loading || !complete
              ? "—"
              : t("expensesArch.opsCount", { count: totals.count })}
          </Badge>
          {creator && (
            <Badge className="inline-flex max-w-full items-center rounded-full border-white/20 bg-white/10 text-[10px] font-black text-white">
              <User size={11} className="me-1 shrink-0" aria-hidden="true" />
              <span className="truncate">
                {t("expensesArch.creatorFilterActive", {
                  name: creator.name || creator.username,
                })}
              </span>
              {creator.username && creator.username !== creator.name && (
                <span className="ms-1 shrink-0" dir="ltr">
                  ({creator.username})
                </span>
              )}
            </Badge>
          )}
          {!loading &&
            complete &&
            prevYearTotal !== null &&
            prevYearTotal > 0 && (
              <Badge className="rounded-full border-white/20 bg-white/10 text-[10px] font-black text-white">
                {totals.amount >= prevYearTotal ? (
                  <TrendingUp size={11} className="me-1" aria-hidden="true" />
                ) : (
                  <TrendingDown size={11} className="me-1" aria-hidden="true" />
                )}
                {t("expensesArch.vsLastYear", {
                  pct: Math.abs(
                    Math.round(
                      ((totals.amount - prevYearTotal) / prevYearTotal) * 100,
                    ),
                  ),
                })}
              </Badge>
            )}
          <Badge className="rounded-full border-white/20 bg-white/10 text-[10px] font-black text-white">
            <LockKeyhole size={11} className="me-1" aria-hidden="true" />{" "}
            {t("expensesArch.readOnly")}
          </Badge>
        </div>
      </div>

      {loading ? (
        <div
          className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4"
          aria-busy="true"
        >
          {Array.from({ length: 12 }).map((_, index) => (
            <div
              key={index}
              className="h-28 animate-pulse rounded-2xl border border-line bg-sunken"
            />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {stats.map((stat, index) => {
            const month = index + 1;
            const monthName = t(`expensesArch.m${month}`);
            if (!stat) {
              return (
                <div
                  key={month}
                  className="flex min-h-28 flex-col items-center justify-center rounded-2xl border border-dashed border-line bg-sunken/40 p-4 text-center text-content-tertiary"
                >
                  <AlertTriangle size={18} aria-hidden="true" />
                  <span className="mt-2 text-xs font-black">{monthName}</span>
                  <span className="mt-1 text-[10px] font-bold">
                    {t("expensesArch.monthUnavailable")}
                  </span>
                </div>
              );
            }
            return (
              <button
                key={month}
                type="button"
                onClick={() => onSelectMonth(year, month)}
                aria-label={t("expensesArch.monthCardAria", {
                  month: monthName,
                  amount: formatCurrency(stat.amount),
                  count: stat.count,
                })}
                className={cn(
                  "focus-ring group relative min-h-28 min-w-0 overflow-hidden rounded-2xl border border-line bg-raised p-4 text-start shadow-soft transition-all hover:-translate-y-0.5 hover:border-accent/40 hover:shadow-premium",
                  stat.count === 0 && "opacity-75",
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-black text-content">
                    {monthName}
                  </span>
                  {lockedKeys.has(
                    `${year}-${String(month).padStart(2, "0")}`,
                  ) ? (
                    <Badge className="shrink-0 rounded-full bg-warning-soft text-[9px] font-black text-warning-content">
                      <LockKeyhole
                        size={9}
                        className="me-0.5"
                        aria-hidden="true"
                      />{" "}
                      {t("expensesArch.lockedMonth")}
                    </Badge>
                  ) : (
                    <Badge
                      variant="outline"
                      className="shrink-0 rounded-full text-[9px] font-black text-content-tertiary"
                    >
                      {formatNumber(month)}
                    </Badge>
                  )}
                </div>
                <div
                  className="mt-3 truncate font-display text-base font-bold tabular-nums text-content"
                  dir="ltr"
                >
                  {formatCurrency(stat.amount)}
                </div>
                <div className="mt-1 text-[10px] font-bold text-content-tertiary">
                  {t("expensesArch.monthCount", { count: stat.count })}
                </div>
                <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-sunken">
                  <div
                    className="h-full rounded-full bg-accent transition-all duration-500"
                    style={{
                      width: `${Math.max(stat.amount > 0 ? 2 : 0, (stat.amount / max) * 100)}%`,
                    }}
                  />
                </div>
              </button>
            );
          })}
        </div>
      )}

      {!loading && !complete && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3 rounded-2xl border border-warning-line bg-warning-soft px-4 py-3 text-warning-content"
        >
          <AlertTriangle size={17} className="shrink-0" aria-hidden="true" />
          <p className="min-w-0 flex-1 text-xs font-bold">
            {t("expensesArch.monthsPartial")}
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setReloadKey((value) => value + 1)}
            className="min-h-11 rounded-xl border-warning-line bg-raised px-3 text-xs font-black text-warning-content"
          >
            <RefreshCw size={14} className="me-1.5" aria-hidden="true" />{" "}
            {t("expensesArch.retry")}
          </Button>
        </div>
      )}

      <div className="flex justify-end">
        <Button
          onClick={() => onYearDetail(year)}
          className="h-11 rounded-xl px-5 font-black"
        >
          <CalendarDays size={15} className="me-1.5" aria-hidden="true" />{" "}
          {t("expensesArch.yearDetail")}
        </Button>
      </div>
    </section>
  );
}

export default ArchiveMonthGrid;
