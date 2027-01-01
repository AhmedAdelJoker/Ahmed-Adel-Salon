import { useEffect, useMemo, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Receipt, RefreshCw, TrendingUp, Wallet, Briefcase, Sparkles } from "lucide-react";
import {
  BarChart,
  Bar,
  Cell,
  ResponsiveContainer,
  Tooltip as ReTooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useTranslation } from "react-i18next";
import api from "@/services/api";
import { adaptList } from "@/services/apiAdapter";
import { formatCurrency } from "@/lib/core/utils";
import { getIntlLocale } from "@/lib/format/locale";
import { longDayLabel, salonDayKey, toDayKey } from "@/lib/format/salonTime";
import { moneyValue } from "@/features/reports";

interface EmployeeInvoice {
  id: number;
  invoice_no: string;
  created_at: string;
  total_amount: number | string;
  barber_id?: number;
  items?: Array<{ service_name?: string; name?: string; total_price?: number | string; quantity?: number }>;
}

export interface DrillEmployee {
  employee_id: number;
  employee_name: string;
  sales: number;
  invoice_count: number;
  service_count: number;
  commission?: number;
  commission_rate?: number;
  avg_ticket?: number;
  top_service_name?: string | null;
}

interface TrendPoint {
  label: string;
  /** `null` = the employee has no row for that month ("no data"), not zero. */
  sales: number | null;
  key: string;
}

/** 6 full months (including the current one) ending today. */
function lastSixMonths(): Array<{ from: string; to: string; label: string; key: string }> {
  const now = new Date();
  const out: Array<{ from: string; to: string; label: string; key: string }> = [];
  for (let back = 5; back >= 0; back -= 1) {
    const anchor = new Date(now.getFullYear(), now.getMonth() - back, 1);
    const from = toDayKey(anchor);
    const isCurrent = anchor.getFullYear() === now.getFullYear() && anchor.getMonth() === now.getMonth();
    const endOfMonth = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0);
    const to = isCurrent ? toDayKey(now) : toDayKey(endOfMonth);
    out.push({ from, to, label: "", key: `${anchor.getFullYear()}-${anchor.getMonth()}` });
  }
  return out;
}

/** Read-only drill-down: the invoices behind an employee's report row,
 *  plus a 6-month performance trend computed from the same endpoint.
 *  Uses the existing /invoices + /reports/employee-performance endpoints so
 *  no new backend surface is needed. */
export function EmployeeInvoiceDialog({
  employee,
  fromDate,
  toDate,
  onClose,
}: {
  employee: DrillEmployee | null;
  fromDate: string;
  toDate: string;
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation("owner");
  const locale = getIntlLocale(i18n.resolvedLanguage || i18n.language || "ar");
  const [rows, setRows] = useState<EmployeeInvoice[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [trend, setTrend] = useState<TrendPoint[]>([]);
  const [trendLoading, setTrendLoading] = useState(false);

  // Invoices for the selected range, scoped to THIS barber.
  //
  // The dialog used to pull the whole book (up to 1000 rows) and filter it in
  // the browser, which is both slow and wrong on a busy period. The list
  // endpoint takes the barber id, so the server does the narrowing; the
  // client-side filter stays as a guard against a backend that ignores it.
  useEffect(() => {
    if (!employee) return;
    let cancelled = false;
    setLoading(true);
    setError(false);
    api
      .get("/invoices", {
        params: {
          from_date: fromDate,
          to_date: toDate,
          barber_id: employee.employee_id,
          limit: 1000,
        },
      })
      .then((res) => {
        const all = adaptList<EmployeeInvoice>(res);
        const mine = all.filter((inv) => Number(inv.barber_id) === Number(employee.employee_id));
        if (!cancelled) setRows(mine);
      })
      .catch(() => {
        if (!cancelled) {
          setRows([]);
          setError(true);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [employee, fromDate, toDate]);

  // 6-month trend — one tiny paged call per month, matched by employee_id
  // so shared-name colleagues never leak into each other's numbers.
  useEffect(() => {
    if (!employee) return;
    let cancelled = false;
    const months = lastSixMonths();
    setTrendLoading(true);
    Promise.allSettled(
      months.map((m) =>
        api
          .get("/reports/employee-performance", {
            params: {
              from_date: m.from,
              to_date: m.to,
              search: employee.employee_name,
              page: 1,
              page_size: 10,
            },
          })
          .then((res) => {
            const items: Array<Record<string, unknown>> = res?.data?.items || [];
            const hit = items.find(
              (it) => Number(it.employee_id) === Number(employee.employee_id),
            );
            // No row at all means the employee has no data for that month —
            // a different statement from a month where they sold nothing.
            return { key: m.key, sales: hit ? moneyValue(hit.sales) : null };
          }),
      ),
    )
      .then((results) => {
        if (cancelled) return;
        const fmt = new Intl.DateTimeFormat(locale, { month: "short" });
        const points: TrendPoint[] = months.map((m, i) => {
          const r = results[i];
          const sales = r.status === "fulfilled" ? r.value.sales : null;
          const anchor = new Date(Number(m.key.split("-")[0]), Number(m.key.split("-")[1]), 1);
          return { key: m.key, label: fmt.format(anchor), sales };
        });
        setTrend(points);
      })
      .finally(() => {
        if (!cancelled) setTrendLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [employee, locale]);

  const total = rows.reduce((s, r) => s + Number(r.total_amount || 0), 0);
  const trendMax = Math.max(...trend.map((p) => p.sales ?? 0), 0);
  const trendTotal = trend.reduce((s, p) => s + (p.sales ?? 0), 0);

  const meta = useMemo(
    () =>
      employee
        ? [
            employee.commission !== undefined && {
              icon: Wallet,
              label: t("empReports.thCommission"),
              value: formatCurrency(Number(employee.commission || 0)),
              money: true,
            },
            employee.avg_ticket !== undefined && {
              icon: Receipt,
              label: t("empReports.thAvgInvoice"),
              value: formatCurrency(Number(employee.avg_ticket || 0)),
              money: true,
            },
            employee.top_service_name && {
              icon: Sparkles,
              label: t("empReports.thTopService"),
              value: String(employee.top_service_name),
              money: false,
            },
            employee.commission_rate !== undefined && Number(employee.commission_rate) > 0 && {
              icon: Briefcase,
              label: t("empReports.rateLabel"),
              value: `${(Number(employee.commission_rate) * 100).toFixed(0)}%`,
              money: false,
            },
          ].filter(Boolean) as Array<{ icon: typeof Wallet; label: string; value: string; money: boolean }>
        : [],
    [employee, t],
  );

  return (
    <Dialog open={!!employee} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl overflow-hidden rounded-3xl border-line bg-overlay p-0 shadow-elev4">
        {/* Header band */}
        <DialogHeader className="relative border-b border-line bg-gradient-to-b from-accent-soft via-overlay to-overlay p-5 pb-4">
          <DialogTitle className="flex items-center gap-2.5 text-base font-black tracking-tight text-content">
            <span
              aria-hidden="true"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-line bg-accent-soft text-content-accent"
            >
              <Receipt size={18} />
            </span>
            <span className="min-w-0">
              <span className="block font-display text-base leading-snug">{t("reportsHub.drillTitle")}</span>
            </span>
          </DialogTitle>
          <DialogDescription className="mt-1 text-[11px] font-bold leading-relaxed text-content-secondary">
            {t("reportsHub.drillSubtitle", { name: employee?.employee_name || "" })}
          </DialogDescription>
        </DialogHeader>

        {/* Meta chips — commission / avg ticket / top service / rate */}
        {meta.length > 0 && (
          <div className="flex flex-wrap gap-1.5 border-b border-line bg-sunken/40 px-5 py-3">
            {meta.map((m, i) => (
              <span
                key={i}
                className="inline-flex items-center gap-1.5 rounded-full border border-line bg-raised px-2.5 py-1 text-[10px] font-bold text-content-secondary"
              >
                <m.icon size={11} aria-hidden="true" className="text-content-accent" />
                {m.label}:{" "}
                <b className="tabular-nums text-content" dir={m.money ? "ltr" : undefined}>
                  {m.value}
                </b>
              </span>
            ))}
          </div>
        )}

        {/* 6-month trend */}
        <div className="border-b border-line px-5 py-3.5">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <p className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-[0.18em] text-content-tertiary">
              <TrendingUp size={12} aria-hidden="true" className="text-content-accent" /> {t("empReports.trend6m")}
            </p>
            {trendTotal > 0 && (
              <p dir="ltr" className="text-[10px] font-black tabular-nums text-success-content">
                {formatCurrency(trendTotal)}
              </p>
            )}
          </div>
          {trendLoading ? (
            <div className="flex h-[88px] items-end justify-center gap-2 pb-1" aria-hidden="true">
              {[38, 62, 48, 80, 55, 70].map((h, i) => (
                <div
                  key={i}
                  className="w-7 animate-pulse rounded-t-md bg-sunken"
                  style={{ height: `${h}%` }}
                />
              ))}
            </div>
          ) : trendMax > 0 ? (
            <div className="h-[88px] w-full" role="img" aria-label={t("empReports.trend6m")}>
              <ResponsiveContainer width="100%" height="100%" minWidth={220} minHeight={80}>
                <BarChart data={trend} margin={{ top: 4, right: 2, left: 2, bottom: 0 }}>
                  <XAxis
                    dataKey="label"
                    tickLine={false}
                    axisLine={false}
                    tick={{ fontSize: 10, fill: "var(--chart-axis)", fontWeight: 600 }}
                  />
                  <YAxis hide domain={[0, "dataMax"]} />
                  <ReTooltip
                    cursor={{ fill: "var(--surface-hover)" }}
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const p = payload[0].payload as TrendPoint;
                      return (
                        <div className="rounded-lg border border-line bg-overlay/95 px-3 py-2 text-[11px] font-black shadow-elev3 backdrop-blur">
                          <div className="text-content-tertiary">{p.label}</div>
                          <div dir="ltr" className="tabular-nums text-content">
                            {p.sales === null ? "—" : formatCurrency(p.sales)}
                          </div>
                        </div>
                      );
                    }}
                  />
                  <Bar dataKey="sales" fill="var(--chart-1)" radius={[6, 6, 2, 2]} maxBarSize={38} cursor="pointer">
                    {trend.map((p) =>
                      p.sales === null ? null : (
                        <Cell
                          key={p.key}
                          fill={p.sales > 0 ? "var(--chart-1)" : "var(--line-default)"}
                          fillOpacity={p.sales > 0 ? 0.85 : 0.4}
                        />
                      ),
                    )}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="flex h-[44px] items-center text-[10px] font-bold text-content-tertiary">{t("empReports.trend6mEmpty")}</p>
          )}
        </div>

        {/* Range totals */}
        <div className="flex items-center justify-between gap-3 border-b border-line bg-sunken/40 px-5 py-3">
          <p className="text-[11px] font-bold text-content-secondary" role="status" aria-live="polite">
            {loading ? (
              <span className="inline-flex items-center gap-2">
                <RefreshCw size={12} aria-hidden="true" className="animate-spin" />
                …
              </span>
            ) : (
              <span>
                <span dir="ltr" className="tabular-nums">{rows.length}</span>{" "}
                {t("empReports.thInvoices")}
              </span>
            )}
          </p>
          <p dir="ltr" className="text-sm font-black tabular-nums text-success-content">{formatCurrency(total)}</p>
        </div>

        {/* Invoice list */}
        <div className="max-h-[42vh] space-y-2 overflow-y-auto p-5">
          {error ? (
            <p className="py-10 text-center text-xs font-bold text-danger-content">{t("reportsHub.drillLoadFailed")}</p>
          ) : !loading && rows.length === 0 ? (
            <p className="py-10 text-center text-xs font-bold text-content-tertiary">{t("reportsHub.drillNoData")}</p>
          ) : loading ? (
            <div className="space-y-2" aria-hidden="true">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="rounded-2xl border border-line bg-raised p-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="space-y-1.5">
                      <div className="h-3 w-24 animate-pulse rounded bg-sunken" />
                      <div className="h-2.5 w-16 animate-pulse rounded bg-sunken" />
                    </div>
                    <div className="h-4 w-20 animate-pulse rounded bg-sunken" />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            rows.map((inv) => {
              // The stamp is UTC on the wire; the salon books and reads in
              // Cairo time, so the day comes from the shared helper.
              const invoiceDay = salonDayKey(inv.created_at);
              return (
              <article key={inv.id} className="rounded-2xl border border-line bg-raised p-3 shadow-soft transition-all duration-fast ease-smooth hover:border-line-strong hover:shadow-premium">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-black text-content">{inv.invoice_no}</p>
                    <p className="mt-0.5 text-[10px] font-bold tabular-nums text-content-tertiary">
                      {invoiceDay ? longDayLabel(invoiceDay) : "—"}
                    </p>
                  </div>
                  <span dir="ltr" className="shrink-0 text-sm font-black tabular-nums text-success-content">
                    {formatCurrency(inv.total_amount)}
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {(inv.items || []).map((item, i) => (
                    <Badge key={i} variant="outline" className="max-w-full truncate rounded-full border-line bg-sunken/60 text-[9px] font-bold normal-case tracking-normal text-content-secondary">
                      {item.service_name || item.name || "—"} × {item.quantity ?? 1}
                    </Badge>
                  ))}
                </div>
              </article>
              );
            })
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default EmployeeInvoiceDialog;
