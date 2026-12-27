import { useAuth } from "@/context/AuthContext";
import { PageShell } from "@/components/shared/PageShell";
import React, { useState, useEffect, useCallback } from "react";
import { useSearchParams } from "react-router-dom";
import api from "@/services/api";
import exportService from "@/services/exportService";
import { Badge } from "@/components/ui/badge";
import { useAppLocale } from "@/hooks/useAppLocale";
import { loadErrorMessage } from "@/lib/core/asyncError";
import { ErrorState } from "@/components/shared/AsyncState";
import { Button } from "@/components/ui/button";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";
import {
  Calendar,
  Clock,
  DollarSign,
  TrendingUp,
  Wallet,
  CreditCard,
  Download,
  RefreshCw,
  FileText,
  CalendarDays,
  ShieldCheck,
  Coins,
} from "lucide-react";
import {
  PageHeader,
  PremiumCard,
} from "@/components/shared/PremiumUI";
import { cn, formatCurrency } from "@/lib/core/utils";
import { Money } from "@/components/shared/Money";
import { StatusBadge } from "@/components/shared/StatusBadge";
import {
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  AreaChart,
  Area,
} from "recharts";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { TableCard } from "@/components/shared/TableCard";
import { Pagination, createPaginationState } from "@/components/shared/Pagination";
import { TABLE_PAGE_SIZE, usePagedRows } from "@/lib/ui/tablePagination";

const BarberEarnings = () => {
  const { locale } = useAppLocale();
  // Locale-scoped formatter for the axis ticks: memoised because rebuilding
  // an Intl.NumberFormat on every render is pure waste on a page that also
  // re-renders on each poll.
  const compactTick = React.useMemo(
    () =>
      new Intl.NumberFormat(locale, {
        notation: "compact",
        maximumFractionDigits: 0,
      }),
    [locale],
  );
  const { user } = useAuth();
  const [earnings, setEarnings] = useState({
    today: 0,
    week: 0,
    month: 0,
    year: 0,
    pending: 0,
    cash: 0,
    card: 0,
    transfer: 0,
    // Payment methods outside the known vocabulary (`split`, and anything a
    // shop configures later). Previously absent here and silently dropped from
    // the chart, so the slices did not sum to the day's real total.
    other: 0,
    total_sales: 0,
    // The shop's configured rate for this barber, as the API formats it
    // ("15%", "0%"). Shown as-is — never hard-coded.
    commission_rate: "—",
    tips_today: 0,
    tips_week: 0,
    tips_month: 0,
  });
   
  const [commissions, setCommissions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  // A failed summary used to render "0 ج.م" for today's income, which the
  // barber reads as "I earned nothing" instead of "the request failed".
  const [loadError, setLoadError] = useState<string | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const { pageRows: commissionRows, page, setPage, total } = usePagedRows(
    commissions,
    TABLE_PAGE_SIZE,
  );
  const [selectedPeriod, setSelectedPeriodState] = useState(
    searchParams.get("period") || "month",
  );
  // Period and tab live in the URL so a refresh — or a shared link — lands on
  // the same view instead of resetting the page (BER-09).
  const setSelectedPeriod = (period: string) => {
    setSelectedPeriodState(period);
    const next = new URLSearchParams(searchParams);
    next.set("period", period);
    setSearchParams(next, { replace: true });
  };
   
  const [chartData, setChartData] = useState<any[]>([]);
  const [payslips, setPayslips] = useState<any[]>([]);
  const [payslipsLoading, setPayslipsLoading] = useState(false);
  const [activeTab, setActiveTabState] = useState(searchParams.get("tab") || "overview");
  const setActiveTab = (tab: string) => {
    setActiveTabState(tab);
    const next = new URLSearchParams(searchParams);
    next.set("tab", tab);
    setSearchParams(next, { replace: true });
  };

  /**
   * Today's payment split, named and priced for the legend.
   *
   * `other` catches any method outside the canonical vocabulary (`split`,
   * and whatever a shop configures later); rendering it keeps the chart
   * adding up to the day's real total instead of quietly dropping a share.
   */
  const paymentBuckets = [
    {
      name: "نقدي",
      value: earnings.cash || 0,
      color: "var(--chart-3)",
    },
    {
      name: "بطاقة",
      value: earnings.card || 0,
      color: "var(--chart-2)",
    },
    {
      name: "تحويل",
      value: earnings.transfer || 0,
      color: "var(--chart-5)",
    },
    {
      name: "أخرى",
      value: earnings.other || 0,
      color: "var(--chart-4)",
    },
  ].filter((bucket) => bucket.value > 0);

  const fetchEarnings = useCallback(async () => {
    try {
      setLoading(true);
      const [earningsRes, commissionsRes, chartRes] = await Promise.all([
        api.get("/barber/earnings-summary"),
        api.get("/barber/commissions", { params: { period: selectedPeriod } }),
        api.get("/barber/earnings-chart", {
          params: { period: selectedPeriod },
        }),
      ]);
      setLoadError(null);
      setEarnings(earningsRes.data || {});
      setCommissions(commissionsRes.data || []);
      setChartData(chartRes.data || []);
    } catch (err) {
      // Console-only used to be the whole story, and a failed summary renders
      // "0 ج.م" for today's income — which reads as "I earned nothing today".
      setLoadError(loadErrorMessage(err, "بيانات الأرباح"));
      console.error("Earnings fetch error:", err);
    } finally {
      setLoading(false);
    }
  }, [selectedPeriod]);

  useEffect(() => {
    fetchEarnings();
  }, [fetchEarnings]);

  // Own payslips (self-service): fetched lazily when the tab opens.
  useEffect(() => {
    if (activeTab !== "payslips") return;
    let alive = true;
    setPayslipsLoading(true);
    api
      .get("/payroll/mine", { params: { limit: 100 } })
      .then((res) => {
        if (alive) setPayslips(res.data || []);
      })
      .catch((err) => console.error("Payslips fetch error:", err))
      .finally(() => {
        if (alive) setPayslipsLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [activeTab]);

  return (
    <div>
      <PageShell contained>
        <PageHeader
          title="الأرباح والعمولات"
          subtitle="متابعة تفصيلية لدخلك وعمولاتك"
          badge="المالية"
          icon={Wallet}
          className={undefined}
          actions={
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                className="h-10 rounded-xl px-3"
                onClick={fetchEarnings}
              >
                <RefreshCw size={14} className="ms-1.5" />
                <span className="hidden sm:inline">تحديث</span>
              </Button>
              {/* Same rows and the same period window as the table below, as a
                  file the barber can keep. Backend scopes it to the caller's
                  own employee row, so the button can never widen to a
                  colleague's earnings. */}
              <Button
                variant="outline"
                className="h-10 rounded-xl px-3"
                onClick={() =>
                  exportService.downloadCsv(
                    "/exports/barber-earnings/csv",
                    "my-earnings",
                    { params: { period: selectedPeriod } },
                  )
                }
              >
                <Download size={14} className="ms-1.5" />
                <span className="hidden sm:inline">تصدير</span>
              </Button>
            </div>
          }
        />

        {/* Load failure: an error, not an empty wallet. */}
        {loadError && !loading && (
          <ErrorState
            title="تعذر تحميل بيانات الأرباح"
            message={loadError}
            onRetry={fetchEarnings}
          />
        )}

        {/* Stats Cards */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {/* Tips are a real ledger now (appointment_tips): the day's total
              sits with the money the barber actually holds. */}
          <PremiumCard className="p-3 group" delay={0}>
            <div className="flex items-center gap-2">
              <div className="h-8 w-8 rounded-lg bg-warning/10 text-warning flex items-center justify-center group-hover:scale-105 transition-transform">
                <Coins size={14} />
              </div>
              <div>
                <p className="text-[8px] font-bold uppercase text-content-secondary">
                  بقشيش اليوم
                </p>
                <p className="text-lg font-black text-content">
                  {formatCurrency(earnings.tips_today || 0)}
                </p>
              </div>
            </div>
          </PremiumCard>
          <PremiumCard className="p-3 group" delay={0}>
            <div className="flex items-center gap-2">
              <div className="h-8 w-8 rounded-lg bg-success/10 text-success flex items-center justify-center group-hover:scale-105 transition-transform">
                <DollarSign size={14} />
              </div>
              <div>
                <p className="text-[8px] font-bold uppercase text-content-secondary">
                  اليوم
                </p>
                <p className="text-lg font-black text-content">
                  {formatCurrency(earnings.today)}
                </p>
              </div>
            </div>
          </PremiumCard>
          <PremiumCard className="p-3 group" delay={0.1}>
            <div className="flex items-center gap-2">
              <div className="h-8 w-8 rounded-lg bg-accent/10 text-accent flex items-center justify-center group-hover:scale-105 transition-transform">
                <Calendar size={14} />
              </div>
              <div>
                <p className="text-[8px] font-bold uppercase text-content-secondary">
                  الأسبوع
                </p>
                <p className="text-lg font-black text-content">
                  {formatCurrency(earnings.week)}
                </p>
              </div>
            </div>
          </PremiumCard>
          <PremiumCard className="p-3 group" delay={0.2}>
            <div className="flex items-center gap-2">
              <div className="h-8 w-8 rounded-lg bg-info/10 text-info flex items-center justify-center group-hover:scale-105 transition-transform">
                <CalendarDays size={14} />
              </div>
              <div>
                <p className="text-[8px] font-bold uppercase text-content-secondary">
                  الشهر
                </p>
                <p className="text-lg font-black text-content">
                  {formatCurrency(earnings.month)}
                </p>
              </div>
            </div>
          </PremiumCard>
          <PremiumCard className="p-3 group" delay={0.3}>
            <div className="flex items-center gap-2">
              <div className="h-8 w-8 rounded-lg bg-warning/10 text-warning flex items-center justify-center group-hover:scale-105 transition-transform">
                <Clock size={14} />
              </div>
              <div>
                <p className="text-[8px] font-bold uppercase text-content-secondary">
                  مستحق (معلق)
                </p>
                <p className="text-lg font-black text-warning">
                  {formatCurrency(earnings.pending)}
                </p>
              </div>
            </div>
          </PremiumCard>
        </div>

        {/* Period Selector */}
        <div className="rounded-2xl border border-line bg-raised p-3 shadow-soft">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-content-secondary">الفترة:</span>
            <div className="flex items-center gap-2">
              {["today", "week", "month", "year"].map((p) => (
                <button
                  key={p}
                  onClick={() => setSelectedPeriod(p)}
                  className={cn(
                    "h-8 px-3 rounded-lg text-xs font-black transition-all",
                    selectedPeriod === p
                      ? "bg-accent text-white"
                      : "bg-sunken text-content-secondary hover:bg-raised",
                  )}
                >
                  {p === "today" && "اليوم"}
                  {p === "week" && "الأسبوع"}
                  {p === "month" && "الشهر"}
                  {p === "year" && "السنة"}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Tabs */}
        <Tabs
          value={activeTab}
          onValueChange={setActiveTab}
          className="space-y-4"
        >
          <TabsList className="grid w-full grid-cols-3 rounded-2xl bg-raised border border-line p-1 max-w-lg">
            <TabsTrigger
              value="overview"
              className="rounded-xl font-black text-xs data-[state=active]:bg-accent data-[state=active]:text-white"
            >
              <TrendingUp size={14} className="ms-1.5" /> نظرة عامة
            </TabsTrigger>
            <TabsTrigger
              value="commissions"
              className="rounded-xl font-black text-xs data-[state=active]:bg-accent data-[state=active]:text-white"
            >
              <Wallet size={14} className="ms-1.5" /> العمولات
            </TabsTrigger>
            {/* "الرسوم البيانية" tab removed: it drew the same `chartData`
                the overview already charts (area + pie), with two more views.
                Three tabs, three questions — no data lost. */}
            <TabsTrigger
              value="payslips"
              className="rounded-xl font-black text-xs data-[state=active]:bg-accent data-[state=active]:text-white"
            >
              <FileText size={14} className="ms-1.5" /> كشوف المرتبات
            </TabsTrigger>
          </TabsList>

          {/* Overview Tab */}
          <TabsContent value="overview" className="space-y-4">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Earnings Trend Chart */}
              <div className="lg:col-span-2 rounded-2xl border border-line bg-raised p-5 shadow-soft">
                <h3 className="text-sm font-black text-content mb-4 flex items-center gap-2">
                  <TrendingUp size={16} className="text-accent" /> اتجاه
                  الإيرادات
                </h3>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={chartData}>
                      <CartesianGrid
                        strokeDasharray="3 3"
                        stroke="currentColor"
                        className="opacity-10"
                      />
                      <XAxis dataKey="date" tick={{ fontSize: 10 }} />
                      <YAxis tick={{ fontSize: 10 }} tickFormatter={(value) => compactTick.format(Number(value) || 0)} />
                      <Tooltip
                        formatter={(v) => [formatCurrency(v), "إيرادات"]}
                        labelFormatter={(v) =>
                          new Date(v).toLocaleDateString(locale)
                        }
                      />
                      <Area
                        type="monotone"
                        dataKey="revenue"
                        stroke="var(--primary)"
                        fill="var(--primary)"
                        fillOpacity={0.15}
                        strokeWidth={2}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Payment Methods Pie */}
              <div className="rounded-2xl border border-line bg-raised p-5 shadow-soft">
                <h3 className="text-sm font-black text-content mb-4 flex items-center gap-2">
                  <CreditCard size={16} className="text-info" /> طرق الدفع
                </h3>
                <div className="h-48">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={paymentBuckets}
                        cx="50%"
                        cy="50%"
                        innerRadius={40}
                        outerRadius={80}
                        dataKey="value"
                      >
                        {paymentBuckets.map((b) => (
                          <Cell key={b.name} fill={b.color} />
                        ))}
                      </Pie>
                      <Tooltip formatter={(value) => formatCurrency(value)} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                {/* A colour-alone chart is unreadable for a colour-blind
                    barber and for anyone printing in greyscale: the slices
                    are named and priced in text under the pie. */}
                <ul className="mt-3 space-y-1.5">
                  {paymentBuckets.map((bucket) => (
                    <li
                      key={bucket.name}
                      className="flex items-center justify-between text-[11px] font-bold"
                    >
                      <span className="flex items-center gap-2 text-content-secondary">
                        <span
                          aria-hidden="true"
                          className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: bucket.color }}
                        />
                        {bucket.name}
                      </span>
                      <span className="font-black tabular-nums text-content">
                        {formatCurrency(bucket.value)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Commission Rate Info */}
              <div className="rounded-2xl border border-line bg-raised p-5 shadow-soft">
                <h3 className="text-sm font-black text-content mb-4 flex items-center gap-2">
                  <ShieldCheck size={16} className="text-accent" /> معدل
                  العمولة
                </h3>
                <div className="space-y-3">
                  {/* The rate comes from the API (`earnings-summary` sends
                      `commission_rate`); the old hard-coded "15%" contradicted
                      it for every barber whose shop configured another rate —
                      including a salary-only barber, whose real rate is 0. */}
                  <div className="flex items-center justify-between p-3 rounded-xl bg-sunken">
                    <span className="text-xs font-bold text-content-secondary">
                      معدل العمولة
                    </span>
                    <span className="text-lg font-black text-accent">
                      {earnings.commission_rate || "—"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between p-3 rounded-xl bg-sunken">
                    <span className="text-xs font-bold text-content-secondary">
                      إجمالي المبيعات
                    </span>
                    <span className="text-lg font-black text-content">
                      {formatCurrency(earnings.total_sales || 0)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between p-3 rounded-xl bg-sunken">
                    <span className="text-xs font-bold text-content-secondary">
                      بقشيش الشهر
                    </span>
                    <span className="text-lg font-black text-warning">
                      {formatCurrency(earnings.tips_month || 0)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between p-3 rounded-xl bg-success/10">
                    <span className="text-xs font-bold text-content-secondary">
                      صافي العمولة
                    </span>
                    <span className="text-lg font-black text-success">
                      {formatCurrency(earnings.month)}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </TabsContent>

          {/* Commissions Tab */}
          <TabsContent value="commissions" className="space-y-4">
            <TableCard
              title="تفاصيل العمولات"
              count={commissions.length}
              loading={loading}
              empty={!loading && commissions.length === 0}
              emptyTitle="لا توجد عمولات"
              footer={
                total > TABLE_PAGE_SIZE ? (
                  <Pagination
                    paginator={createPaginationState({
                      page,
                      size: TABLE_PAGE_SIZE,
                      total,
                    })}
                    onPageChange={setPage}
                    showSizeChanger={false}
                    locale={String(locale).startsWith("ar") ? "ar" : "en"}
                  />
                ) : undefined
              }
            >
              {!loading && commissions.length > 0 && (
              <div className="overflow-x-auto">
                <Table className="min-w-[700px]">
                  <TableHeader>
                    <TableRow>
                      <TableHead className="text-[10px] font-bold text-content-secondary">
                        التاريخ
                      </TableHead>
                      <TableHead className="text-[10px] font-bold text-content-secondary">
                        العميل
                      </TableHead>
                      <TableHead className="text-[10px] font-bold text-content-secondary">
                        الخدمة
                      </TableHead>
                      <TableHead className="text-[10px] font-bold text-content-secondary">
                        المبلغ
                      </TableHead>
                      <TableHead className="text-[10px] font-bold text-content-secondary">
                        العمولة
                      </TableHead>
                      <TableHead className="text-[10px] font-bold text-content-secondary">
                        الحالة
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {commissionRows.map((c, i) => (
                      <TableRow key={i}>
                        <TableCell className="text-[10px] font-bold text-content-secondary">
                          {new Date(c.date).toLocaleDateString(locale)}
                        </TableCell>
                        <TableCell className="font-black text-content">
                          {c.customer_name}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant="outline"
                            className="h-5 text-[8px] font-black"
                          >
                            {c.service_name}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-accent font-black">
                          <Money value={Number(c.amount) || 0} signed />
                        </TableCell>
                        <TableCell className="text-success font-black">
                          <Money value={Number(c.commission) || 0} signed />
                        </TableCell>
                        <TableCell>
                          {/* "مدفوع" = the till collected it. "مرحّل" = its
                              month is closed and the commission rode a
                              payslip — the question the barber is actually
                              asking. */}
                          <StatusBadge
                            tone={c.voided ? "danger" : c.settled ? "info" : "success"}
                          >
                            {c.voided
                              ? "ملغاة"
                              : c.settled
                                ? "مُرحَّلة للراتب"
                                : "مدفوع"}
                          </StatusBadge>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              )}
            </TableCard>
          </TabsContent>

          {/* Chart Tab removed (BER-03): same chartData as the overview's
              area/pie charts, so it was a tab-length duplicate. The overview
              keeps both views. */}

          {/* Payslips Tab — own payroll history (self-service) */}
          <TabsContent value="payslips" className="space-y-4">
            <TableCard
              title="كشوف مرتباتي"
              description="سجل رواتبك الشهرية كما حُسبت وصُرفت"
              count={payslips.length}
              loading={payslipsLoading}
              empty={!payslipsLoading && payslips.length === 0}
              emptyTitle="لا توجد كشوف مرتبات بعد"
              emptyDescription="ستظهر هنا كشوف رواتبك فور حسابها من الإدارة."
            >
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>الفترة</TableHead>
                    <TableHead>الصافي</TableHead>
                    <TableHead>طريقة الصرف</TableHead>
                    <TableHead>تاريخ الصرف</TableHead>
                    <TableHead>الحالة</TableHead>
                    <TableHead>الكشف</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {payslips.map((row: any) => (
                    <TableRow key={row.id}>
                      <TableCell className="tabular-nums">
                        {row.period_month}/{row.period_year}
                      </TableCell>
                      <TableCell>
                        <Money value={Number(row.net_salary) || 0} />
                      </TableCell>
                      <TableCell>{row.payment_method || "—"}</TableCell>
                      <TableCell className="tabular-nums">
                        {row.payment_date
                          ? new Date(row.payment_date).toLocaleDateString(locale)
                          : "—"}
                      </TableCell>
                      <TableCell>
                        <StatusBadge
                          tone={
                            row.status === "paid"
                              ? "success"
                              : row.status === "audited"
                                ? "info"
                                : row.status === "calculated"
                                  ? "warning"
                                  : row.status === "cancelled"
                                    ? "danger"
                                    : "neutral"
                          }
                        >
                          {row.status === "paid"
                            ? "مدفوع"
                            : row.status === "audited"
                              ? "مدقق"
                              : row.status === "calculated"
                                ? "محسوب"
                                : row.status === "cancelled"
                                  ? "ملغي"
                                  : "مسودة"}
                        </StatusBadge>
                      </TableCell>
                      <TableCell>
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-8 rounded-lg"
                          onClick={() =>
                            exportService.downloadPdf(
                              `/exports/payroll/${row.id}/pdf`,
                              `payslip_${row.period_year}_${row.period_month}`,
                            )
                          }
                        >
                          <Download size={13} className="ms-1.5" />
                          PDF
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableCard>
          </TabsContent>
          </Tabs>
      </PageShell>
    </div>
  );
};

export default BarberEarnings;
