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
import { formatCurrency, formatDate } from "@/lib/core/utils";
import { getIntlLocale } from "@/lib/format/locale";

interface EmployeeInvoice {
  id: number;
  invoice_no: string;
  created_at: string;
  total_amount: number;
  barber_id?: number;
  items?: Array<{ service_name?: string; name?: string; total_price?: number; quantity?: number }>;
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
  sales: number;
  key: string;
}

const monthKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** 6 full months (including the current one) ending today. */
function lastSixMonths(): Array<{ from: string; to: string; label: string; key: string }> {
  const now = new Date();
  const out: Array<{ from: string; to: string; label: string; key: string }> = [];
  for (let back = 5; back >= 0; back -= 1) {
    const anchor = new Date(now.getFullYear(), now.getMonth() - back, 1);
    const from = monthKey(anchor);
    const isCurrent = anchor.getFullYear() === now.getFullYear() && anchor.getMonth() === now.getMonth();
    const endOfMonth = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0);
    const to = isCurrent ? monthKey(now) : monthKey(endOfMonth);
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

  // Invoices for the selected range (unchanged behavior)
  useEffect(() => {
    if (!employee) return;
    let cancelled = false;
    setLoading(true);
    setError(false);
    api
      .get("/invoices", {
        params: { from_date: fromDate, to_date: toDate, limit: 1000 },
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
            return { key: m.key, sales: hit ? Number(hit.sales || 0) : 0 };
          }),
      ),
    )
      .then((results) => {
        if (cancelled) return;
        const fmt = new Intl.DateTimeFormat(locale, { month: "short" });
        const points: TrendPoint[] = months.map((m, i) => {
          const r = results[i];
          const sales = r.status === "fulfilled" ? r.value.sales : 0;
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
  const trendMax = Math.max(...trend.map((p) => p.sales), 0);
  const trendTotal = trend.reduce((s, p) => s + p.sales, 0);

  const meta = useMemo(
    () =>
      employee
        ? [
            employee.commission !== undefined && {
              icon: Wallet,
              label: t("empReports.thCommission"),
              value: formatCurrency(Number(employee.commission || 0)),
            },
            employee.avg_ticket !== undefined && {
              icon: Receipt,
              label: t("empReports.thAvgInvoice"),
              value: formatCurrency(Number(employee.avg_ticket || 0)),
            },
            employee.top_service_name && {
              icon: Sparkles,
              label: t("empReports.thTopService"),
              value: String(employee.top_service_name),
            },
            employee.commission_rate !== undefined && Number(employee.commission_rate) > 0 && {
              icon: Briefcase,
              label: t("empReports.rateLabel"),
              value: `${(Number(employee.commission_rate) * 100).toFixed(0)}%`,
            },
          ].filter(Boolean) as Array<{ icon: typeof Wallet; label: string; value: string }>
        : [],
    [employee, t],
  );

  return (
    <Dialog open={!!employee} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl rounded-2xl border-line bg-raised p-0 shadow-premium">
        <DialogHeader className="border-b border-line/50 bg-gradient-to-br from-primary/10 to-card p-5 pb-4">
          <DialogTitle className="flex items-center gap-2 text-base font-black text-content">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary text-primary-foreground"><Receipt size={16} /></span>
            {t("reportsHub.drillTitle")}
          </DialogTitle>
          <DialogDescription className="text-[11px] font-bold text-content-secondary">
            {t("reportsHub.drillSubtitle", { name: employee?.employee_name || "" })}
          </DialogDescription>
        </DialogHeader>

        {/* Meta chips — commission / avg ticket / top service / rate */}
        {meta.length > 0 && (
          <div className="flex flex-wrap gap-1.5 border-b border-line/50 bg-sunken/30 px-5 py-2.5">
            {meta.map((m, i) => (
              <span
                key={i}
                className="inline-flex items-center gap-1.5 rounded-full border border-line bg-raised px-2.5 py-1 text-[10px] font-bold text-content-secondary"
              >
                <m.icon size={11} className="text-primary" />
                {m.label}: <b className="text-content">{m.value}</b>
              </span>
            ))}
          </div>
        )}

        {/* 6-month trend */}
        <div className="border-b border-line/50 px-5 py-3">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <p className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-content-secondary">
              <TrendingUp size={12} className="text-primary" /> {t("empReports.trend6m")}
            </p>
            {trendTotal > 0 && (
              <p className="text-[10px] font-black tabular-nums text-success">{formatCurrency(trendTotal)}</p>
            )}
          </div>
          {trendLoading ? (
            <div className="flex h-[88px] items-center justify-center">
              <RefreshCw size={16} className="animate-spin text-content-secondary" />
            </div>
          ) : trendMax > 0 ? (
            <div className="h-[88px] w-full">
              <ResponsiveContainer width="100%" height="100%" minWidth={220} minHeight={80}>
                <BarChart data={trend} margin={{ top: 4, right: 2, left: 2, bottom: 0 }}>
                  <XAxis
                    dataKey="label"
                    tickLine={false}
                    axisLine={false}
                    tick={{ fontSize: 10, fill: "var(--text-content-secondary)" }}
                  />
                  <YAxis hide domain={[0, "dataMax"]} />
                  <ReTooltip
                    cursor={{ fill: "var(--bg-sunken)" }}
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const p = payload[0].payload as TrendPoint;
                      return (
                        <div className="rounded-xl border border-line bg-raised/95 px-3 py-2 text-[11px] font-black shadow-premium backdrop-blur">
                          <div className="text-content-secondary">{p.label}</div>
                          <div className="tabular-nums text-content">{formatCurrency(p.sales)}</div>
                        </div>
                      );
                    }}
                  />
                  <Bar dataKey="sales" radius={[6, 6, 2, 2]} maxBarSize={38}>
                    {trend.map((p) => (
                      <Cell
                        key={p.key}
                        fill={p.sales > 0 ? "var(--primary)" : "var(--border)"}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="flex h-[44px] items-center text-[10px] font-bold text-content-secondary">{t("empReports.trend6mEmpty")}</p>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 border-b border-line/50 bg-sunken/40 px-5 py-3">
          <p className="text-[11px] font-bold text-content-secondary">
            {loading ? <span className="inline-flex items-center gap-2"><RefreshCw size={12} className="animate-spin" />…</span> : `${rows.length} ${t("empReports.csvInvoices")}`}
          </p>
          <p className="text-sm font-black tabular-nums text-success">{formatCurrency(total)}</p>
        </div>

        <div className="max-h-[42vh] space-y-2 overflow-y-auto p-5">
          {error ? (
            <p className="py-10 text-center text-xs font-bold text-danger">{t("reportsHub.drillLoadFailed")}</p>
          ) : !loading && rows.length === 0 ? (
            <p className="py-10 text-center text-xs font-bold text-content-secondary">{t("reportsHub.drillNoData")}</p>
          ) : (
            rows.map((inv) => (
              <div key={inv.id} className="rounded-xl border border-line bg-raised p-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-black text-content">{inv.invoice_no}</p>
                    <p className="text-[10px] font-bold text-content-secondary">{formatDate(inv.created_at)}</p>
                  </div>
                  <span className="text-sm font-black tabular-nums text-success">{formatCurrency(inv.total_amount)}</span>
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {(inv.items || []).map((item, i) => (
                    <Badge key={i} variant="outline" className="rounded-full text-[9px] font-bold">
                      {item.service_name || item.name || "—"} × {item.quantity ?? 1}
                    </Badge>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
