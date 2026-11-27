import { useEffect, useMemo, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, LockKeyhole, TrendingUp, TrendingDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn, formatCurrency, formatNumber } from "@/lib/core/utils";
import { useTranslation } from "react-i18next";
import api from "@/services/api";

interface MonthStat {
  month: number;
  count: number;
  amount: number;
}

interface ArchiveMonthGridProps {
  year: number;
  onYearChange: (year: number) => void;
  onSelectMonth: (year: number, month: number) => void;
  onYearDetail: (year: number) => void;
}

/** Month-by-month archive overview. One bounded request per month reads
 *  X-Total-Count + total_amount from the existing /expenses/archive endpoint,
 *  so no new backend surface is needed. */
export function ArchiveMonthGrid({ year, onYearChange, onSelectMonth, onYearDetail }: ArchiveMonthGridProps) {
  const { t } = useTranslation("owner");
  const [stats, setStats] = useState<MonthStat[]>([]);
  const [lockedKeys, setLockedKeys] = useState<Set<string>>(new Set());
  const [prevYearTotal, setPrevYearTotal] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const months = Array.from({ length: 12 }, (_, i) => i + 1);
    Promise.allSettled(
      months.map(async (month) => {
        const last = new Date(year, month, 0).getDate();
        const from = `${year}-${String(month).padStart(2, "0")}-01`;
        const to = `${year}-${String(month).padStart(2, "0")}-${String(last).padStart(2, "0")}`;
        const res = await api.get("/expenses/archive", {
          params: { start_date: from, end_date: to, page: 1, limit: 1 },
        });
        return {
          month,
          count: Number(res?.headers?.["x-total-count"] ?? res?.data?.total ?? 0),
          amount: Number(res?.data?.total_amount ?? 0),
        };
      }),
    ).then((results) => {
      if (cancelled) return;
      setStats(results.map((r, i) => (r.status === "fulfilled" ? r.value : { month: i + 1, count: 0, amount: 0 })));
      setLoading(false);
    });
    void api.get("/expenses/months/locked").then((res) => {
      if (!cancelled) setLockedKeys(new Set((Array.isArray(res.data) ? res.data : []).map((m: any) => m.key)));
    }).catch(() => {});
    void api.get("/expenses/archive", {
      params: {
        start_date: `${year - 1}-01-01`,
        end_date: `${year - 1}-12-31`,
        page: 1,
        limit: 1,
      },
    }).then((res) => {
      if (!cancelled) setPrevYearTotal(Number(res.data?.total_amount || 0));
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [year]);

  const totals = useMemo(() => ({
    count: stats.reduce((s, m) => s + m.count, 0),
    amount: stats.reduce((s, m) => s + m.amount, 0),
  }), [stats]);
  const max = Math.max(...stats.map((m) => m.amount), 1);

  return (
    <section className="space-y-4" aria-label={t("expensesArch.monthGridTitle")}>
      <div className="relative overflow-hidden rounded-[1.75rem] border border-primary/25 bg-gradient-to-br from-primary-strong via-primary to-primary-strong p-5 text-white shadow-premium sm:p-6">
        <div aria-hidden="true" className="pointer-events-none absolute -top-28 start-[-12%] h-72 w-72 rounded-full bg-white/10 blur-3xl" />
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 opacity-[0.07]" style={{ backgroundImage: "radial-gradient(circle at 1px 1px, color-mix(in srgb, currentColor 50%, transparent) 1px, transparent 0)", backgroundSize: "20px 20px" }} />
        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl border border-white/25 bg-white/15 backdrop-blur"><CalendarDays size={22} /></span>
            <div>
              <h2 className="text-lg font-black sm:text-xl">{t("expensesArch.monthGridTitle")}</h2>
              <p className="mt-0.5 text-xs font-bold text-white/80">{t("expensesArch.monthGridSubtitle")}</p>
            </div>
          </div>
          <div className="flex items-center gap-2 rounded-2xl border border-white/20 bg-white/10 p-1.5 backdrop-blur">
            <button type="button" onClick={() => onYearChange(year - 1)} aria-label={t("expensesArch.prevYear")} className="flex h-9 w-9 items-center justify-center rounded-xl hover:bg-white/15"><ChevronRight size={16} className="rtl:rotate-180" /></button>
            <span className="min-w-[90px] text-center text-sm font-black tabular-nums">{t("expensesArch.yearLabel", { year })}</span>
            <button type="button" onClick={() => onYearChange(year + 1)} aria-label={t("expensesArch.nextYear")} className="flex h-9 w-9 items-center justify-center rounded-xl hover:bg-white/15"><ChevronLeft size={16} className="rtl:rotate-180" /></button>
          </div>
        </div>
        <div className="relative mt-4 flex flex-wrap gap-3">
          <Badge className="rounded-full border-white/20 bg-white/10 text-[10px] font-black text-white"><TrendingUp size={11} className="me-1" /> {formatCurrency(totals.amount)}</Badge>
          <Badge className="rounded-full border-white/20 bg-white/10 text-[10px] font-black text-white">{t("expensesArch.opsCount", { count: totals.count })}</Badge>
          {prevYearTotal > 0 && (
            <Badge className="rounded-full border-white/20 bg-white/10 text-[10px] font-black text-white">
              {totals.amount >= prevYearTotal ? <TrendingUp size={11} className="me-1" /> : <TrendingDown size={11} className="me-1" />}
              {t("expensesArch.vsLastYear", { pct: Math.abs(Math.round(((totals.amount - prevYearTotal) / prevYearTotal) * 100)) })}
            </Badge>
          )}
          <Badge className="rounded-full border-white/20 bg-white/10 text-[10px] font-black text-white"><LockKeyhole size={11} className="me-1" /> {t("expensesArch.readOnly")}</Badge>
        </div>
      </div>

      {loading ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {Array.from({ length: 12 }).map((_, i) => (
            <div key={i} className="h-24 animate-pulse rounded-2xl border border-line bg-sunken" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {stats.map((stat) => (
            <button
              key={stat.month}
              type="button"
              onClick={() => onSelectMonth(year, stat.month)}
              className={cn(
                "group relative overflow-hidden rounded-2xl border border-line bg-raised p-4 text-start shadow-soft transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-premium",
                stat.count === 0 && "opacity-70",
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-black text-content">{t(`expensesArch.m${stat.month}`)}</span>
                {lockedKeys.has(`${year}-${String(stat.month).padStart(2, "0")}`) ? (
                  <Badge className="rounded-full bg-warning-soft text-warning-content text-[9px] font-black"><LockKeyhole size={9} className="me-0.5" /> {t("expensesArch.lockedMonth")}</Badge>
                ) : (
                  <Badge variant="outline" className="rounded-full text-[9px] font-black text-content-tertiary">{formatNumber(stat.month)}</Badge>
                )}
              </div>
              <div className="mt-2 text-sm font-black tabular-nums text-success">{formatCurrency(stat.amount)}</div>
              <div className="mt-0.5 text-[10px] font-bold text-content-tertiary">{t("expensesArch.monthCount", { count: stat.count })}</div>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-sunken">
                <div className="h-full rounded-full bg-primary transition-all duration-500" style={{ width: `${Math.max(2, (stat.amount / max) * 100)}%` }} />
              </div>
            </button>
          ))}
        </div>
      )}

      <div className="flex justify-end">
        <Button onClick={() => onYearDetail(year)} className="h-11 rounded-xl px-5 font-black">
          <CalendarDays size={15} className="me-1.5" /> {t("expensesArch.yearDetail")}
        </Button>
      </div>
    </section>
  );
}

export default ArchiveMonthGrid;
