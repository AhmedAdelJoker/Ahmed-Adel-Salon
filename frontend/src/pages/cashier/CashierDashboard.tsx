import { Boxes, RefreshCw, Wallet, Zap } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useAppLocale } from "@/hooks/useAppLocale";
import {
  DashboardErrorBanner,
  DashboardSection,
} from "@/components/shared/DashboardKit";
import { formatCurrency, cn } from "@/lib/core/utils";
import { PageHeader, PremiumCard } from "@/components/shared/PremiumUI";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  useCashierDashboard,
  DashboardStats,
  TodayInvoicesList,
  ViewInvoiceModal,
  AdjustmentRequestModal,
  quickActions,
} from "@/features/cashier-dashboard";

export default function CashierDashboard() {
  const { t } = useTranslation("dashboards");
  const { locale } = useAppLocale();
  const {
    user,
    summary,
    filteredTodayInvoices,
    loading,
    refreshing,
    error,
    searchTerm,
    setSearchTerm,
    lastRefresh,
    viewInvoice,
    setViewInvoice,
    adjInvoice,
    setAdjInvoice,
    adjForm,
    setAdjForm,
    submittingAdj,
    loadData,
    handleViewInvoice,
    handlePrintInvoice,
    handleRequestAdjustment,
    submitAdjustment,
  } = useCashierDashboard();

  const navigate = useNavigate();

  if (loading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <div className="flex flex-col items-center gap-4 text-accent">
          <Zap className="h-10 w-10 animate-pulse" />
          <p className="text-[11px] font-black text-content-secondary">
            {t("cashier.loadingPrepare")}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="erp-page space-y-8 pb-12">
      <PageHeader className={undefined}
        title={t("cashier.welcome", {
          name: user?.full_name || t("cashier.welcomeFallback"),
        })}
        subtitle={t("cashier.lastUpdate", {
          time: lastRefresh.toLocaleTimeString(locale, {
            hour: "2-digit",
            minute: "2-digit",
          }),
        })}
        badge={t("cashier.badge")}
        icon={Zap}
        actions={
          <div className="flex items-center gap-3">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => loadData(true)}
              disabled={refreshing}
              className="h-9 w-9 rounded-xl"
              title={t("shared.refreshData")}
              aria-label={t("shared.refreshData")}
            >
              <RefreshCw
                size={16}
                className={cn(refreshing && "animate-spin")}
              />
            </Button>
            <Badge
              variant={summary?.has_open_shift ? "success" : "warning"}
              className="h-10 px-4 rounded-xl font-black text-[11px]"
            >
              <div
                className={cn(
                  "h-1.5 w-1.5 rounded-full ms-2",
                  summary?.has_open_shift
                    ? "bg-white animate-pulse"
                    : "bg-white",
                )}
              />
              {summary?.has_open_shift
                ? t("cashier.shiftActive")
                : t("cashier.shiftClosed")}
            </Badge>
            {!summary?.has_open_shift && (
              <Button
                onClick={() => navigate("/pos")}
                className="h-10 rounded-xl px-6 premium-button"
              >
                {t("cashier.startShift")}
              </Button>
            )}
          </div>
        }
      />

      {error && (
        <DashboardErrorBanner
          message={t("cashier.loadFailed")}
          retryLabel={t("shared.retry")}
          onRetry={() => void loadData(true)}
        />
      )}

      <DashboardStats summary={summary} />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2 space-y-6">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
            {quickActions.map((action, idx) => (
              <Link key={idx} to={action.link}>
                <PremiumCard
                  delay={idx * 0.05}
                  hoverable={false}
                  className="flex flex-col items-center gap-3 p-4 text-center group h-full"
                >
                  <div
                    className={cn(
                      "flex h-12 w-12 items-center justify-center rounded-2xl transition-all duration-300 group-hover:scale-110",
                      action.variant === "primary"
                        ? "bg-accent-soft text-accent"
                        : action.variant === "success"
                          ? "bg-success-soft text-success"
                          : action.variant === "info"
                            ? "bg-info-soft text-info"
                            : action.variant === "warning"
                              ? "bg-warning-soft text-warning"
                              : "bg-danger-soft text-danger",
                    )}
                  >
                    <action.icon size={24} />
                  </div>
                  <div className="space-y-1">
                    <p className="text-xs font-black text-content">
                      {t(action.titleKey)}
                    </p>
                    <p className="text-[11px] font-bold text-content-secondary">
                      {t(action.descKey)}
                    </p>
                  </div>
                </PremiumCard>
              </Link>
            ))}
          </div>

          <TodayInvoicesList
            invoices={filteredTodayInvoices}
            searchTerm={searchTerm}
            onSearchChange={(v) => setSearchTerm(v)}
            onArchive={() => navigate("/invoices")}
            onView={handleViewInvoice}
            onPrint={handlePrintInvoice}
            onRequestAdjustment={handleRequestAdjustment}
          />
        </div>

        <div className="space-y-6">
          <PremiumCard
            className="border-line bg-raised"
            hoverable={false}
          >
            <div className="space-y-5">
              <div className="flex items-center justify-between">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent-soft text-accent">
                  <Wallet size={20} />
                </div>
                <Badge variant="outline" className="text-[11px] font-black">
                  {t("cashier.todayCollection")}
                </Badge>
              </div>
              <div>
                <p className="text-[11px] font-bold text-content-secondary">
                  {t("cashier.totalCashCard")}
                </p>
                <h2 className="mt-1 text-3xl font-black tracking-tight tabular-nums text-content">
                  {formatCurrency(summary?.today_sales || 0)}
                </h2>
              </div>
              <div className="grid grid-cols-3 gap-1 border-t border-line pt-4 sm:gap-2">
                <div className="min-w-0 text-center">
                  <p className="truncate text-[11px] font-bold text-content-secondary">{t("cashier.invoices")}</p>
                  <p className="truncate text-sm font-black tabular-nums text-content">
                    {summary?.invoices_count || 0}
                  </p>
                </div>
                <div className="min-w-0 text-center">
                  <p className="truncate text-[11px] font-bold text-content-secondary">{t("cashier.customers")}</p>
                  <p className="truncate text-sm font-black tabular-nums text-content">
                    {summary?.customers_count || 0}
                  </p>
                </div>
                <div className="min-w-0 text-center">
                  <p className="truncate text-[11px] font-bold text-content-secondary">{t("cashier.shift")}</p>
                  <p className="truncate text-sm font-black tabular-nums text-content">
                    #{summary?.current_shift_id || "---"}
                  </p>
                </div>
              </div>
            </div>
          </PremiumCard>

          <DashboardSection title={t("cashier.lowStockTitle")} icon={Boxes}>
            {summary?.low_stock_count > 0 ? (
              <div className="rounded-xl bg-warning-soft p-4 border border-warning/20">
                <p className="text-[11px] font-bold leading-relaxed text-warning-strong">
                  {t("cashier.lowStockMessage", { count: summary.low_stock_count })}
                </p>
                <Link to="/inventory">
                  <Button
                    variant={("link" as any)}
                    className="p-0 h-auto text-[11px] font-black text-warning-strong underline mt-2"
                  >
                    {t("cashier.lowStockReview")}
                  </Button>
                </Link>
              </div>
            ) : (
              <div className="text-center py-4">
                <Boxes size={32} className="mx-auto text-content-secondary/30 mb-2" />
                <p className="text-[11px] font-black text-content-secondary">
                  {t("cashier.stockStable")}
                </p>
              </div>
            )}
          </DashboardSection>
        </div>
      </div>

      <ViewInvoiceModal
        viewInvoice={viewInvoice}
        setViewInvoice={setViewInvoice}
        onPrint={handlePrintInvoice}
      />

      <AdjustmentRequestModal
        adjInvoice={adjInvoice}
        setAdjInvoice={setAdjInvoice}
        adjForm={adjForm}
        setAdjForm={setAdjForm}
        submittingAdj={submittingAdj}
        onSubmit={submitAdjustment}
      />
    </div>
  );
}
