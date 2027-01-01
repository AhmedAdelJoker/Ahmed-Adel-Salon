/** Customers CustomerDetailsDialog (moved from Customers page, no logic changes). */
import { Archive, Clock, CreditCard, FileText, History, RotateCcw, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatCurrency, formatDateTime, cn } from "@/lib/core/utils";
import { useTranslation } from "react-i18next";
import CustomerMiniStat from "@/features/customers/components/CustomerMiniStat";
import CustomerDetails360 from "@/features/customers/components/CustomerDetails360";
import {
  customerName,
  getInitials,
  getTierInfo,
  secondPhone,
} from "@/features/customers/utils/customer";
import { TABLE_MAX_ROWS } from "@/lib/ui/tablePagination";
import type {
  Customer,
  CustomerActivityLog,
  CustomerAppointmentLike,
  CustomerInvoiceSummary,
} from "@/features/customers/types";

export default function CustomerDetailsDialog({
  open,
  onOpenChange,
  customer,
  loading,
  onEdit,
  onClose,
  archived = false,
  onRestore,
  lastVisit,
  activityLogs = [],
  invoices = [],
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  customer: Customer | null;
  loading: boolean;
  onEdit?: () => void;
  onClose: () => void;
  /** Archive mode: hides editing, shows archive metadata + restore action. */
  archived?: boolean;
  onRestore?: () => void;
  /** Pre-computed last visit date string (from appointments), if available. */
  lastVisit?: string | null;
  /** Activity logs for tier change history extraction. */
  activityLogs?: CustomerActivityLog[];
  /** Invoices for extracting applied discounts/coupons. */
  invoices?: CustomerInvoiceSummary[];
}) {
  const { t, i18n } = useTranslation("customers");
  const dateLocale = i18n.language.startsWith("ar") ? "ar-EG" : "en-GB";

  // Resolve last visit from: explicit prop > customer.last_visit > customer.last_visit_at
  // > most recent completed appointment date (sorted desc).
  const resolvedLastVisit = (() => {
    if (!customer) return null;
    if (lastVisit) return lastVisit;
    if (customer.last_visit) return customer.last_visit;
    if (customer.last_visit_at) return customer.last_visit_at;
    if (customer.appointments && customer.appointments.length > 0) {
      const completed = customer.appointments.filter((a: CustomerAppointmentLike) =>
        ["completed", "done", "checked_out", "paid"].includes(
          String(a.status || "").toLowerCase(),
        ),
      );
      if (completed.length > 0) {
        const sorted = [...completed].sort(
          (a: CustomerAppointmentLike, b: CustomerAppointmentLike) =>
            new Date(b.appointment_date || b.created_at || 0).getTime() -
            new Date(a.appointment_date || a.created_at || 0).getTime(),
        );
        return sorted[0].appointment_date || sorted[0].created_at;
      }
      // Fallback: most recent appointment regardless of status
      const sorted = [...customer.appointments].sort(
        (a: CustomerAppointmentLike, b: CustomerAppointmentLike) =>
          new Date(b.appointment_date || b.created_at || 0).getTime() -
          new Date(a.appointment_date || a.created_at || 0).getTime(),
      );
      return sorted[0].appointment_date || sorted[0].created_at;
    }
    return null;
  })();

  // Extract tier change history from activity logs
  const tierChangeHistory = (activityLogs || [])
    .filter((log: CustomerActivityLog) => {
      const action = String(log.action || log.description || "").toLowerCase();
      return /tier|loyalty|rank|category|vip|bronze|silver|gold/.test(action);
    })
    .map((log: CustomerActivityLog) => {
      const action = String(log.action || log.description || "");
      const tierMatch = action.match(/(bronze|silver|gold|vip)/i);
      return {
        date: log.created_at || log.date || "",
        tier: tierMatch ? tierMatch[0].charAt(0).toUpperCase() + tierMatch[0].slice(1) : "Unknown",
        changedBy: log.user_name || "النظام",
      };
    })
    .sort((a, b) =>
      new Date(b.date).getTime() - new Date(a.date).getTime()
    );

  // Extract applied discounts from invoices
  const appliedDiscounts = (invoices || [])
    .filter((inv: CustomerInvoiceSummary) => Number(inv.discount_amount || inv.discount || 0) > 0)
    .map((inv: CustomerInvoiceSummary) => ({
      date: inv.created_at || inv.date || "",
      amount: Number(inv.discount_amount || inv.discount || 0),
      type: inv.discount_type || "percentage",
      invoiceNo: inv.invoice_no || `#${inv.id}`,
    }))
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  // Dialog tables are capped at the screen policy: the full history belongs to
  // the customer's activity page, not to a 100-row scroll inside a modal.
  const visibleTierChanges = tierChangeHistory.slice(0, TABLE_MAX_ROWS);
  const visibleDiscounts = appliedDiscounts.slice(0, TABLE_MAX_ROWS);

  return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {t("details.title")}
            </DialogTitle>
            <DialogDescription>
              {archived ? t("details.archivedDescription") : t("details.description")}
            </DialogDescription>
          </DialogHeader>
          {customer ? (
            <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-5 py-5 sm:px-8 sm:py-6">
              <div className="flex items-center gap-4 rounded-2xl bg-sunken p-5">
                <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-accent text-2xl font-black text-primary-foreground">
                  {getInitials(customerName(customer))}
                </div>
                <div>
                  <h3 className="text-2xl font-black text-content">
                    {customerName(customer)}
                  </h3>
                  <p className="mt-1 text-sm font-bold text-content-secondary" dir="ltr">
                    {customer.phone || t("table.idFallback")}
                  </p>
                  {secondPhone(customer) ? (
                    <p
                      className="mt-1 text-xs font-bold text-content-secondary"
                      dir="ltr"
                    >
                      {t("details.secondPhone")}: {secondPhone(customer)}
                    </p>
                  ) : null}
                </div>
              </div>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <CustomerMiniStat
                  label={t("details.visits")}
                  value={`${customer.visits_count || customer.visits || 0}`}
                  icon={History}
                />
                <CustomerMiniStat
                  label={t("details.totalSpend")}
                  value={
                    formatCurrency(
                      customer.lifetime_spend ||
                        customer.total_spend ||
                        customer.totalSpend ||
                        0,
                    ) || ""
                  }
                  icon={CreditCard}
                />
                <CustomerMiniStat
                  label={t("details.lastVisit")}
                  value={
                    resolvedLastVisit
                      ? new Date(resolvedLastVisit).toLocaleDateString(dateLocale)
                      : t("table.idFallback")
                  }
                  icon={Clock}
                />
              </div>
              {archived ? (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  <CustomerMiniStat
                    label={t("details.archivedAt")}
                    value={
                      customer.deleted_at
                        ? formatDateTime(customer.deleted_at)
                        : "---"
                    }
                    icon={Archive}
                  />
                  <CustomerMiniStat
                    label={t("details.tier")}
                    value={t(getTierInfo(customer.current_tier).label)}
                  icon={ShieldCheck}
                  />
                  <CustomerMiniStat
                    label={t("details.loyaltyPoints")}
                    value={`${customer.loyalty_points || 0}`}
                    icon={History}
                  />
                </div>
              ) : null}
              {archived && (customer.archive_reason || customer.deleted_by) ? (
                <div className="space-y-1.5 rounded-2xl border border-line/60 bg-raised p-4 text-xs font-bold text-content-secondary">
                  {customer.archive_reason ? (
                    <p>
                      <span className="text-content">{t("details.archiveReason")}:</span>{" "}
                      {customer.archive_reason}
                    </p>
                  ) : null}
                  {customer.deleted_by ? (
                    <p>
                      <span className="text-content">{t("details.deletedBy")}:</span>{" "}
                      {customer.deleted_by.full_name || customer.deleted_by.username}
                    </p>
                  ) : null}
                </div>
              ) : null}
              {/* Archived records are read-only: the 360° sections below only
                  mount for active customers, so keep the raw contact block
                  here (email/address/notes) for the archive view. */}
              {archived && (customer.email || customer.address || customer.notes) ? (
                <div className="space-y-2 rounded-2xl border border-line/60 bg-raised p-4 text-sm">
                  {customer.email ? (
                    <p className="font-bold text-content" dir="ltr">
                      {customer.email}
                    </p>
                  ) : null}
                  {customer.address ? (
                    <p className="font-bold text-content-secondary">{customer.address}</p>
                  ) : null}
                  {customer.notes ? (
                    <p className="text-xs font-bold leading-relaxed text-content-secondary">
                      {customer.notes}
                    </p>
                  ) : null}
                </div>
              ) : null}

              {/*
                Live 360° sections (account, loyalty, appointments, invoices,
                notes). They fetch while the dialog is open, so the customers
                list no longer has to preload anything; archive mode stays
                static because an archived record is read-only.
              */}
              {!archived ? <CustomerDetails360 customer={customer} /> : null}

              {/* Tier Change History — only when the caller has logs. */}
              {activityLogs.length > 0 && (
              <div className="rounded-xl border border-line bg-raised p-4 shadow-soft">
                <h3 className="text-sm font-black text-content mb-3 flex items-center gap-2">
                  <ShieldCheck size={14} className="text-warning" /> {t("tierHistory.title")}
                </h3>
                {tierChangeHistory.length === 0 ? (
                  <p className="text-xs font-bold text-content-secondary text-center py-4">
                    {t("tierHistory.noHistory")}
                  </p>
                ) : (
                  <table className="w-full text-start">
                    <thead>
                      <tr className="border-b border-line bg-sunken/50">
                        <th className="px-3 py-2 text-[10px] font-black uppercase text-content-secondary w-1/3">
                          {t("tierHistory.date")}
                        </th>
                        <th className="px-3 py-2 text-[10px] font-black uppercase text-content-secondary w-1/3">
                          {t("tierHistory.changedTo")}
                        </th>
                        <th className="px-3 py-2 text-[10px] font-black uppercase text-content-secondary w-1/3">
                          {t("tierHistory.changedBy")}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/30">
                      {visibleTierChanges.map((change) => {
                        const tierCfg = getTierInfo(change.tier);
                        return (
                          <tr key={change.date}>
                            <td className="px-3 py-2 text-xs font-bold text-content-secondary">
                              {new Date(change.date).toLocaleString(dateLocale, {
                                day: "numeric",
                                month: "short",
                                year: "numeric",
                              })}
                            </td>
                            <td className="px-3 py-2 text-xs font-bold text-content">
                              <span
                                className={cn(
                                  "inline-flex items-center gap-1 rounded-md px-2 py-0.5",
                                  tierCfg.bg,
                                  tierCfg.color,
                                )}
                              >
                                {t(tierCfg.label)}
                              </span>
                            </td>
                            <td className="px-3 py-2 text-xs font-bold text-content-secondary">
                              {change.changedBy || "—"}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
                {tierChangeHistory.length > TABLE_MAX_ROWS && (
                  <p className="mt-2 text-[10px] font-bold text-content-secondary">
                    {t("tierHistory.showingLatest", {
                      count: TABLE_MAX_ROWS,
                      total: tierChangeHistory.length,
                    })}
                  </p>
                )}
              </div>
              )}
            </div>
          ) : null}

          {/* Applied Discounts / Coupons — only when the caller passes invoices. */}
          {invoices.length > 0 && (
          <div className="rounded-xl border border-line bg-raised p-4 shadow-soft">
            <h3 className="text-sm font-black text-content mb-3 flex items-center gap-2">
              <FileText size={14} className="text-success" /> {t("coupons.title")}
            </h3>
            {appliedDiscounts.length === 0 ? (
              <p className="text-xs font-bold text-content-secondary text-center py-4">
                {t("coupons.noCoupons")}
              </p>
            ) : (
              <table className="w-full text-start">
                <thead>
                  <tr className="border-b border-line bg-sunken/50">
                    <th className="px-3 py-2 text-[10px] font-black uppercase text-content-secondary w-1/4">
                      {t("coupons.invoice")}
                    </th>
                    <th className="px-3 py-2 text-[10px] font-black uppercase text-content-secondary w-1/4">
                      {t("coupons.date")}
                    </th>
                    <th className="px-3 py-2 text-[10px] font-black uppercase text-content-secondary w-1/4">
                      {t("coupons.type")}
                    </th>
                    <th className="px-3 py-2 text-[10px] font-black uppercase text-content-secondary w-1/4 text-end">
                      {t("coupons.amount")}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/30">
                  {visibleDiscounts.map((d) => (
                    <tr key={d.invoiceNo}>
                      <td className="px-3 py-2 text-xs font-bold text-content-secondary">
                        {d.invoiceNo}
                      </td>
                      <td className="px-3 py-2 text-xs font-bold text-content-secondary">
                        {new Date(d.date).toLocaleDateString(dateLocale, {
                          day: "numeric",
                          month: "short",
                          year: "numeric",
                        })}
                      </td>
                      <td className="px-3 py-2 text-xs font-bold text-content-secondary">
                        {t(`coupons.discountType.${d.type}`, { defaultValue: d.type })}
                      </td>
                      <td className="px-3 py-2 text-xs font-bold text-success text-end">
                        -{formatCurrency(d.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {appliedDiscounts.length > TABLE_MAX_ROWS && (
              <p className="mt-2 text-[10px] font-bold text-content-secondary">
                {t("coupons.showingLatest", {
                  count: TABLE_MAX_ROWS,
                  total: appliedDiscounts.length,
                })}
              </p>
            )}
          </div>
          )}
          <DialogFooter>
            {archived ? (
              onRestore ? (
                <Button
                  disabled={loading}
                  onClick={() => onRestore()}
                  className="gap-1.5"
                  aria-label={t("details.restore")}
                >
                  <RotateCcw size={16} aria-hidden="true" /> {t("details.restore")}
                </Button>
              ) : null
            ) : (
              <Button
                variant="outline"
                onClick={() =>
                  customer && onEdit?.()
                }
                aria-label={t("details.edit")}
              >
                {t("details.edit")}
              </Button>
            )}
            <Button
              variant={archived ? "outline" : undefined}
              disabled={loading && !archived}
              onClick={() => onClose()}
              aria-label={t("details.ok")}
            >
              {t("details.ok")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
  );
}