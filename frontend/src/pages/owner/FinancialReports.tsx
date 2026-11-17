import { useState } from "react";



import { EmptyState } from "@/components/shared/EmptyState";


import {



  Activity,



  AlertTriangle,






  BellRing,



  Calculator,



  Calendar,



  ChevronDown,



  CreditCard,



  Download,



  FileDown,



  Info,



  LayoutGrid,



  Play,



  Receipt,



  RefreshCw,



  Sparkles,



  Trash2,



  Wallet,



  Zap,



} from "lucide-react";









import { staticURL } from "@/services/api";



import { Card, CardContent } from "@/components/ui/card";



import { Button } from "@/components/ui/button";



import { Badge } from "@/components/ui/badge";



import { Switch } from "@/components/ui/switch";



import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";



import { Dialog, DialogContent } from "@/components/ui/dialog";



import {



  Select,



  SelectContent,



  SelectItem,



  SelectTrigger,



  SelectValue,



} from "@/components/ui/select";



import { cn, formatCurrency } from "@/lib/core/utils";



import { useTranslation } from "react-i18next";



import { getIntlLocale } from "@/lib/format/locale";



import {



  ContentPanel,






  SkeletonCard,



} from "@/components/shared/PremiumUI";



import {



  ChartCard,



} from "@/components/shared/DisplayComponents";



import {



  AnomalyAlerts,



  CashflowTab,



  CHART_COLORS,



  DrilldownPanel,



  FilterBar,



  ForecastTab,



  KpiRow,



  MonthlyTargetProgress,



  REPORT_EXPORTS,



  useFinancialReports,



} from "@/features/financial-reports";
import { FinancialHero } from "@/features/reports";















export default function FinancialReports() {



  const { t, i18n } = useTranslation("owner");



  const locale = getIntlLocale(i18n.resolvedLanguage || i18n.language || "ar");



  const {



    fromDate,



    setFromDate,



    toDate,



    setToDate,



    preset,



    loading,



    refreshing,



    hasLoaded,



    loadError,



    exporting,



    lastUpdated,



    financials,



    monthly,



    monthlyLoading,



    monthlyLoaded,



    autoRefresh,



    setAutoRefresh,



    monthlyTarget,



    editingTarget,



    setEditingTarget,



    targetDraft,



    setTargetDraft,



    savingTarget,



    schedules,



    schedLoading,



    schedBusyId,



    schedFreq,



    setSchedFreq,



    schedChannel,



    setSchedChannel,



    schedPhone,



    setSchedPhone,



    canEditTarget,



    hasData,



    paymentsWithPct,



    topPayment,



    topExpense,



    topDays,



    maxDayNet,



    monthStart,



    isCurrentMonth,



    currentMonthRevenue,



    targetProgress,



    selectedDay,



    setSelectedDay,



    selectedExpenseCategory,



    setSelectedExpenseCategory,



    selectedPayment,



    setSelectedPayment,



    dayInvoices,



    dayExpenses,



    anomalies,



    anomalyDates,



    paymentInvoices,



    categoryMovements,



    forecast,



    aiInsights,



    fetchFinancials,



    fetchSixMonths,



    applyPreset,



    handleCreateSchedule,



    handleToggleSchedule,



    handleDeleteSchedule,



    handleRunScheduleNow,



    handleSaveTarget,



    handleExport,



    handleExportDay,



    handleExportCategory,



    handleExportPayment,



  } = useFinancialReports();







  const [activeTab, setActiveTab] = useState("overview");



  const [showPrev, setShowPrev] = useState(false);



  const [showQuick, setShowQuick] = useState(true);







  const drillOpen = Boolean(selectedDay || selectedExpenseCategory || selectedPayment);



  const closeDrill = () => {



    setSelectedDay(null);



    setSelectedExpenseCategory(null);



    setSelectedPayment(null);



  };







  const handlePrint = () => {



    window.print();



  };







  const handleInspectAnomalyDay = (date: string) => {



    const t = financials.dailyTrends.find((d) => d.date === date);



    if (t) {



      setSelectedExpenseCategory(null);



      setSelectedPayment(null);



      setSelectedDay(t);



    }



  };







  if (loading && !hasLoaded) {



    return (



      <div className="erp-page-container space-y-6 pb-16">



        <div className="flex flex-col items-center gap-4 py-16 text-center">



          <Sparkles className="h-10 w-10 animate-pulse text-primary" />



          <p className="text-[11px] font-black uppercase tracking-[0.3em] text-muted">



            {t("finRep.loading")}



          </p>



        </div>



        <div data-stats-grid="true">



          <SkeletonCard variant="stats" />



          <SkeletonCard variant="stats" />



          <SkeletonCard variant="stats" />



          <SkeletonCard variant="stats" />



        </div>



        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">



          <SkeletonCard variant="chart" className="lg:col-span-2" height={320} />



          <SkeletonCard variant="chart" height={320} />



        </div>



      </div>



    );



  }







  if (loadError && !hasData && hasLoaded) {



    return (



      <EmptyState



        variant="section"



        icon={RefreshCw}



        title={t("finRep.loadFailedTitle")}



        message={t("finRep.loadFailedMessage", { from: fromDate, to: toDate })}



      />



    );



  }







  const quickMetrics = [



    { icon: Receipt, key: "invoices", label: t("finRep.quick.invoices"), value: String(financials.invoiceCount) },



    { icon: Calculator, key: "avgTicket", label: t("finRep.quick.avgTicket"), value: formatCurrency(financials.avgTicket) },



    { icon: CreditCard, key: "topPayment", label: t("finRep.quick.topPayment"), value: topPayment ? topPayment.label : "—" },



    {



      icon: Activity,



      key: "bestDay", label: t("finRep.quick.bestDay"),



      value: financials.bestDay ? formatCurrency(financials.bestDay.net) : "—",



    },



  ];







  return (



    <div className="erp-page-container space-y-6 pb-16">



      <FinancialHero
        revenue={financials.revenue}
        net={financials.netProfit}
        expenses={financials.expenses}
        marginPct={financials.margin}
        growthRevenue={financials.growth.revenue}
        growthNet={financials.growth.net}
        growthExpenses={financials.growth.expenses}
        isFetching={refreshing}
        onRefresh={() => fetchFinancials()}
        onPrint={handlePrint}
      />







      <FilterBar



        fromDate={fromDate}



        toDate={toDate}



        preset={preset}



        lastUpdated={lastUpdated}



        prevRange={financials.prevRange}






        autoRefresh={autoRefresh}



        setFromDate={setFromDate}



        setToDate={setToDate}



        setAutoRefresh={setAutoRefresh}



        applyPreset={applyPreset}

      />







      <KpiRow financials={financials} />







      {/* Quick metrics — collapsible */}



      <Card>



        <CardContent className="p-4 sm:p-5">



          <button



            type="button"



            onClick={() => setShowQuick((v) => !v)}



            aria-expanded={showQuick}



            className="flex w-full items-center justify-between gap-2 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"



          >



            <span className="text-xs font-black uppercase tracking-widest text-muted">



              {t("finRep.quickPanelTitle")}



            </span>



            <ChevronDown



              size={16}



              className={cn("text-muted transition-transform", showQuick && "rotate-180")}



            />



          </button>



          {showQuick && (



            <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">



              {quickMetrics.map((m) => (



                <div



                  key={m.key}



                  className="flex min-w-0 items-center gap-3 rounded-2xl border border-border/60 bg-soft/60 p-3"



                >



                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-card text-primary shadow-sm">



                    <m.icon size={18} />



                  </div>



                  <div className="min-w-0">



                    <p className="truncate text-[10px] font-black uppercase tracking-widest text-muted">



                      {m.label}



                    </p>



                    <p className="truncate text-sm font-black tabular-nums text-main" title={m.value}>



                      {m.value}



                    </p>



                  </div>



                </div>



              ))}



            </div>



          )}



        </CardContent>



      </Card>







      {/* Main tabs — same pattern as Settings / HRManagement */}



      <Tabs value={activeTab} onValueChange={setActiveTab}>



        <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1 scroll-x p-1.5 print:hidden">



          <TabsTrigger value="overview" className="gap-1.5 text-xs font-black">



            <LayoutGrid size={14} /> {t("finRep.tabs.overview")}



          </TabsTrigger>



          <TabsTrigger value="cashflow" className="gap-1.5 text-xs font-black">



            <Activity size={14} /> {t("finRep.tabs.cashflow")}



          </TabsTrigger>



          <TabsTrigger value="expenses" className="gap-1.5 text-xs font-black">



            <Wallet size={14} /> {t("finRep.tabs.expenses")}



          </TabsTrigger>



          <TabsTrigger value="forecast" className="gap-1.5 text-xs font-black">



            <Zap size={14} /> {t("finRep.tabs.forecast")}



          </TabsTrigger>



          <TabsTrigger value="reports" className="gap-1.5 text-xs font-black">



            <BellRing size={14} /> {t("finRep.tabs.reports")}



          </TabsTrigger>



        </TabsList>







        {/* ── Overview ─────────────────────────────── */}



        <TabsContent value="overview" className="mt-4 space-y-6">



          <MonthlyTargetProgress



            monthlyTarget={monthlyTarget}



            currentMonthRevenue={currentMonthRevenue}



            targetProgress={targetProgress}



            monthStart={monthStart}



            toDate={toDate}



            editingTarget={editingTarget}



            targetDraft={targetDraft}



            savingTarget={savingTarget}



            canEditTarget={canEditTarget}



            disabledReason={



              isCurrentMonth



                ? null



                : t("finRep.targetOutOfMonth")



            }



            onTargetDraftChange={setTargetDraft}



            onEditTarget={() => setEditingTarget(true)}



            onCancelEditTarget={() => {



              setEditingTarget(false);



              setTargetDraft(String(Math.round(monthlyTarget)));



            }}



            onSaveTarget={handleSaveTarget}



          />







          <AnomalyAlerts anomalies={anomalies} onInspectDay={handleInspectAnomalyDay} />







          <ContentPanel



            title={



              <span className="flex items-center gap-2">



                <Calendar size={16} className="text-primary" /> {t("finRep.topDaysTitle")}



              </span>



            }



            subtitle={t("finRep.topDaysSubtitle")}



          >



            {!topDays.length || !hasData ? (



              <div className="flex flex-col items-center gap-2 py-10 text-center">



                <Calendar size={26} className="text-muted" />



                <p className="text-sm font-black text-main">{t("finRep.topDaysEmptyTitle")}</p>



                <p className="text-xs font-bold text-muted">{t("finRep.topDaysEmptyHint")}</p>



              </div>



            ) : (



              <div className="space-y-3">



                {topDays.map((d, i) => (



                  <button



                    key={d.isBucket && d.rangeEnd ? `${d.date}_${d.rangeEnd}` : d.date}



                    type="button"



                    onClick={() => {



                      setSelectedExpenseCategory(null);



                      setSelectedPayment(null);



                      setSelectedDay(d);



                    }}



                    className="flex w-full items-center gap-3 rounded-2xl border border-border/50 bg-soft/50 p-3 text-right transition-colors hover:bg-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"



                  >



                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-card text-sm font-black text-main shadow-sm">



                      {i + 1}



                    </div>



                    <div className="min-w-0 flex-1">



                      <div className="flex items-center justify-between gap-2">



                        <span className="flex items-center gap-1.5 text-xs font-black tabular-nums text-main">



                          {t("finRep.rangeBucket", { from: d.date, to: d.rangeEnd })}



                          {anomalyDates.has(d.date) && (



                            <span title={t("finRep.anomalyDayTitle")}>



                              <AlertTriangle size={12} className="text-amber-600" />



                            </span>



                          )}



                        </span>



                        <span



                          className={cn(



                            "shrink-0 text-xs font-black tabular-nums",



                            d.net >= 0 ? "text-emerald-600" : "text-rose-600",



                          )}



                        >



                          {formatCurrency(d.net)}



                        </span>



                      </div>



                      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-border/60">



                        <div



                          className={cn(



                            "h-full rounded-full",



                            d.net >= 0 ? "bg-emerald-500" : "bg-rose-500",



                          )}



                          style={{ width: `${Math.max(4, (Math.abs(d.net) / Math.abs(maxDayNet)) * 100)}%` }}



                        />



                      </div>



                      <p className="mt-1 truncate text-[10px] font-bold tabular-nums text-muted">



                        {t("finRep.dayLine", { rev: formatCurrency(d.rev), exp: formatCurrency(d.exp) })}



                      </p>



                    </div>



                  </button>



                ))}



              </div>



            )}



          </ContentPanel>



        </TabsContent>







        <TabsContent value="cashflow" className="mt-4">



          <CashflowTab



            financials={financials}



            paymentsWithPct={paymentsWithPct}



            selectedPayment={selectedPayment}



            showPrev={showPrev}



            setShowPrev={setShowPrev}



            setSelectedDay={setSelectedDay}



            setSelectedExpenseCategory={setSelectedExpenseCategory}



            setSelectedPayment={setSelectedPayment}



          />



        </TabsContent>







        {/* ── Expenses ───────────────────────────────── */}



        <TabsContent value="expenses" className="mt-4">



          <ChartCard



            title={t("finRep.expensesTab.title")}



            subtitle={t("finRep.expensesTab.subtitle")}



            data={financials.expenseCategories}



            height={280}



            emptyTitle={t("finRep.expensesTab.emptyTitle")}



            emptyHint={t("finRep.expensesTab.emptyHint")}



            className="overflow-hidden"



            badge={



              topExpense ? <Badge className="shrink-0">{formatCurrency(topExpense.value)}</Badge> : undefined



            }



          >



            <div className="grid grid-cols-1 gap-2 md:grid-cols-2">



              {financials.expenseCategories.slice(0, 6).map((c, i) => {



                const pct = financials.expenses > 0 ? (c.value / financials.expenses) * 100 : 0;



                const active = selectedExpenseCategory?.name === c.name;



                return (



                  <button



                    key={`${c.name}-${i}`}



                    type="button"



                    onClick={() => {



                      setSelectedDay(null);



                      setSelectedPayment(null);



                      setSelectedExpenseCategory(active ? null : c);



                    }}



                    aria-pressed={active}



                    className={cn(



                      "space-y-1.5 rounded-xl border p-3 text-right transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40",



                      active



                        ? "border-primary bg-primary/5"



                        : "border-transparent hover:border-border/60 hover:bg-soft/50",



                    )}



                  >



                    <div className="flex items-center justify-between gap-3">



                      <span className="truncate text-xs font-black text-main">{c.name}</span>



                      <span className="shrink-0 text-xs font-black tabular-nums text-main">



                        {formatCurrency(c.value)} • {pct.toFixed(0)}%



                      </span>



                    </div>



                    <div className="h-2 overflow-hidden rounded-full bg-soft">



                      <div



                        className="h-full rounded-full transition-all"



                        style={{



                          width: `${Math.max(4, Math.min(100, pct))}%`,



                          backgroundColor: CHART_COLORS[i % CHART_COLORS.length],



                        }}



                      />



                    </div>



                  </button>



                );



              })}



            </div>



          </ChartCard>



        </TabsContent>







        <TabsContent value="forecast" className="mt-4 space-y-6">



          <ForecastTab



            monthly={monthly}



            monthlyLoading={monthlyLoading}



            monthlyLoaded={monthlyLoaded}



            forecast={forecast}



            aiInsights={aiInsights}



            fetchSixMonths={fetchSixMonths}



          />



        </TabsContent>







        {/* ── Reports & schedules ──────────────────── */}



        <TabsContent value="reports" className="mt-4 space-y-6">



          {canEditTarget && (



            <ContentPanel



              title={



                <span className="flex items-center gap-2">



                  <BellRing size={16} className="text-teal-600" /> {t("finRep.sched.title")}



                </span>



              }



              subtitle={t("finRep.sched.subtitle")}



              className="print:hidden"



            >



              <div className="space-y-4">



                <div className="flex flex-wrap items-end gap-2 rounded-2xl border border-dashed border-border bg-soft/60 p-3">



                  <label className="flex min-w-32 flex-1 flex-col gap-1 text-[11px] font-black text-muted sm:flex-none">



                    {t("finRep.sched.frequency")}



                    <Select value={schedFreq} onValueChange={setSchedFreq}>



                      <SelectTrigger className="h-10 rounded-xl text-xs font-black">



                        <SelectValue placeholder={t("finRep.sched.freqPlaceholder")} />



                      </SelectTrigger>



                      <SelectContent>



                        <SelectItem value="daily">{t("finRep.sched.freqDaily")}</SelectItem>



                        <SelectItem value="weekly">{t("finRep.sched.freqWeekly")}</SelectItem>



                        <SelectItem value="monthly">{t("finRep.sched.freqMonthly")}</SelectItem>



                      </SelectContent>



                    </Select>



                  </label>



                  <label className="flex min-w-36 flex-1 flex-col gap-1 text-[11px] font-black text-muted sm:flex-none">



                    {t("finRep.sched.channel")}



                    <Select value={schedChannel} onValueChange={setSchedChannel}>



                      <SelectTrigger className="h-10 rounded-xl text-xs font-black">



                        <SelectValue placeholder={t("finRep.sched.channelPlaceholder")} />



                      </SelectTrigger>



                      <SelectContent>



                        <SelectItem value="notification">{t("finRep.sched.channelNotification")}</SelectItem>



                        <SelectItem value="whatsapp">{t("finRep.sched.channelWhatsapp")}</SelectItem>



                        <SelectItem value="both">{t("finRep.sched.channelBoth")}</SelectItem>



                      </SelectContent>



                    </Select>



                  </label>



                  {(schedChannel === "whatsapp" || schedChannel === "both") && (



                    <label className="flex min-w-40 flex-1 flex-col gap-1 text-[11px] font-black text-muted sm:flex-none">



                      {t("finRep.sched.phoneLabel")}



                      <input



                        value={schedPhone}



                        onChange={(e) => setSchedPhone(e.target.value)}



                        placeholder="01xxxxxxxxx"



                        dir="ltr"



                        className="h-10 rounded-xl border border-border bg-card px-3 text-xs font-black tabular-nums text-main outline-none focus-visible:ring-2 focus-visible:ring-primary/40"



                      />



                    </label>



                  )}



                  <Button



                    onClick={handleCreateSchedule}



                    loading={schedBusyId === "new"}



                    disabled={schedBusyId !== null}



                    className="h-10 gap-2 text-xs font-black"



                  >



                    <BellRing size={15} /> {t("finRep.sched.create")}



                  </Button>



                </div>







                {schedLoading ? (



                  <p className="py-6 text-center text-xs font-bold text-muted">{t("finRep.sched.loading")}</p>



                ) : schedules.length === 0 ? (



                  <div className="flex flex-col items-center gap-2 py-6 text-center">



                    <BellRing size={24} className="text-muted" />



                    <p className="text-sm font-black text-main">{t("finRep.sched.emptyTitle")}</p>



                    <p className="text-xs font-bold text-muted">{t("finRep.sched.emptyHint")}</p>



                  </div>



                ) : (



                  <div className="space-y-2">



                    {schedules.map((s) => (



                      <div



                        key={s.id}



                        className={cn(



                          "flex flex-col gap-3 rounded-xl border p-3 sm:flex-row sm:items-center sm:justify-between",



                          s.is_active ? "border-border/60 bg-card" : "border-border/40 bg-soft/40 opacity-70",



                        )}



                      >



                        <div className="min-w-0">



                          <p className="truncate text-xs font-black text-main">



                            {s.name} • {t("finRep.sched." + (s.frequency === "daily" ? "freqDaily" : s.frequency === "weekly" ? "freqWeekly" : "freqMonthly"))} •{" "}



                            {t("finRep.sched." + (s.channel === "notification" ? "channelNotification" : s.channel === "whatsapp" ? "channelWhatsapp" : "channelBothShort"))}



                          </p>



                          <p className="mt-1 text-[10px] font-bold tabular-nums text-muted">



                            {s.last_run_at



                              ? t("finRep.sched.lastRun", { time: s.last_run_at.slice(0, 16).replace("T", " "), status: t("finRep.sched." + (s.last_status === "ok" ? "statusOk" : "statusFailed")) })



                              : t("finRep.sched.notRun")}



                            {s.next_run_at ? t("finRep.sched.nextRun", { time: s.next_run_at.slice(0, 16).replace("T", " ") }) : ""}



                          </p>



                          {s.last_summary && (



                            <p className="mt-1 line-clamp-2 text-[10px] font-bold leading-relaxed text-muted">



                              {s.last_summary}



                            </p>



                          )}



                          {s.last_pdf_url && (



                            <a



                              href={`${staticURL}${s.last_pdf_url}`}



                              target="_blank"



                              rel="noopener noreferrer"



                              className="mt-1.5 inline-flex items-center gap-1.5 rounded-lg border border-border bg-soft/60 px-2.5 py-1 text-[10px] font-black text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"



                            >



                              <FileDown size={12} /> {t("finRep.sched.downloadPdf")}



                            </a>



                          )}



                        </div>



                        <div className="flex shrink-0 items-center gap-2">



                          <label className="flex items-center gap-2 text-[10px] font-black text-muted">



                            <Switch



                              checked={s.is_active}



                              onCheckedChange={() => handleToggleSchedule(s)}



                              aria-label={t("finRep.sched.toggleAria")}



                            />



                            {t("finRep.sched." + (s.is_active ? "activeOn" : "activeOff"))}



                          </label>



                          <Button



                            size="sm"



                            variant="outline"



                            onClick={() => handleRunScheduleNow(s)}



                            loading={schedBusyId === s.id}



                            disabled={schedBusyId !== null}



                            className="gap-1.5 text-[11px] font-black"



                            title={t("finRep.sched.runNowTitle")}



                          >



                            <Play size={13} /> {t("finRep.sched.runNow")}



                          </Button>



                          <Button



                            size="sm"



                            variant="ghost"



                            onClick={() => handleDeleteSchedule(s)}



                            disabled={schedBusyId !== null}



                            className="gap-1.5 text-[11px] font-black text-rose-600"



                            aria-label={t("finRep.sched.deleteAria")}



                          >



                            <Trash2 size={13} />



                          </Button>



                        </div>



                      </div>



                    ))}



                  </div>



                )}



              </div>



            </ContentPanel>



          )}







          <ContentPanel



            title={



              <span className="flex items-center gap-2">



                <span className="rounded-xl bg-primary p-2 text-white">



                  <LayoutGrid size={16} />



                </span>



                {t("finRep.exports.title")}



              </span>



            }



            subtitle={t("finRep.exports.subtitle", { from: fromDate, to: toDate })}



            className="print:hidden"



          >



            {!hasData && (



              <p className="mb-4 rounded-xl border border-dashed border-border bg-soft/60 px-3 py-2 text-[11px] font-bold text-muted">



                {t("finRep.exports.emptyNote")}



              </p>



            )}



            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">



              {REPORT_EXPORTS.map((item) => (



                <div



                  key={item.endpoint}



                  className="group flex flex-col gap-4 rounded-2xl border border-border/60 bg-card p-5 transition-shadow hover:shadow-soft"



                >



                  <div className="flex items-start justify-between gap-3">



                    <div



                      className={cn(



                        "flex h-12 w-12 items-center justify-center rounded-2xl transition-transform group-hover:scale-105",



                        item.color,



                      )}



                    >



                      <item.icon size={24} />



                    </div>



                    <Badge variant="outline" className="text-[9px] font-black uppercase tracking-widest opacity-70">



                      {item.format}



                    </Badge>



                  </div>



                  <div>



                    <h3 className="mb-1.5 text-base font-black text-main">{t(item.title)}</h3>



                    <p className="mb-2.5 text-xs font-bold leading-relaxed text-muted">{t(item.desc)}</p>



                    <div className="flex items-start gap-2 rounded-xl border border-dashed border-border bg-soft/60 p-2.5">



                      <Info size={14} className="mt-0.5 shrink-0 text-primary" />



                      <p className="text-[11px] font-bold leading-relaxed text-muted">{t(item.details)}</p>



                    </div>



                  </div>



                  <Button



                    onClick={() => handleExport(item.endpoint, item.file, item.type)}



                    loading={exporting === item.endpoint}



                    disabled={exporting !== null || !hasData}



                    title={!hasData ? t("finRep.exports.noDataTitle") : t("finRep.exports.exportNow")}



                    className="mt-auto h-11 w-full gap-2 rounded-xl text-xs font-black"



                  >



                    <Download size={16} /> {t("finRep.exports.exportNow")}



                  </Button>



                </div>



              ))}



            </div>



          </ContentPanel>



        </TabsContent>



      </Tabs>







      {/* Drill-down dialog — replaces the inline panel that pushed content */}



      <Dialog



        open={drillOpen}



        onOpenChange={(open) => {



          if (!open) closeDrill();



        }}



      >



        <DialogContent className="max-h-[90dvh] overflow-y-auto">



          <DrilldownPanel



            selectedDay={selectedDay}



            selectedExpenseCategory={selectedExpenseCategory}



            selectedPayment={selectedPayment}



            dayInvoices={dayInvoices}



            dayExpenses={dayExpenses}



            financials={financials}



            categoryMovements={categoryMovements}



            paymentInvoices={paymentInvoices}



            onClose={closeDrill}



            onExportDay={handleExportDay}



            onExportCategory={handleExportCategory}



            onExportPayment={handleExportPayment}



            onPrint={handlePrint}



          />



        </DialogContent>



      </Dialog>







      {/* Status footer */}



      <div className="flex flex-col items-center justify-center gap-2 border-t border-border/60 py-5 text-center">



        <span className="text-[10px] font-black uppercase tracking-widest text-muted">



          {t("finRep.status.lastAudit", { time: lastUpdated.toLocaleString(locale, { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: true }), from: fromDate, to: toDate })}



          {financials.prevRange && t("finRep.status.compare", { from: financials.prevRange.from, to: financials.prevRange.to })}



        </span>



        {financials.truncated && (



          <Badge variant="outline" className="gap-1.5 border-amber-500/40 bg-amber-500/10 text-[10px] font-black text-amber-700">



            <AlertTriangle size={12} />



            {t("finRep.status.truncated", { count: financials.invoiceCount, total: financials.totalInvoices })}



          </Badge>



        )}



        {refreshing && (



          <span className="text-[10px] font-black uppercase tracking-widest text-primary">



            {t("finRep.status.refreshing")}



          </span>



        )}



        {autoRefresh && (



          <span className="text-[10px] font-black uppercase tracking-widest text-emerald-600">



            {t("finRep.status.autoOn")}



          </span>



        )}



      </div>



    </div>



  );



}



