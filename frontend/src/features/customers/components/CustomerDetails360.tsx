/**
 * 360° sections for the customer details dialog (CUST-31).
 *
 * Mounted only while the dialog is open for an active customer, so the React
 * Query hooks below never run for a closed dialog, and archive mode keeps the
 * archived record read-only. Every fetched section owns its
 * loading/empty/error state: a failed request renders "unavailable" instead of
 * a made-up zero.
 */
import { useId, type ReactNode } from "react";
import {
  CalendarClock,
  Mail,
  MapPin,
  Receipt,
  Sparkles,
  StickyNote,
  User,
  type LucideIcon,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Money } from "@/components/shared/Money";
import { cn, formatTime12h } from "@/lib/core/utils";
import {
  useCustomerAppointments,
  useCustomerInvoices,
} from "@/hooks/useCustomer";
import {
  customerId,
  getInvoiceStatusConfig,
  getStatusConfig,
  getTierInfo,
} from "@/features/customers/utils/customer";
import {
  centsToMoney,
  moneyToCents,
  moneyToNumber,
} from "@/features/invoices/utils/invoice";
import type { Customer } from "@/features/customers/types";

/** Recent rows shown per section; the full history lives on the detail page. */
const RECENT_LIMIT = 5;

function timestamp(value: unknown): number {
  if (!value) return 0;
  const time = new Date(String(value)).getTime();
  return Number.isFinite(time) ? time : 0;
}

function formatDay(value: unknown, locale: string): string {
  if (!value) return "—";
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString(locale, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function Section({
  id,
  title,
  icon: Icon,
  tone,
  children,
}: {
  id: string;
  title: string;
  icon: LucideIcon;
  tone: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby={id}
      className="rounded-2xl border border-line/60 bg-raised p-4 shadow-soft"
    >
      <h3
        id={id}
        className="mb-3 flex items-center gap-2 text-sm font-black text-content"
      >
        <Icon size={14} className={tone} aria-hidden="true" /> {title}
      </h3>
      {children}
    </section>
  );
}

function SectionLoading({ label }: { label: string }) {
  return (
    <div role="status" aria-live="polite" className="space-y-2">
      <span className="sr-only">{label}</span>
      {[0, 1].map((row) => (
        <Skeleton key={row} className="h-10 rounded-lg" aria-hidden="true" />
      ))}
    </div>
  );
}

function SectionError({
  section,
  onRetry,
}: {
  section: string;
  onRetry: () => void;
}) {
  const { t } = useTranslation("customers");
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-danger-bg px-3 py-2.5 text-danger"
    >
      <p className="text-xs font-bold">{t("details360.unavailable")}</p>
      <Button
        variant="outline"
        size="sm"
        className="h-7 px-2 text-[10px]"
        onClick={onRetry}
        aria-label={t("details360.retrySection", { section })}
      >
        {t("details360.retry")}
      </Button>
    </div>
  );
}

function SectionEmpty({ children }: { children: ReactNode }) {
  return (
    <p className="py-3 text-center text-xs font-bold text-content-secondary">
      {children}
    </p>
  );
}

export default function CustomerDetails360({
  customer,
}: {
  customer: Customer;
}) {
  const { t, i18n } = useTranslation("customers");
  const baseId = useId();
  const dateLocale = i18n.language.startsWith("ar") ? "ar-EG" : "en-GB";
  const id = customerId(customer);

  const appointmentsQuery = useCustomerAppointments(id);
  const invoicesQuery = useCustomerInvoices(id);

  const appointments = appointmentsQuery.data ?? [];
  const invoices = invoicesQuery.data ?? [];

  const tierInfo = getTierInfo(customer.current_tier);
  const TierIcon = tierInfo.icon;
  const points =
    customer.loyalty_points != null &&
    Number.isFinite(Number(customer.loyalty_points))
      ? Number(customer.loyalty_points)
      : null;

  const recentAppointments = [...appointments]
    .sort(
      (a, b) =>
        timestamp(b.appointment_date || b.created_at) -
        timestamp(a.appointment_date || a.created_at),
    )
    .slice(0, RECENT_LIMIT);

  const recentInvoices = [...invoices]
    .sort(
      (a, b) =>
        timestamp(b.created_at || b.date) - timestamp(a.created_at || a.date),
    )
    .slice(0, RECENT_LIMIT);

  // Only settled, non-voided invoices count as paid; a failed list never
  // reaches this branch, so the total is never guessed. Amounts arrive as
  // decimal strings, so they are summed in integer cents.
  const paidTotal = centsToMoney(
    invoices
      .filter((invoice) => !invoice.is_voided)
      .reduce(
        (sum, invoice) =>
          sum + (moneyToCents(invoice.total_amount ?? invoice.amount) ?? 0),
        0,
      ),
  );

  const accountEmpty =
    !customer.email && !customer.address && !customer.created_at && id == null;

  return (
    <div className="space-y-4">
      {/* Account data */}
      <Section
        id={`${baseId}-account`}
        title={t("details360.account")}
        icon={User}
        tone="text-accent"
      >
        {accountEmpty ? (
          <SectionEmpty>{t("details360.accountEmpty")}</SectionEmpty>
        ) : (
          <dl className="space-y-2 text-xs">
            {id != null ? (
              <div className="flex items-center justify-between gap-3">
                <dt className="font-bold text-content-secondary">
                  {t("details360.customerNumber")}
                </dt>
                <dd className="font-black text-content" dir="ltr">
                  #{id}
                </dd>
              </div>
            ) : null}
            {customer.email ? (
              <div className="flex items-center justify-between gap-3">
                <dt className="flex shrink-0 items-center gap-1.5 font-bold text-content-secondary">
                  <Mail size={12} aria-hidden="true" /> {t("details.email")}
                </dt>
                <dd className="truncate font-black text-content" dir="ltr">
                  {customer.email}
                </dd>
              </div>
            ) : null}
            {customer.address ? (
              <div className="flex items-start justify-between gap-3">
                <dt className="flex shrink-0 items-center gap-1.5 font-bold text-content-secondary">
                  <MapPin size={12} aria-hidden="true" />{" "}
                  {t("details360.address")}
                </dt>
                <dd className="text-start font-black text-content">
                  {customer.address}
                </dd>
              </div>
            ) : null}
            {customer.created_at ? (
              <div className="flex items-center justify-between gap-3">
                <dt className="font-bold text-content-secondary">
                  {t("details360.memberSince")}
                </dt>
                <dd className="font-black text-content">
                  {formatDay(customer.created_at, dateLocale)}
                </dd>
              </div>
            ) : null}
          </dl>
        )}
      </Section>

      {/* Loyalty balance & tier */}
      <Section
        id={`${baseId}-loyalty`}
        title={t("details360.loyalty")}
        icon={Sparkles}
        tone="text-warning"
      >
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-black",
              tierInfo.bg,
              tierInfo.color,
            )}
          >
            <TierIcon size={12} aria-hidden="true" />
            {t(tierInfo.label)}
          </span>
          <span className="text-xs font-bold text-content-secondary">
            {points == null
              ? t("details360.pointsUnavailable")
              : t("details360.points", { count: points })}
          </span>
        </div>
      </Section>

      {/* Recent appointments */}
      <Section
        id={`${baseId}-appointments`}
        title={t("details360.appointments")}
        icon={CalendarClock}
        tone="text-accent"
      >
        {id == null ? (
          <SectionEmpty>{t("details360.unavailable")}</SectionEmpty>
        ) : appointmentsQuery.isLoading ? (
          <SectionLoading label={t("details360.loading")} />
        ) : appointmentsQuery.isError ? (
          <SectionError
            section={t("details360.appointments")}
            onRetry={() => void appointmentsQuery.refetch()}
          />
        ) : recentAppointments.length === 0 ? (
          <SectionEmpty>{t("details360.appointmentsEmpty")}</SectionEmpty>
        ) : (
          <>
            <ul className="space-y-2">
              {recentAppointments.map((appointment, index) => {
                const conf = getStatusConfig(appointment.status);
                const StatusIcon = conf.icon;
                const barber = String(
                  appointment.barber_name || appointment.employee_name || "",
                ).trim();
                const time = appointment.appointment_time
                  ? formatTime12h(
                      String(appointment.appointment_time).slice(0, 5),
                    )
                  : "";
                return (
                  <li
                    key={appointment.id ?? index}
                    className="flex items-start justify-between gap-3 rounded-xl bg-sunken/60 p-2.5"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-black text-content">
                        {formatDay(
                          appointment.appointment_date ||
                            appointment.created_at,
                          dateLocale,
                        )}
                        {time ? ` • ${time}` : ""}
                      </p>
                      <p className="truncate text-[10px] font-bold text-content-secondary">
                        {barber
                          ? t("details360.barber", { name: barber })
                          : t("details360.noBarber")}
                      </p>
                    </div>
                    <span
                      className={cn(
                        "inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 text-[9px] font-black",
                        conf.bg,
                        conf.color,
                      )}
                    >
                      <StatusIcon size={10} aria-hidden="true" />
                      {t(conf.label)}
                    </span>
                  </li>
                );
              })}
            </ul>
            {appointments.length > RECENT_LIMIT ? (
              <p className="mt-2 text-[10px] font-bold text-content-secondary">
                {t("details360.showingLatest", {
                  count: RECENT_LIMIT,
                  total: appointments.length,
                })}
              </p>
            ) : null}
          </>
        )}
      </Section>

      {/* Recent invoices & payments */}
      <Section
        id={`${baseId}-invoices`}
        title={t("details360.invoices")}
        icon={Receipt}
        tone="text-success"
      >
        {id == null ? (
          <SectionEmpty>{t("details360.unavailable")}</SectionEmpty>
        ) : invoicesQuery.isLoading ? (
          <SectionLoading label={t("details360.loading")} />
        ) : invoicesQuery.isError ? (
          <SectionError
            section={t("details360.invoices")}
            onRetry={() => void invoicesQuery.refetch()}
          />
        ) : (
          <>
            <div className="mb-2 flex items-center justify-between gap-3 rounded-xl bg-success-bg/60 px-3 py-2">
              <span className="text-[10px] font-black text-content-secondary">
                {t("details360.totalPaid")}
              </span>
              <Money
                value={moneyToNumber(paidTotal)}
                className="text-xs font-black text-success"
              />
            </div>
            {recentInvoices.length === 0 ? (
              <SectionEmpty>{t("details360.invoicesEmpty")}</SectionEmpty>
            ) : (
              <>
                <ul className="space-y-2">
                  {recentInvoices.map((invoice, index) => {
                    const conf = getInvoiceStatusConfig(invoice);
                    return (
                      <li
                        key={invoice.id ?? index}
                        className="flex items-center justify-between gap-3 rounded-xl bg-sunken/60 p-2.5"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-xs font-black text-content">
                            <span dir="ltr">
                              {invoice.invoice_no || `#${invoice.id ?? ""}`}
                            </span>
                          </p>
                          <p className="text-[10px] font-bold text-content-secondary">
                            {formatDay(
                              invoice.created_at || invoice.date,
                              dateLocale,
                            )}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <Money
                            value={moneyToNumber(
                              invoice.total_amount ?? invoice.amount,
                            )}
                            className="text-xs font-black text-success"
                          />
                          <span
                            className={cn(
                              "rounded-md px-2 py-0.5 text-[9px] font-black",
                              conf.bg,
                              conf.color,
                            )}
                          >
                            {t(conf.label)}
                          </span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
                {invoices.length > RECENT_LIMIT ? (
                  <p className="mt-2 text-[10px] font-bold text-content-secondary">
                    {t("details360.showingLatest", {
                      count: RECENT_LIMIT,
                      total: invoices.length,
                    })}
                  </p>
                ) : null}
              </>
            )}
          </>
        )}
      </Section>

      {/* Notes */}
      <Section
        id={`${baseId}-notes`}
        title={t("details360.notes")}
        icon={StickyNote}
        tone="text-info"
      >
        {customer.notes ? (
          <p className="whitespace-pre-line text-xs font-bold leading-relaxed text-content-secondary">
            {customer.notes}
          </p>
        ) : (
          <SectionEmpty>{t("details360.notesEmpty")}</SectionEmpty>
        )}
      </Section>
    </div>
  );
}
