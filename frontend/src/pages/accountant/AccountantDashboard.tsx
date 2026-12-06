import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Banknote,
  Clock,
  Receipt,
  TrendingDown,
  TrendingUp,
  Users,
  Wallet,
  Target,
  ShieldCheck,
  PieChart as PieChartIcon,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "react-hot-toast";
import { useNavigate } from "react-router-dom";
import api from "@/services/api";
import { adaptObject } from "@/services/apiAdapter";
import { useAuth } from "@/context/AuthContext";
import { Button } from "@/components/ui/button";
import { cn, formatCurrency } from "@/lib/core/utils";
import {
  PageHeader,
  PremiumCard,
  StatCard,
} from "@/components/shared/PremiumUI";
import { Badge } from "@/components/ui/badge";

const KPI_CONFIG = [
  {
    key: "todayRevenue",
    label: "إيرادات اليوم",
    icon: Wallet,
    variant: "accent",
  },
  {
    key: "todayExpenses",
    label: "مصروفات اليوم",
    icon: TrendingDown,
    variant: "danger",
  },
  { key: "netProfit", label: "صافي الربح", icon: Banknote, variant: "success" },
  {
    key: "avgInvoice",
    label: "متوسط الفاتورة",
    icon: Receipt,
    variant: "warning",
  },
  {
    key: "unconfirmedRevenue",
    label: "إيرادات معلقة",
    icon: Clock,
    variant: "info",
  },
  {
    key: "monthlyGrowth",
    label: "نمو الشهر الحالي",
    icon: TrendingUp,
    variant: "secondary",
  },
];

export default function AccountantDashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [stats, setStats] = useState({
    todayRevenue: 0,
    todayExpenses: 0,
    netProfit: 0,
    avgInvoice: 0,
    unconfirmedRevenue: 0,
    monthlyGrowth: null as number | null,
    collectionEfficiency: null as number | null,
  });

  const [weeklyData, setWeeklyData] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError(null);
      const res = await api.get("/owner/dashboard-stats");

      const data: any = adaptObject(res.data);
      setStats(data.stats || {});
      setWeeklyData(data.weekly_data || []);
    } catch (err) {
      console.error(err);
      setLoadError("تعذر تحميل البيانات المالية. تحقق من الاتصال بالخادم ثم أعد المحاولة.");
      toast.error("تعذر تحميل البيانات المالية");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const chartRows = useMemo(
    () => (Array.isArray(weeklyData) ? weeklyData : []),
    [weeklyData],
  );

  // Computed from the payload, never typed into the page: collection
  // efficiency is the paid share of the period's invoiced revenue (null when
  // there is no revenue to collect against), and the expense share is this
  // period's approved expenses over its revenue.
  const collectionEfficiency =
    typeof stats.collectionEfficiency === "number" ? stats.collectionEfficiency : null;
  const expenseShare =
    stats.todayRevenue > 0 ? (stats.todayExpenses / stats.todayRevenue) * 100 : null;

  if (loading && stats.todayRevenue === 0) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <div className="flex flex-col items-center gap-4 text-accent">
          <PieChartIcon className="h-10 w-10 animate-pulse" />
          <p className="text-[10px] font-black text-content-secondary">
            جاري تحليل المؤشرات المالية...
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="erp-page space-y-8 pb-8">
      <PageHeader
        title={`مرحباً، ${user?.full_name || "المحاسب"}`}
        subtitle="نظام التحليل المالي والتدقيق المحاسبي الموحد."
        badge="مركز الرقابة المالية والإدارية"
        icon={ShieldCheck}
        className={undefined}
        actions={
          <>
            <Button
              onClick={() => navigate("/owner/financial")}
              className="h-11 shadow-accent"
            >
              التقارير المالية
            </Button>
            <Button onClick={loadData} variant="outline" className="h-11">
              <Activity
                className={cn("ms-2 h-4 w-4", loading ? "animate-spin" : "")}
              />
              تحديث الأرقام
            </Button>
          </>
        }
      />

      {loadError && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3 rounded-xl border border-danger/20 bg-danger-soft px-4 py-3 text-danger"
        >
          <AlertTriangle size={16} className="shrink-0" aria-hidden="true" />
          <p className="min-w-[200px] flex-1 text-xs font-bold">{loadError}</p>
          <Button variant="outline" size="sm" onClick={() => void loadData()} className="shrink-0">
            إعادة المحاولة
          </Button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {KPI_CONFIG.map((kpi, idx) => (
          <StatCard
            key={kpi.key}
            label={kpi.label}
            value={
              kpi.key === "monthlyGrowth"
                ? stats.monthlyGrowth == null
                  ? "—"
                  : `${stats.monthlyGrowth}%`
                : formatCurrency(stats[kpi.key as keyof typeof stats] || 0)
            }
            icon={kpi.icon}
            variant={kpi.variant}
            trend={undefined}
            trendValue={undefined}
            delay={idx * 0.05}
          />
        ))}
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <PremiumCard wrapperClassName="lg:col-span-2 min-w-0" noPadding>
          <div className="p-6 sm:p-8">
            <h3 className="flex items-center gap-3 text-xl font-black tracking-tight">
              منحنى النمو المالي{" "}
              <TrendingUp size={20} className="text-success" />
            </h3>
            <p className="mt-1 text-xs font-bold text-content-secondary">
              مقارنة الإيرادات اليومية والاتجاه العام للسيولة.
            </p>
          </div>
          <div className="h-[320px] pb-8 pe-4 sm:h-[380px]" dir="ltr">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartRows}>
                <defs>
                  <linearGradient id="colorRevenue" x1="0" y1="0" x2="0" y2="1">
                    <stop
                      offset="5%"
                      stopColor="var(--accent)"
                      stopOpacity={0.2}
                    />
                    <stop
                      offset="95%"
                      stopColor="var(--accent)"
                      stopOpacity={0}
                    />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke="var(--border)"
                  opacity={0.4}
                />
                <XAxis
                  dataKey="name"
                  axisLine={false}
                  tickLine={false}
                  tick={{
                    fill: "var(--text-content-secondary)",
                    fontSize: 10,
                    fontWeight: 800,
                  }}
                  dy={15}
                />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  tick={{
                    fill: "var(--text-content-secondary)",
                    fontSize: 10,
                    fontWeight: 800,
                  }}
                  tickFormatter={(value) => new Intl.NumberFormat("en-US", {
                    notation: "compact",
                    maximumFractionDigits: 0,
                  }).format(Number(value) || 0)}
                />
                <Tooltip
                  contentStyle={{
                    borderRadius: "20px",
                    border: "none",
                    backgroundColor: "var(--bg-raised)",
                    boxShadow: "var(--shadow-premium)",
                  }}
                  formatter={(value) => formatCurrency(value)}
                />
                <Area
                  type="monotone"
                  dataKey="revenue"
                  stroke="var(--accent)"
                  strokeWidth={4}
                  fillOpacity={1}
                  fill="url(#colorRevenue)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </PremiumCard>

        <div className="space-y-6">
          <PremiumCard className={undefined}>
            <h4 className="text-[10px] font-black uppercase tracking-[0.25em] text-content-secondary">
              مؤشر صحة التدفق النقدي
            </h4>
            <div className="relative mt-4 h-64 w-full" dir="ltr">
              <div className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center">
                <div className="text-5xl font-black text-content tracking-tighter">
                  {collectionEfficiency == null ? "—" : `${Math.round(collectionEfficiency)}%`}
                </div>
                <div className="mt-1 text-[11px] font-black text-content-secondary">
                  كفاءة التحصيل
                </div>
                {collectionEfficiency == null && (
                  <div className="mt-1 px-6 text-center text-[11px] font-bold text-content-secondary">
                    لا توجد إيرادات في الفترة بعد
                  </div>
                )}
              </div>
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={[
                      { name: "تحصيل", value: collectionEfficiency ?? 0 },
                      { name: "معلق", value: 100 - (collectionEfficiency ?? 0) },
                    ]}
                    innerRadius={85}
                    outerRadius={110}
                    paddingAngle={8}
                    dataKey="value"
                    stroke="none"
                  >
                    <Cell fill="var(--accent)" stroke="none" />
                    <Cell fill="var(--danger)" stroke="none" opacity={0.1} />
                  </Pie>
                </PieChart>
              </ResponsiveContainer>
            </div>
          </PremiumCard>

          <PremiumCard className="border-accent/10 bg-accent/5">
            <div className="mb-6 flex items-center justify-between">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-accent text-white shadow-accent">
                <Target size={22} />
              </div>
              <Badge variant="default" className="text-[11px] font-black">
                مؤشر محسوب
              </Badge>
            </div>
            <p className="text-sm font-bold leading-7 text-content">
              {expenseShare == null
                ? "لا توجد إيرادات في الفترة الحالية بعد، فلا يمكن حساب حصة المصروفات من الإيرادات."
                : expenseShare > 50
                  ? `المصروفات المعتمدة تمثل ${Math.round(expenseShare)}% من إيرادات الفترة الحالية — أعلى من النصف. يُفضّل مراجعة بنود المشتريات الاستهلاكية.`
                  : `المصروفات المعتمدة تمثل ${Math.round(expenseShare)}% من إيرادات الفترة الحالية. لا يوجد انحراف يستدعي التدقيق الآن.`}
            </p>
            <Button
              variant="outline"
              onClick={() => navigate("/expenses")}
              className="mt-8 w-full text-[10px] font-black h-12 rounded-xl"
            >
              مراجعة المصروفات <TrendingDown size={16} className="me-2" />
            </Button>
          </PremiumCard>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 pb-8 sm:grid-cols-3 xl:grid-cols-3">
        {[
          {
            label: "التقارير المالية",
            icon: TrendingUp,
            to: "/owner/financial",
          },
          { label: "كشف الرواتب", icon: Wallet, to: "/owner/payroll" },
          { label: "خزينة المحل", icon: Banknote, to: "/owner/cashbox" },
          { label: "المصروفات", icon: Receipt, to: "/expenses" },
          {
            label: "تقارير الموظفين",
            icon: Users,
            to: "/owner/employee-reports",
          },
          {
            label: "الملخص اليومي",
            icon: Activity,
            to: "/owner/daily-summary",
          },
        ].map((item, idx) => (
          <button
            key={item.label}
            type="button"
            onClick={() => navigate(item.to)}
            className="group flex min-h-[10rem] flex-col items-center justify-center gap-4 rounded-[2rem] border border-line bg-raised/40 p-5 text-center transition-all duration-500 hover:border-accent/20 hover:bg-accent/5"
          >
            <div className="rounded-[1.25rem] bg-sunken p-4 text-content-secondary transition-all duration-500 group-hover:bg-accent group-hover:text-white">
              <item.icon size={28} strokeWidth={1.8} />
            </div>
            <span className="text-[10px] font-black tracking-widest text-content-secondary transition-colors group-hover:text-accent">
              {item.label}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
